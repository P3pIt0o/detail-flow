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

// Mercredi 2 décembre 2026 (heure d'hiver, UTC+1) et mercredi 1er juillet 2026 (heure d'été, UTC+2).
const WED_WINTER_10H = new Date("2026-12-02T09:00:00Z")
const WED_WINTER_9H = new Date("2026-12-02T08:00:00Z")
const WED_SUMMER_10H = new Date("2026-07-01T08:00:00Z")
const WED_SUMMER_9H = new Date("2026-07-01T07:59:00Z")
const SUN_18H = new Date("2026-12-06T17:30:00Z")
const SUN_19H = new Date("2026-12-06T18:00:00Z")
const THU_10H = new Date("2026-12-03T09:00:00Z")

const READY: NewsletterConfig = { ready: true, from: "DetailFlow <bonjour@nouveautes.detailflow.fr>", missing: [], problems: [] }

const NEWS: NewsItem[] = [
  { id: "N5", date: "2026-11-30", title: "Cinq", body: "b5" },
  { id: "N4", date: "2026-11-29", title: "Quatre", body: "b4" },
  { id: "N3", date: "2026-11-28", title: "Trois", body: "b3" },
  { id: "N2", date: "2026-11-27", title: "Deux", body: "b2" },
  { id: "N1", date: "2026-11-26", title: "Un", body: "b1" },
]

type Delivery = { id: number; campaignId: number; email: string; dayKey: string; status: string; at?: Date }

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
      Object.assign(state.deliveries.find((d) => d.id === id)!, { status: r.ok ? "sent" : "failed", at: stamp() })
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
  it("mercredi et dimanche de 10 h à 18 h, en heure d'hiver et d'été", () => {
    expect(isSendWindow(WED_WINTER_10H)).toBe(true)
    expect(isSendWindow(WED_WINTER_9H)).toBe(false)
    expect(isSendWindow(WED_SUMMER_10H)).toBe(true)
    expect(isSendWindow(WED_SUMMER_9H)).toBe(false)
    expect(isSendWindow(SUN_18H)).toBe(true)
    expect(isSendWindow(SUN_19H)).toBe(false)
    expect(isSendWindow(THU_10H)).toBe(false)
    expect(parisClock(WED_WINTER_10H)).toEqual({ weekday: 3, hour: 10, dayKey: "2026-12-02" })
  })

  it("prochain envoi lisible", () => {
    expect(nextSendLabel(THU_10H)).toBe("dimanche, 10 h")
    expect(nextSendLabel(WED_WINTER_9H)).toBe("aujourd'hui, 10 h")
    expect(nextSendLabel(SUN_19H)).toBe("mercredi, 10 h")
  })

  it("hors fenêtre → aucun accès base, aucun envoi", async () => {
    for (const now of [WED_WINTER_9H, WED_SUMMER_9H, THU_10H, SUN_19H]) {
      const { state, store } = fakeStore({ accounts: accounts(3) })
      const r = await runNewsletterTick({ now, store, sender, config: READY, news: NEWS })
      expect(r).toEqual({ status: "skipped", reason: "hors-fenetre" })
      expect(state.calls).toBe(0)
    }
    expect(sender).not.toHaveBeenCalled()
  })

  it("runScheduledNewsletter hors fenêtre ne charge même pas le module base", async () => {
    vi.doMock("@/lib/newsletter/store", () => {
      throw new Error("ne doit pas être chargé")
    })
    expect(await runScheduledNewsletter(THU_10H)).toEqual({ status: "skipped", reason: "hors-fenetre" })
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
    const r = await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: NEWS })
    expect(r).toEqual({ status: "skipped", reason: "rien-de-nouveau" })
    expect(sender).not.toHaveBeenCalled()
  })
})

