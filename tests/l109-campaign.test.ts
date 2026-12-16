import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  dailyCap,
  isSendWindow,
  MAX_CONSECUTIVE_RECIPIENT_REFUSALS,
  nextSendLabel,
  parisClock,
  runBudget,
  runNewsletterTick,
  runScheduledNewsletter,
  type Audience,
  type CampaignRow,
  type NewsletterStore,
} from "@/lib/newsletter/campaign"
import { newsletterSubject } from "@/lib/newsletter/template"
import { NEWS as REAL_NEWS, newsIdsInEmail, pickFreshNews, type NewsItem } from "@/lib/newsletter/news"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { NewsletterConfig, NewsletterMessage } from "@/lib/newsletter/send"

process.env.BETTER_AUTH_SECRET = "test-secret-for-newsletter-0123456789"

// Mardi 15 décembre 2026 (heure d'hiver, UTC+1) et mardi 7 juillet 2026 (heure d'été, UTC+2) ; mercredi 2 décembre pour le premier envoi.
const WED_WINTER_10H = new Date("2026-12-02T09:00:00Z")
const WED_WINTER_9H = new Date("2026-12-02T08:00:00Z")
const TUE_WINTER_10H = new Date("2026-12-15T09:00:00Z")
const TUE_WINTER_9H = new Date("2026-12-15T08:00:00Z")
const TUE_WINTER_18H = new Date("2026-12-15T17:59:00Z")
const TUE_WINTER_19H = new Date("2026-12-15T18:00:00Z")
const TUE_SUMMER_10H = new Date("2026-07-07T08:00:00Z")
const TUE_SUMMER_9H = new Date("2026-07-07T07:59:00Z")
const MON_10H = new Date("2026-12-14T09:00:00Z")
const SUN_10H = new Date("2026-12-13T09:00:00Z")
const THU_20H = new Date("2026-12-03T19:00:00Z")
const THU_21H = new Date("2026-12-03T20:00:00Z")
const THU_22H = new Date("2026-12-03T21:00:00Z")
const THU_10H = new Date("2026-12-03T09:00:00Z")

const READY: NewsletterConfig = {
  ready: true,
  from: "DetailFlow <bonjour@nouveautes.detailflow.fr>",
  accountFrom: "DetailFlow <bonjour@nouveautes.detailflow.fr>",
  missing: [],
  problems: [],
}
const READY_ACCOUNTS_ONLY: NewsletterConfig = { ...READY, from: null, accountFrom: "DetailFlow <nouveautes@detailflow.fr>" }

const NEWS: NewsItem[] = [
  { id: "N5", date: "2026-11-30", title: "Cinq", body: "b5" },
  { id: "N4", date: "2026-11-29", title: "Quatre", body: "b4" },
  { id: "N3", date: "2026-11-28", title: "Trois", body: "b3" },
  { id: "N2", date: "2026-11-27", title: "Deux", body: "b2" },
  { id: "N1", date: "2026-11-26", title: "Un", body: "b1" },
]

type Delivery = {
  id: number
  campaignId: number
  email: string
  dayKey: string
  status: string
  at?: Date
  sentAt?: Date
  part2At?: Date
  part2Id?: string
}

// Horloge factice : ordonne les envois et les réactivations.
let tick = 0
const stamp = () => new Date(++tick)
function resume(state: { paused: boolean; since: Date | null }) {
  state.paused = false
  state.since = stamp()
}

function fakeStore(audience: Partial<Audience> = {}) {
  const state = {
    paused: false,
    pausedReason: null as string | null,
    since: null as Date | null,
    seq: 1000, // au-dessus des ids posés à la main dans les tests
    campaigns: [] as CampaignRow[],
    deliveries: [] as Delivery[],
    calls: 0,
    // Date d'envoi du ticket 1/2 enregistrée par finishDelivery (réglée par les tests du ticket 2/2).
    clock: new Date(0),
    audience: {
      accounts: [],
      betaLeads: [],
      imported: [],
      blocked: new Map(),
      ...audience,
    } as Audience,
  }
  const touch = () => {
    state.calls++
  }
  const store: NewsletterStore = {
    async getSettings() {
      touch()
      return { paused: state.paused, since: state.since }
    },
    async countFailureStreak(campaignId, since) {
      touch()
      let n = 0
      for (const d of [...state.deliveries].sort((a, b) => b.id - a.id)) {
        if (d.campaignId !== campaignId || d.status === "sending") continue
        if (d.status !== "failed" || (since && (!d.at || d.at <= since))) break
        n++
      }
      return n
    },
    async hasSuccessfulDelivery(campaignId) {
      touch()
      return state.deliveries.some((d) => d.campaignId === campaignId && d.status !== "failed" && d.status !== "sending")
    },
    async releaseFailedDeliveries(campaignId) {
      touch()
      state.deliveries = state.deliveries.filter((d) => !(d.campaignId === campaignId && d.status === "failed"))
    },
    async countDeliveriesOnDay(day) {
      touch()
      return state.deliveries.filter((d) => d.dayKey === day).length
    },
    async countSendDaysBefore(day) {
      touch()
      return new Set(state.deliveries.filter((d) => d.dayKey < day && d.status !== "failed").map((d) => d.dayKey)).size
    },
    async listOpenCampaigns() {
      touch()
      return state.campaigns.filter((c) => c.status === "sending")
    },
    async listSentNewsIds() {
      touch()
      return state.campaigns.flatMap((c) => c.newsIds)
    },
    async createCampaign(input) {
      touch()
      if (state.campaigns.some((c) => c.sendDate === input.sendDate)) return null
      const row: CampaignRow = { id: state.campaigns.length + 1, status: "sending", ...input }
      state.campaigns.push(row)
      return row
    },
    async completeCampaign(id) {
      touch()
      state.campaigns.find((c) => c.id === id)!.status = "done"
    },
    async loadAudience() {
      touch()
      return state.audience
    },
    async listCampaignEmails(id) {
      touch()
      return new Set(state.deliveries.filter((d) => d.campaignId === id).map((d) => d.email))
    },
    async claimDelivery({ campaignId, email, dayKey }) {
      touch()
      if (state.deliveries.some((d) => d.campaignId === campaignId && d.email === email)) return null
      const id = ++state.seq
      state.deliveries.push({ id, campaignId, email, dayKey, status: "sending" })
      return id
    },
    async finishDelivery(id, r) {
      touch()
      Object.assign(state.deliveries.find((d) => d.id === id)!, {
        status: r.ok ? "sent" : "failed",
        at: stamp(),
        sentAt: state.clock,
      })
    },
    async listPart2Pending(campaignId) {
      touch()
      return state.deliveries
        .filter((d) => d.campaignId === campaignId && d.status === "sent" && !d.part2At)
        .map((d) => ({ id: d.id, email: d.email, sentAt: d.sentAt ?? new Date(0) }))
    },
    async claimPart2(id) {
      touch()
      const d = state.deliveries.find((x) => x.id === id)!
      if (d.part2At || d.status !== "sent") return false
      d.part2At = new Date()
      return true
    },
    async finishPart2(id, messageId) {
      touch()
      state.deliveries.find((x) => x.id === id)!.part2Id = messageId
    },
    async releaseDelivery(id) {
      touch()
      state.deliveries = state.deliveries.filter((d) => !(d.id === id && d.status === "failed"))
    },
    async pause(reason) {
      touch()
      state.paused = true
      state.pausedReason = reason
    },
  }
  return { state, store }
}

const accounts = (n: number, prefix = "owner") =>
  Array.from({ length: n }, (_, i) => ({ email: `${prefix}${i}@garage.fr`, name: "Julie Martin", emailVerified: true, superAdmin: false }))

let sent: NewsletterMessage[] = []
const sender = vi.fn(async (m: NewsletterMessage) => {
  sent.push(m)
  return { ok: true, id: `msg-${sent.length}` }
})

beforeEach(() => {
  sent = []
  sender.mockClear()
})

describe("L109 — fenêtre d'envoi (heure de Paris)", () => {
  it("mardi de 10 h à 18 h (Paris), en heure d'hiver et d'été ; ni mercredi, ni dimanche, ni lundi", () => {
    expect(isSendWindow(TUE_WINTER_10H)).toBe(true)
    expect(isSendWindow(TUE_WINTER_9H)).toBe(false)
    expect(isSendWindow(TUE_WINTER_18H)).toBe(true)
    expect(isSendWindow(TUE_WINTER_19H)).toBe(false)
    expect(isSendWindow(TUE_SUMMER_10H)).toBe(true)
    expect(isSendWindow(TUE_SUMMER_9H)).toBe(false)
    for (const d of [WED_WINTER_10H, SUN_10H, MON_10H, THU_10H]) expect(isSendWindow(d)).toBe(false)
    expect(parisClock(TUE_WINTER_10H)).toEqual({ weekday: 2, hour: 10, dayKey: "2026-12-15" })
  })

  it("prochain envoi lisible", () => {
    expect(nextSendLabel(THU_10H)).toBe("mardi, 10 h")
    expect(nextSendLabel(WED_WINTER_9H)).toBe("mardi, 10 h")
    expect(nextSendLabel(TUE_WINTER_9H)).toBe("aujourd'hui (mardi), 10 h")
    expect(nextSendLabel(TUE_WINTER_10H)).toBe("aujourd'hui, en cours jusqu'à 18 h")
    expect(nextSendLabel(TUE_WINTER_19H)).toBe("mardi, 10 h")
    expect(nextSendLabel(THU_10H, true)).toBe("aujourd'hui, au prochain passage (premier envoi)")
    expect(nextSendLabel(THU_22H, true)).toBe("demain, 10 h (premier envoi)")
  })

  it("avant 10 h ou après 21 h 59 → aucun accès base, aucun envoi", async () => {
    for (const now of [WED_WINTER_9H, TUE_WINTER_9H, TUE_SUMMER_9H, new Date("2026-12-03T22:00:00Z")]) {
      const { state, store } = fakeStore({ accounts: accounts(3) })
      const r = await runNewsletterTick({ now, store, sender, config: READY, news: NEWS })
      expect(r).toEqual({ status: "skipped", reason: "hors-fenetre" })
      expect(state.calls).toBe(0)
    }
    expect(sender).not.toHaveBeenCalled()
  })

  it("après le premier envoi : mercredi, dimanche, lundi, mardi 19 h → rien ne part", async () => {
    for (const now of [WED_WINTER_10H, SUN_10H, MON_10H, TUE_WINTER_19H]) {
      const { state, store } = fakeStore({ accounts: accounts(3) })
      state.campaigns.push({ id: 1, sendDate: "2026-12-01", subject: "s", newsIds: ["N5"], items: [], status: "done" })
      const more: NewsItem[] = [{ id: "N6", date: "2026-12-10", title: "Six", body: "b6" }, ...NEWS]
      expect(await runNewsletterTick({ now, store, sender, config: READY, news: more })).toEqual({ status: "skipped", reason: "hors-fenetre" })
      expect(state.campaigns).toHaveLength(1)
    }
    expect(sender).not.toHaveBeenCalled()
  })

  it("mardi 10 h, heure d'hiver et d'été → envoie les nouveautés non envoyées", async () => {
    for (const now of [TUE_WINTER_10H, TUE_SUMMER_10H]) {
      const { state, store } = fakeStore({ accounts: accounts(2) })
      state.campaigns.push({ id: 1, sendDate: "2026-06-01", subject: "s", newsIds: ["N4", "N3", "N2", "N1"], items: [], status: "done" })
      const r = await runNewsletterTick({ now, store, sender, config: READY, news: NEWS })
      expect(r).toMatchObject({ status: "sent", sent: 2 })
    }
  })

  it("premier envoi : jeudi 20 h part, 21 h non (aucune nouveauté encore envoyée)", async () => {
    const a = fakeStore({ accounts: accounts(1) })
    expect(await runNewsletterTick({ now: THU_20H, store: a.store, sender, config: READY, news: NEWS })).toMatchObject({ status: "sent", sent: 1 })
    const b = fakeStore({ accounts: accounts(1) })
    expect(await runNewsletterTick({ now: THU_21H, store: b.store, sender, config: READY, news: NEWS })).toEqual({
      status: "skipped",
      reason: "hors-fenetre",
    })
    expect(b.state.campaigns).toHaveLength(0)
  })

  it("runScheduledNewsletter avant 10 h ou après 21 h 59 ne charge même pas le module base", async () => {
    vi.doMock("@/lib/newsletter/store", () => {
      throw new Error("ne doit pas être chargé")
    })
    expect(await runScheduledNewsletter(WED_WINTER_9H)).toEqual({ status: "skipped", reason: "hors-fenetre" })
    vi.doUnmock("@/lib/newsletter/store")
  })
})