describe("L109 — campagne", () => {
  it("4 plus récentes affichées, toutes marquées envoyées, objet sur la première, copie au super-admin", async () => {
    const { state, store } = fakeStore({ accounts: accounts(2) })
    const r = await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: NEWS, copyTo: ["Clement@Exemple.fr"] })
    expect(r).toMatchObject({ status: "sent", sent: 2, failed: 0, completed: true })
    const c = state.campaigns[0]
    expect(c.newsIds).toEqual(["N5", "N4", "N3", "N2", "N1"])
    expect(c.items.map((i) => i.title)).toEqual(["Cinq", "Quatre", "Trois", "Deux"])
    expect(c.subject).toBe("Nouveau : cinq")
    expect(c.status).toBe("done")
    const copy = sent.find((m) => m.to === "clement@exemple.fr")
    expect(copy?.subject).toBe("[Copie] Nouveau : cinq")
    expect(state.deliveries.map((d) => d.email)).not.toContain("clement@exemple.fr")
    const real = sent.filter((m) => m.to !== "clement@exemple.fr")
    expect(real).toHaveLength(2)
    expect(new Set(real.map((m) => m.idempotencyKey)).size).toBe(2)
  })

  it("une seule nouveauté → un seul bloc, rien d'inventé", async () => {
    const { state, store } = fakeStore({ accounts: accounts(1) })
    await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: [NEWS[0]] })
    expect(state.campaigns[0].items).toEqual([{ title: "Cinq", body: "b5" }])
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
    await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: NEWS })
    expect(sent.map((m) => m.to)).toEqual(["owner1@garage.fr"])
  })

  it("paliers 20 → 50 → 100 → 200, étalés sur la journée, reste au prochain jour avant toute nouvelle campagne", async () => {
    expect([0, 1, 2, 3, 9].map(dailyCap)).toEqual([20, 50, 100, 200, 200])
    expect(runBudget(20, 10)).toBe(3) // 9 passages restants (10 h → 18 h)
    expect(runBudget(20, 18)).toBe(20)
    expect(runBudget(0, 12)).toBe(0)

    const { state, store } = fakeStore({ accounts: accounts(100) })
    // Mercredi : passages de 10 h à 18 h.
    for (let h = 10; h <= 18; h++) {
      await runNewsletterTick({ now: new Date(Date.UTC(2026, 11, 2, h - 1)), store, sender, config: READY, news: NEWS })
    }
    expect(state.deliveries.filter((d) => d.dayKey === "2026-12-02")).toHaveLength(20)
    expect(state.campaigns).toHaveLength(1)
    expect(state.campaigns[0].status).toBe("sending")

    // Nouvelle nouveauté entre-temps : le reste de la campagne 1 part d'abord (palier 50).
    const more: NewsItem[] = [{ id: "N6", date: "2026-12-04", title: "Six", body: "b6" }, ...NEWS]
    for (let h = 10; h <= 18; h++) {
      await runNewsletterTick({ now: new Date(Date.UTC(2026, 11, 6, h - 1)), store, sender, config: READY, news: more })
    }
    expect(state.deliveries.filter((d) => d.dayKey === "2026-12-06")).toHaveLength(50)
    expect(state.campaigns).toHaveLength(1)
    expect(new Set(state.deliveries.map((d) => d.email)).size).toBe(70)
  })

  it("comptes servis avant les prospects", async () => {
    const { state, store } = fakeStore({
      accounts: accounts(2),
      betaLeads: [{ email: "lead@garage.fr", contactName: "Paul", phone: null, status: "new" }],
    })
    await runNewsletterTick({ now: new Date("2026-12-02T17:00:00Z"), store, sender, config: READY, news: NEWS })
    expect(state.deliveries.map((d) => d.email)).toEqual(["owner0@garage.fr", "owner1@garage.fr", "lead@garage.fr"])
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
    const r = await runNewsletterTick({ now: WED_WINTER_10H, store, sender: failing, config: READY, news: NEWS })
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

  it("objet : initiale en minuscule, sauf nom propre", () => {
    expect(newsletterSubject([{ title: "Votre agenda relié", body: "" }])).toBe("Nouveau : votre agenda relié")
    expect(newsletterSubject([{ title: "DetailFlow sur l'écran d'accueil", body: "" }])).toBe("Nouveau : DetailFlow sur l'écran d'accueil")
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
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(35)
  })

  it("désinscrit entre deux passages → exclu au passage suivant", async () => {
    const blocked = new Map()
    const { state, store } = fakeStore({ accounts: accounts(20), blocked })
    await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: NEWS })
    blocked.set("owner19@garage.fr", "unsubscribed")
    for (let h = 11; h <= 18; h++) {
      await runNewsletterTick({ now: new Date(Date.UTC(2026, 11, 2, h - 1)), store, sender, config: READY, news: NEWS })
    }
    expect(state.deliveries.map((d) => d.email)).not.toContain("owner19@garage.fr")
  })
})