describe("L109 — conditions d'envoi", () => {
  it("non configuré → aucun accès base, aucun envoi", async () => {
    const { state, store } = fakeStore({ accounts: accounts(3) })
    const r = await runNewsletterTick({
      now: WED_WINTER_10H,
      store,
      sender,
      config: { ready: false, from: null, missing: ["NEWSLETTER_FROM"], problems: [] },
      news: NEWS,
    })
    expect(r).toEqual({ status: "skipped", reason: "non-configure" })
    expect(state.calls).toBe(0)
    expect(sender).not.toHaveBeenCalled()
  })

  it("suspendu → aucun envoi ni campagne", async () => {
    const { state, store } = fakeStore({ accounts: accounts(3) })
    state.paused = true
    const r = await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: NEWS })
    expect(r).toEqual({ status: "skipped", reason: "suspendu" })
    expect(state.campaigns).toHaveLength(0)
    expect(sender).not.toHaveBeenCalled()
  })

  it("rien de nouveau → aucune campagne, aucun e-mail", async () => {
    const { state, store } = fakeStore({ accounts: accounts(3) })
    const r = await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: [] })
    expect(r).toEqual({ status: "skipped", reason: "rien-de-nouveau" })
    expect(state.campaigns).toHaveLength(0)
    expect(sender).not.toHaveBeenCalled()
  })

  it("nouveautés déjà envoyées → rien de nouveau", async () => {
    const { state, store } = fakeStore({ accounts: accounts(3) })
    state.campaigns.push({ id: 1, sendDate: "2026-11-29", subject: "s", newsIds: NEWS.map((n) => n.id), items: [], status: "done" })
    const r = await runNewsletterTick({ now: TUE_WINTER_10H, store, sender, config: READY, news: NEWS, advice: [] })
    expect(r).toEqual({ status: "skipped", reason: "rien-de-nouveau" })
    expect(sender).not.toHaveBeenCalled()
  })
})

describe("L109 — campagne", () => {
  it("toutes les nouveautés dans un seul ticket (≤ 8), copie au super-admin, expéditeur « compte »", async () => {
    const { state, store } = fakeStore({ accounts: accounts(2) })
    const r = await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: NEWS, copyTo: ["Clement@Exemple.fr"] })
    expect(r).toMatchObject({ status: "sent", sent: 2, failed: 0, completed: true })
    const c = state.campaigns[0]
    expect(c.newsIds).toEqual(["N5", "N4", "N3", "N2", "N1"])
    expect(c.items.map((i) => i.title)).toEqual(["Cinq", "Quatre", "Trois", "Deux", "Un"])
    expect(c.subject).toBe("Vos nouveautés DetailFlow : 5 nouveautés")
    expect(c.status).toBe("done")
    const copy = sent.find((m) => m.to === "clement@exemple.fr")
    expect(copy?.subject).toBe("[Copie] Vos nouveautés DetailFlow : 5 nouveautés")
    expect(state.deliveries.map((d) => d.email)).not.toContain("clement@exemple.fr")
    const real = sent.filter((m) => m.to !== "clement@exemple.fr")
    expect(real).toHaveLength(2)
    expect(real.every((m) => m.kind === "account")).toBe(true)
    expect(real[0].html).toContain("POUR : VOTRE ENTREPRISE")
    expect(new Set(real.map((m) => m.idempotencyKey)).size).toBe(2)
  })

  it("« Pour : » = entreprise du compte", async () => {
    const { store } = fakeStore({ accounts: [{ ...accounts(1)[0], companyName: "TM Detailing" }] })
    await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: NEWS })
    expect(sent[0].html).toContain("POUR : TM DETAILING")
  })

  it("une seule nouveauté → un seul bloc, rien d'inventé", async () => {
    const { state, store } = fakeStore({ accounts: accounts(1) })
    await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: [NEWS[0]] })
    expect(state.campaigns[0].items).toEqual([{ title: "Cinq", body: "b5" }])
    expect(state.campaigns[0].subject).toBe("Vos nouveautés DetailFlow : 1 nouveauté")
  })

  it("double déclenchement → aucun doublon (campagne ni e-mail)", async () => {
    const { state, store } = fakeStore({ accounts: accounts(2) })
    await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: NEWS })
    const again = await runNewsletterTick({ now: new Date("2026-12-02T09:05:00Z"), store, sender, config: READY, news: NEWS })
    expect(again.status).toBe("skipped")
    expect(state.campaigns).toHaveLength(1)
    expect(sender).toHaveBeenCalledTimes(2)
  })

  it("deux passages concurrents → la réservation unique empêche le double envoi", async () => {
    const { state, store } = fakeStore({ accounts: accounts(3) })
    await Promise.all([
      runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: NEWS }),
      runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: NEWS }),
    ])
    expect(state.campaigns).toHaveLength(1)
    const tos = sent.map((m) => m.to)
    expect(new Set(tos).size).toBe(tos.length)
  })

  it("ligne restée « en cours » après coupure → jamais renvoyée", async () => {
    const { state, store } = fakeStore({ accounts: accounts(2) })
    state.campaigns.push({ id: 1, sendDate: "2026-11-29", subject: "s", newsIds: ["N5"], items: [{ title: "Cinq", body: "b5" }], status: "sending" })
    state.deliveries.push({ id: 1, campaignId: 1, email: "owner0@garage.fr", dayKey: "2026-11-29", status: "sending" })
    await runNewsletterTick({ now: TUE_WINTER_10H, store, sender, config: READY, news: NEWS })
    expect(sent.map((m) => m.to)).toEqual(["owner1@garage.fr"])
  })

  const prospects = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ email: `pro${i}@garage.fr`, firstName: null, country: "FR", consent: false, source: null }))

  it("prospects : paliers 20 → 50 → 100 → 200, étalés sur la journée ; reste au prochain mardi avant toute nouvelle campagne", async () => {
    expect([0, 1, 2, 3, 9].map(dailyCap)).toEqual([20, 50, 100, 200, 200])
    expect(runBudget(20, 10)).toBe(3) // 9 passages restants (10 h → 18 h)
    expect(runBudget(20, 18)).toBe(20)
    expect(runBudget(0, 12)).toBe(0)

    const { state, store } = fakeStore({ imported: prospects(100) })
    // Jeudi 3 décembre (premier envoi) : passages de 10 h à 20 h.
    for (let h = 10; h <= 20; h++) {
      await runNewsletterTick({ now: new Date(Date.UTC(2026, 11, 3, h - 1)), store, sender, config: READY, news: NEWS })
    }
    expect(state.deliveries.filter((d) => d.dayKey === "2026-12-03")).toHaveLength(20)
    expect(state.campaigns[0].status).toBe("sending")
    expect(sent.every((m) => m.kind === "prospect")).toBe(true)

    // Mardi 8 décembre : le reste de la campagne part avant toute nouvelle campagne (palier 50).
    const more: NewsItem[] = [{ id: "N6", date: "2026-12-04", title: "Six", body: "b6" }, ...NEWS]
    for (let h = 10; h <= 18; h++) {
      await runNewsletterTick({ now: new Date(Date.UTC(2026, 11, 8, h - 1)), store, sender, config: READY, news: more })
    }
    expect(state.deliveries.filter((d) => d.dayKey === "2026-12-08")).toHaveLength(50)
    expect(state.campaigns).toHaveLength(1)
    expect(new Set(state.deliveries.map((d) => d.email)).size).toBe(70)
  })

  it("comptes : plafond de 500 par jour, au plus 90 envois par passage ; les 100 restants au passage / jour suivant", async () => {
    const { state, store } = fakeStore({ accounts: accounts(600) })
    await runNewsletterTick({ now: THU_10H, store, sender, config: READY, news: NEWS })
    expect(state.deliveries).toHaveLength(90)
    for (let h = 11; h <= 20; h++) {
      await runNewsletterTick({ now: new Date(Date.UTC(2026, 11, 3, h - 1)), store, sender, config: READY, news: NEWS })
    }
    expect(state.deliveries.filter((d) => d.dayKey === "2026-12-03")).toHaveLength(500)
    // Mardi suivant : le reste (100) part.
    await runNewsletterTick({ now: TUE_WINTER_10H, store, sender, config: READY, news: NEWS, advice: [] })
    await runNewsletterTick({ now: new Date("2026-12-15T10:00:00Z"), store, sender, config: READY, news: NEWS, advice: [] })
    expect(state.deliveries).toHaveLength(600)
    expect(state.campaigns[0].status).toBe("done")
  })

  it("comptes servis avant les prospects (même campagne, passage suivant)", async () => {
    const { state, store } = fakeStore({
      accounts: accounts(2),
      betaLeads: [{ email: "lead@garage.fr", contactName: "Paul", phone: null, status: "new" }],
    })
    await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender, config: READY, news: NEWS })
    expect(state.deliveries.map((d) => d.email)).toEqual(["owner0@garage.fr", "owner1@garage.fr"])
    await runNewsletterTick({ now: new Date("2026-12-02T18:00:00Z"), store, sender, config: READY, news: NEWS })
    expect(state.deliveries.map((d) => d.email)).toEqual(["owner0@garage.fr", "owner1@garage.fr", "lead@garage.fr"])
  })

  it("sans NEWSLETTER_FROM : les comptes partent, les prospects sont bloqués (campagne fermée sans eux)", async () => {
    const { state, store } = fakeStore({ accounts: accounts(2), imported: prospects(3) })
    const r = await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY_ACCOUNTS_ONLY, news: NEWS })
    expect(r).toMatchObject({ status: "sent", sent: 2, completed: true })
    expect(sent.map((m) => m.to).sort()).toEqual(["owner0@garage.fr", "owner1@garage.fr"])
    expect(sent.every((m) => m.kind === "account")).toBe(true)
    expect(state.campaigns[0].status).toBe("done")
  })

  it("3 refus d'affilée (domaine non vérifié) → arrêt, suspension, campagne gardée ouverte, adresses reprises après réactivation", async () => {
    const { state, store } = fakeStore({ accounts: accounts(5) })
    const failing = vi.fn(async (_m: NewsletterMessage) => ({ ok: false, error: "domain not verified" }))
    const r = await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender: failing, config: READY, news: NEWS })
    expect(r).toMatchObject({ status: "sent", sent: 0, failed: 3, completed: false, paused: true })
    expect(failing).toHaveBeenCalledTimes(3)
    expect(state.paused).toBe(true)
    expect(state.pausedReason).toMatch(/Arrêt automatique/)
    expect(state.campaigns[0].status).toBe("sending")
    expect(state.deliveries).toHaveLength(0)

    // Clément corrige le domaine et réactive : les 5 adresses partent, la campagne se ferme.
    resume(state)
    const again = await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender, config: READY, news: NEWS })
    expect(again).toMatchObject({ status: "sent", sent: 5, failed: 0, completed: true, paused: false })
    expect(sent.map((m) => m.to).sort()).toEqual(accounts(5).map((a) => a.email).sort())
    expect(state.campaigns).toHaveLength(1)
  })

  it("3 adresses refusées par Resend (erreur propre à l'adresse) → pas de suspension, pas de boucle, campagne close", async () => {
    const { state, store } = fakeStore({ accounts: accounts(5) })
    const bad = new Set(["owner0@garage.fr", "owner1@garage.fr", "owner2@garage.fr"])
    const picky = vi.fn(async (m: NewsletterMessage) =>
      bad.has(m.to) ? { ok: false, error: "Invalid `to` field", recipientError: true } : { ok: true, id: "x" },
    )
    const r = await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender: picky, config: READY, news: NEWS })
    expect(r).toMatchObject({ status: "sent", sent: 2, failed: 3, completed: true, paused: false })
    expect(state.paused).toBe(false)
    expect(state.campaigns[0].status).toBe("done")
    expect(state.deliveries.filter((d) => d.status === "failed").map((d) => d.email).sort()).toEqual([...bad].sort())

    // Passage suivant : les adresses refusées ne sont jamais retentées, aucune boucle.
    picky.mockClear()
    const again = await runNewsletterTick({ now: new Date("2026-12-02T16:00:00Z"), store, sender: picky, config: READY, news: NEWS })
    expect(again.status).toBe("skipped")
    expect(picky).not.toHaveBeenCalled()
  })

  it("panne générale après des refus d'adresse : seules les erreurs globales sont libérées et comptées", async () => {
    const { state, store } = fakeStore({ accounts: accounts(6) })
    const mixed = vi.fn(async (m: NewsletterMessage) =>
      m.to === "owner0@garage.fr" ? { ok: false, error: "Invalid `to`", recipientError: true } : { ok: false, error: "server down" },
    )
    const r = await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender: mixed, config: READY, news: NEWS })
    expect(r).toMatchObject({ failed: 4, paused: true, completed: false })
    expect(state.deliveries.map((d) => d.email)).toEqual(["owner0@garage.fr"])
    expect(state.deliveries[0].status).toBe("failed")
  })

  it("tous refusés en 422 (cause globale déguisée en refus d'adresse) → arrêt après 5, campagne gardée ouverte, sans boucle", async () => {
    const { state, store } = fakeStore({ accounts: accounts(8) })
    const all422 = vi.fn(async (_m: NewsletterMessage) => ({ ok: false, error: "Invalid header", recipientError: true }))
    const r = await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender: all422, config: READY, news: NEWS })
    expect(r).toMatchObject({ status: "sent", sent: 0, failed: MAX_CONSECUTIVE_RECIPIENT_REFUSALS, completed: false, paused: true })
    expect(all422).toHaveBeenCalledTimes(MAX_CONSECUTIVE_RECIPIENT_REFUSALS)
    expect(state.paused).toBe(true)
    expect(state.pausedReason).toMatch(/Arrêt automatique/)
    expect(state.campaigns[0].status).toBe("sending")
    // Les adresses refusées restent en échec (jamais retentées) : après réactivation, le passage avance.
    resume(state)
    const again = await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender, config: READY, news: NEWS })
    expect(again).toMatchObject({ status: "sent", sent: 3, completed: true, paused: false })
    expect(state.campaigns[0].status).toBe("done")
  })

  it("refus 422 au premier palier (passages de 3 depuis 10 h) → les refus se cumulent d'un passage à l'autre", async () => {
    const { state, store } = fakeStore({ accounts: accounts(40) })
    const all422 = vi.fn(async (_m: NewsletterMessage) => ({ ok: false, error: "Invalid header", recipientError: true }))
    for (let h = 10; h <= 18; h++) {
      await runNewsletterTick({ now: new Date(Date.UTC(2026, 11, 2, h - 1)), store, sender: all422, config: READY, news: NEWS })
    }
    expect(all422).toHaveBeenCalledTimes(MAX_CONSECUTIVE_RECIPIENT_REFUSALS)
    expect(state.paused).toBe(true)
    expect(state.campaigns[0].status).toBe("sending")
  })

  it("pannes cumulées d'un passage à l'autre : 2 échecs en base + 1 → suspension", async () => {
    const { state, store } = fakeStore({ accounts: accounts(6) })
    state.campaigns.push({ id: 1, sendDate: "2026-11-29", subject: "s", newsIds: ["N5"], items: [{ title: "Cinq", body: "b5" }], status: "sending" })
    for (const id of [1, 2]) {
      state.deliveries.push({ id, campaignId: 1, email: `owner${id - 1}@garage.fr`, dayKey: "2026-11-29", status: "failed", at: stamp() })
    }
    const failing = vi.fn(async (_m: NewsletterMessage) => ({ ok: false, error: "server down" }))
    const r = await runNewsletterTick({ now: TUE_WINTER_10H, store, sender: failing, config: READY, news: NEWS })
    expect(r).toMatchObject({ failed: 1, paused: true, completed: false })
    expect(failing).toHaveBeenCalledTimes(1)
  })

  it("aucun envoi abouti (2 adresses refusées) → campagne jamais fermée, suspension, adresses reprises", async () => {
    const { state, store } = fakeStore({ accounts: accounts(2) })
    const all422 = vi.fn(async (_m: NewsletterMessage) => ({ ok: false, error: "Invalid header", recipientError: true }))
    const r = await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender: all422, config: READY, news: NEWS })
    expect(r).toMatchObject({ sent: 0, failed: 2, completed: false, paused: true })
    expect(state.campaigns[0].status).toBe("sending")
    expect(state.pausedReason).toMatch(/Arrêt automatique/)
    resume(state)
    const again = await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender, config: READY, news: NEWS })
    expect(again).toMatchObject({ sent: 2, completed: true, paused: false })
  })

  it("objet : nombre de nouveautés, singulier et pluriel, numéro de ticket", () => {
    const one = [{ title: "Votre agenda relié", body: "" }]
    expect(newsletterSubject(one)).toBe("Vos nouveautés DetailFlow : 1 nouveauté")
    expect(newsletterSubject([...one, ...one])).toBe("Vos nouveautés DetailFlow : 2 nouveautés")
    expect(newsletterSubject(one, { index: 2, total: 2 })).toBe("Vos nouveautés DetailFlow : 1 nouveauté (2/2)")
  })

  it("le service d'e-mails lève une exception → ligne en échec, jamais laissée « en cours »", async () => {
    const { state, store } = fakeStore({ accounts: accounts(2) })
    const throwing = vi.fn(async (m: NewsletterMessage) => {
      if (m.to === "owner0@garage.fr") throw new Error("boom")
      return { ok: true, id: "x" }
    })
    const r = await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender: throwing, config: READY, news: NEWS })
    expect(r).toMatchObject({ sent: 1, failed: 1, paused: false })
    expect(state.deliveries.find((d) => d.email === "owner0@garage.fr")?.status).toBe("failed")
  })

  it("lien de désinscription impossible à signer → aucun envoi et campagne gardée ouverte", async () => {
    const { state, store } = fakeStore({ accounts: accounts(2) })
    const prev = process.env.BETTER_AUTH_SECRET
    delete process.env.BETTER_AUTH_SECRET
    try {
      const r = await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender, config: READY, news: NEWS })
      expect(r).toMatchObject({ sent: 0, completed: false })
      expect(state.campaigns[0].status).toBe("sending")
    } finally {
      if (prev !== undefined) process.env.BETTER_AUTH_SECRET = prev
    }
  })

  it("échec isolé → pas d'arrêt, les autres partent", async () => {
    const { state, store } = fakeStore({ accounts: accounts(4) })
    const flaky = vi.fn(async (m: NewsletterMessage) => (m.to === "owner1@garage.fr" ? { ok: false } : { ok: true, id: "x" }))
    const r = await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender: flaky, config: READY, news: NEWS })
    expect(r).toMatchObject({ sent: 3, failed: 1, paused: false })
    expect(state.paused).toBe(false)
  })

  it("espacement minimal entre deux envois (limite de débit)", async () => {
    const { store } = fakeStore({ accounts: accounts(3) })
    const times: number[] = []
    const timed = vi.fn(async (_m: NewsletterMessage) => {
      times.push(Date.now())
      return { ok: true, id: "x" }
    })
    await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender: timed, config: READY, news: NEWS, minIntervalMs: 40 })
    expect(times).toHaveLength(3)
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(15) // marge large : le test complet tourne sous charge
  })

  it("désinscrit entre deux passages → exclu au passage suivant", async () => {
    const blocked = new Map()
    const { state, store } = fakeStore({ accounts: accounts(100), blocked })
    await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: NEWS })
    expect(state.deliveries).toHaveLength(90)
    blocked.set("owner99@garage.fr", "unsubscribed")
    await runNewsletterTick({ now: new Date("2026-12-02T10:00:00Z"), store, sender, config: READY, news: NEWS })
    expect(state.deliveries.map((d) => d.email)).not.toContain("owner99@garage.fr")
    expect(state.deliveries).toHaveLength(99)
    expect(state.campaigns[0].status).toBe("done")
  })
})