describe("L109 — premier envoi : les 4 nouveautés les plus utiles des 30 derniers jours", () => {
  const FIRST = ["L82", "L123", "L115", "L75"]

  it("exactement L82, L123, L115, L75 ; objet de L82 ; toutes marquées envoyées ; puis plus rien", async () => {
    const { state, store } = fakeStore({ accounts: accounts(1) })
    await runNewsletterTick({ now: WED_WINTER_10H, store, sender, config: READY, news: REAL_NEWS })
    const c = state.campaigns[0]
    expect(c.subject).toBe("Nouveau : votre agenda iPhone ou Google relié")
    expect(newsIdsInEmail(c.newsIds, c.items.length)).toEqual(FIRST)
    expect(c.items.map((i) => i.title)).toEqual(FIRST.map((id) => REAL_NEWS.find((n) => n.id === id)!.title))
    expect([...c.newsIds].sort()).toEqual(REAL_NEWS.map((n) => n.id).sort())
    const next = await runNewsletterTick({ now: SUN_18H, store, sender, config: READY, news: REAL_NEWS })
    expect(next).toEqual({ status: "skipped", reason: "rien-de-nouveau" })
  })

  it("une entrée de plus de 30 jours est écartée (30 jours pile : gardée)", () => {
    // L75 est datée du 24/11/2026.
    expect(pickFreshNews([], REAL_NEWS, "2026-12-24").shown.map((n) => n.id)).toEqual(FIRST)
    expect(pickFreshNews([], REAL_NEWS, "2026-12-25").shown.map((n) => n.id)).toEqual(["L82", "L123", "L115"])
  })

  it("tout a plus de 30 jours au premier envoi → aucun e-mail", () => {
    expect(pickFreshNews([], REAL_NEWS, "2027-03-01").shown).toEqual([])
  })

  it("envoi suivant : les plus récentes non envoyées", () => {
    const later: NewsItem = { id: "L200", date: "2026-12-04", title: "Suite", body: "b" }
    const sentIds = REAL_NEWS.map((n) => n.id)
    expect(pickFreshNews(sentIds, [later, ...REAL_NEWS], "2026-12-06").shown).toEqual([later])
  })

  it("liste : L115, L118, L122, L123 datées du 28/11", () => {
    for (const id of ["L115", "L118", "L122", "L123"]) expect(REAL_NEWS.find((n) => n.id === id)?.date).toBe("2026-11-28")
    expect(REAL_NEWS).toHaveLength(10)
  })
})

describe("L109 — super-admin : compteur et journal alignés sur l'e-mail", () => {
  it("le journal n'affiche que les nouveautés présentes dans l'e-mail", () => {
    expect(newsIdsInEmail(["L97", "L96", "L82", "L77", "L75", "L73"], 4)).toEqual(["L97", "L96", "L82", "L77"])
    expect(newsIdsInEmail(["L97"], 1)).toEqual(["L97"])
    expect(newsIdsInEmail(["L97", "L96"], 0)).toEqual(["L97", "L96"])
  })

  it("« nouveautés prêtes » = nombre repris dans le prochain e-mail (4 au départ, pas 6)", () => {
    expect(pickFreshNews([], REAL_NEWS, "2026-12-02").shown).toHaveLength(4)
    const page = readFileSync(join(process.cwd(), "app/super-admin/nouveautes/page.tsx"), "utf8")
    expect(page).not.toMatch(/pickFreshNews\([^)]*\)\.all\.length/)
    expect(page.match(/pickFreshNews\([^)]*\)\.shown\.length/g)).toHaveLength(2)
  })
})