describe("L109 — premier envoi : toutes les nouveautés depuis le 15/11/2026", () => {
  it("tout ce qui date du 15/11 ou après, une plus ancienne exclue (mais marquée envoyée)", () => {
    const items: NewsItem[] = [
      { id: "A", date: "2026-12-10", title: "a", body: "a" },
      { id: "B", date: "2026-11-15", title: "b", body: "b" },
      { id: "OLD", date: "2026-11-14", title: "old", body: "old" },
    ]
    const r = pickFreshNews([], items)
    expect(r.shown.map((n) => n.id)).toEqual(["A", "B"])
    expect(r.all.map((n) => n.id)).toEqual(["A", "B", "OLD"])
  })

  it("liste réelle : plus de limite à 4, L74, L100, L107, L157 et les lots déjà listés", () => {
    const ids = pickFreshNews([], REAL_NEWS).shown.map((n) => n.id)
    expect(ids).toHaveLength(REAL_NEWS.length)
    expect(ids.length).toBeGreaterThan(8)
    for (const id of ["L74", "L100", "L107", "L157", "L73", "L75", "L77", "L82", "L96", "L97", "L115", "L118", "L122", "L123"]) {
      expect(ids).toContain(id)
    }
  })

  it("envois suivants : seulement ce qui n'a pas encore été envoyé ; rien de nouveau → aucun e-mail", async () => {
    const later: NewsItem = { id: "L200", date: "2026-12-14", title: "Suite", body: "b" }
    const sentIds = REAL_NEWS.map((n) => n.id)
    expect(pickFreshNews(sentIds, [later, ...REAL_NEWS]).shown).toEqual([later])

    const { state, store } = fakeStore({ accounts: accounts(1) })
    state.campaigns.push({ id: 1, sendDate: "2026-12-03", subject: "s", newsIds: sentIds, items: [], status: "done" })
    expect(await runNewsletterTick({ now: TUE_WINTER_10H, store, sender, config: READY, news: REAL_NEWS, advice: [] })).toEqual({
      status: "skipped",
      reason: "rien-de-nouveau",
    })
    expect(sender).not.toHaveBeenCalled()
  })

  it("liste : L115, L118, L122, L123 datées du 28/11 ; entrées du ticket complètes pour L74, L100, L107, L157", () => {
    for (const id of ["L115", "L118", "L122", "L123"]) expect(REAL_NEWS.find((n) => n.id === id)?.date).toBe("2026-11-28")
    for (const id of ["L74", "L100", "L107", "L157"]) {
      const n = REAL_NEWS.find((x) => x.id === id)!
      expect(n.section && n.kind && n.where && n.cta && n.href).toBeTruthy()
    }
  })
})

describe("L109 — deux tickets (1/2 et 2/2)", () => {
  // Le 1/2 est daté du moment réel de l'envoi (jeudi 20 h) : le 2/2 n'est dû que 30 minutes plus tard.
  const fakeTicketStore = (audience: Partial<Audience>) => {
    const f = fakeStore(audience)
    f.state.clock = THU_20H
    return f
  }
  const nine: NewsItem[] = Array.from({ length: 9 }, (_, i) => ({ id: `M${i + 1}`, date: "2026-12-01", title: `Titre ${i + 1}`, body: "b" }))

  it("8 lignes → un seul ticket, aucun 2/2", async () => {
    const { state, store } = fakeStore({ accounts: accounts(2) })
    await runNewsletterTick({ now: THU_10H, store, sender, config: READY, news: nine.slice(0, 8) })
    expect(sent).toHaveLength(2)
    expect(sent[0].subject).toBe("Vos nouveautés DetailFlow : 8 nouveautés")
    expect(state.deliveries.every((d) => !d.part2At)).toBe(true)
    expect(state.campaigns[0].status).toBe("done")
  })

  it("9 lignes → « 1/2 » (8 lignes) tout de suite, « 2/2 » (1 ligne) seulement après 30 minutes", async () => {
    const { state, store } = fakeStore({ accounts: accounts(2) })
    state.clock = THU_20H
    const first = await runNewsletterTick({ now: THU_20H, store, sender, config: READY, news: nine })
    expect(first).toMatchObject({ sent: 2, completed: false, part2Sent: 0 })
    expect(sent.map((m) => m.subject)).toEqual(Array(2).fill("Vos nouveautés DetailFlow : 8 nouveautés (1/2)"))
    expect(state.campaigns[0].status).toBe("sending")

    // 29 minutes plus tard : rien. 30 minutes : le 2/2 part, la campagne se ferme.
    sent = []
    await runNewsletterTick({ now: new Date(THU_20H.getTime() + 29 * 60_000), store, sender, config: READY, news: nine })
    expect(sent).toHaveLength(0)
    const second = await runNewsletterTick({ now: new Date(THU_20H.getTime() + 30 * 60_000), store, sender, config: READY, news: nine })
    expect(second).toMatchObject({ part2Sent: 2, completed: true })
    expect(sent.map((m) => m.subject)).toEqual(Array(2).fill("Vos nouveautés DetailFlow : 1 nouveauté (2/2)"))
    expect(sent[0].html).toContain(">09</span>")
    expect(sent[0].idempotencyKey.endsWith("-p2")).toBe(true)
    expect(state.deliveries.map((d) => d.part2Id)).toEqual(["msg-1", "msg-2"])
    expect(state.campaigns[0].status).toBe("done")
  })

  it("double déclenchement → le 2/2 ne part qu'une fois par adresse", async () => {
    const { state, store } = fakeTicketStore({ accounts: accounts(3) })
    await runNewsletterTick({ now: THU_20H, store, sender, config: READY, news: nine })
    sent = []
    const later = new Date(THU_20H.getTime() + 40 * 60_000)
    await Promise.all([
      runNewsletterTick({ now: later, store, sender, config: READY, news: nine }),
      runNewsletterTick({ now: later, store, sender, config: READY, news: nine }),
    ])
    const tos = sent.map((m) => m.to)
    expect(tos).toHaveLength(3)
    expect(new Set(tos).size).toBe(3)
    expect(state.deliveries.every((d) => d.part2At)).toBe(true)
  })

  it("désinscrit ou rebond entre les deux tickets → pas de 2/2 pour lui, et la campagne se ferme quand même", async () => {
    const blocked = new Map()
    const { state, store } = fakeTicketStore({ accounts: accounts(3), blocked })
    await runNewsletterTick({ now: THU_20H, store, sender, config: READY, news: nine })
    sent = []
    blocked.set("owner1@garage.fr", "unsubscribed")
    blocked.set("owner2@garage.fr", "bounced")
    const r = await runNewsletterTick({ now: new Date(THU_20H.getTime() + 40 * 60_000), store, sender, config: READY, news: nine })
    expect(sent.map((m) => m.to)).toEqual(["owner0@garage.fr"])
    expect(r).toMatchObject({ part2Sent: 1, completed: true })
    expect(state.campaigns[0].status).toBe("done")
  })

  it("plainte sur le 1/2 → ligne « complained » : pas de 2/2", async () => {
    const { state, store } = fakeTicketStore({ accounts: accounts(2) })
    await runNewsletterTick({ now: THU_20H, store, sender, config: READY, news: nine })
    sent = []
    state.deliveries[0].status = "complained"
    await runNewsletterTick({ now: new Date(THU_20H.getTime() + 40 * 60_000), store, sender, config: READY, news: nine })
    expect(sent.map((m) => m.to)).toEqual(["owner1@garage.fr"])
  })

  it("le 2/2 part même si le plafond du jour est atteint, jusqu'à 21 h 59 le soir du premier envoi ; ensuite au mardi", async () => {
    const { state, store } = fakeTicketStore({ accounts: accounts(2) })
    await runNewsletterTick({ now: THU_20H, store, sender, config: READY, news: nine })
    sent = []
    // 22 h : trop tard, le 2/2 attend mardi 10 h.
    expect(await runNewsletterTick({ now: new Date("2026-12-03T21:00:00Z"), store, sender, config: READY, news: nine })).toEqual({
      status: "skipped",
      reason: "hors-fenetre",
    })
    expect(sent).toHaveLength(0)
    const tue = await runNewsletterTick({ now: TUE_WINTER_10H, store, sender, config: READY, news: nine, advice: [] })
    expect(tue).toMatchObject({ part2Sent: 2, completed: true })
    expect(state.campaigns[0].status).toBe("done")
  })

  it("copie au super-admin : un exemplaire par ticket", async () => {
    const { store } = fakeStore({ accounts: accounts(1) })
    await runNewsletterTick({ now: THU_20H, store, sender, config: READY, news: nine, copyTo: ["clement@exemple.fr"] })
    const copies = sent.filter((m) => m.to === "clement@exemple.fr").map((m) => m.subject)
    expect(copies).toEqual([
      "[Copie] Vos nouveautés DetailFlow : 8 nouveautés (1/2)",
      "[Copie] Vos nouveautés DetailFlow : 1 nouveauté (2/2)",
    ])
  })
})

describe("L109 — super-admin : compteur et journal alignés sur l'e-mail", () => {
  it("le journal n'affiche que les nouveautés présentes dans l'e-mail", () => {
    expect(newsIdsInEmail(["L97", "L96", "L82", "L77", "L75", "L73"], 4)).toEqual(["L97", "L96", "L82", "L77"])
    expect(newsIdsInEmail(["L97"], 1)).toEqual(["L97"])
    expect(newsIdsInEmail(["L97", "L96"], 0)).toEqual(["L97", "L96"])
  })

  it("« nouveautés prêtes » = nombre repris dans le prochain e-mail", () => {
    expect(pickFreshNews([], REAL_NEWS).shown).toHaveLength(REAL_NEWS.length)
    const page = readFileSync(join(process.cwd(), "app/super-admin/nouveautes/page.tsx"), "utf8")
    expect(page).not.toMatch(/pickFreshNews\([^)]*\)\.all\.length/)
    expect(page.match(/pickFreshNews\([^)]*\)\.shown\.length/g)).toHaveLength(2)
    expect(page).toContain("Chaque mardi à 10 h")
  })
})

describe("L109 — ticket 2/2 : identifiant rattaché aux plaintes et ouvertures (SQL)", () => {
  it("le webhook retrouve la ligne par l'identifiant du 1/2 OU du 2/2 ; la réservation du 2/2 est atomique", () => {
    const store = readFileSync(join(process.cwd(), "lib/newsletter/store.ts"), "utf8")
    expect(store).toMatch(/or\(eq\(newsletterDeliveries\.messageId, messageId\), eq\(newsletterDeliveries\.part2MessageId, messageId\)\)/)
    expect(store).toMatch(/claimPart2[\s\S]*isNull\(newsletterDeliveries\.part2SentAt\)[\s\S]*returning/)
  })
})

