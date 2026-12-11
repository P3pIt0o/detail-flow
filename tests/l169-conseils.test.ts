import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  isAdviceWindow,
  runNewsletterTick,
  weekBounds,
  type Audience,
  type CampaignRow,
  type NewsletterStore,
  type ScheduledCampaign,
} from "@/lib/newsletter/campaign"
import {
  ADVICE_PACK,
  adviceStock,
  adviceSubject,
  adviceToItem,
  campaignToItem,
  pickAdvice,
  validateCampaignInput,
  type AdviceEntry,
} from "@/lib/newsletter/conseils"
import { renderTicket } from "@/lib/newsletter/template"
import type { NewsletterConfig, NewsletterMessage } from "@/lib/newsletter/send"

process.env.BETTER_AUTH_SECRET = "test-secret-for-newsletter-0123456789"

// Jeudi 3 décembre 2026 (hiver, UTC+1) ; jeudi 9 juillet 2026 (été, UTC+2). Semaine du 30/11 au 06/12.
const THU_10H = new Date("2026-12-03T09:00:00Z")
const THU_9H = new Date("2026-12-03T08:00:00Z")
const THU_18H = new Date("2026-12-03T17:59:00Z")
const THU_19H = new Date("2026-12-03T18:00:00Z")
const THU_SUMMER_10H = new Date("2026-07-09T08:00:00Z")
const THU_SUMMER_9H = new Date("2026-07-09T07:59:00Z")
const TUE_10H = new Date("2026-12-01T09:00:00Z")
const SAT_11H = new Date("2026-12-05T10:00:00Z")

const READY: NewsletterConfig = {
  ready: true,
  from: "DetailFlow <bonjour@nouveautes.detailflow.fr>",
  accountFrom: "DetailFlow <bonjour@nouveautes.detailflow.fr>",
  missing: [],
  problems: [],
}

const entry = (id: string, theme: string, valide = true): AdviceEntry => ({
  id,
  categorie: "technique",
  theme,
  titre: `Titre ${id}`,
  texte: `Texte ${id}`,
  flowTitre: `Flow ${id}`,
  flowTexte: `Flow texte ${id}`,
  where: "Plus › Factures",
  href: "/admin/factures",
  cta: "Ouvrir",
  valide,
})
const PACK: AdviceEntry[] = [entry("A1", "t1"), entry("A2", "t2"), entry("A3", "t3")]

type Delivery = { id: number; campaignId: number; email: string; dayKey: string; status: string }

function fakeStore(opts: { audience?: Partial<Audience>; scheduled?: ScheduledCampaign[]; sentNews?: string[] } = {}) {
  const state = {
    campaigns: [] as CampaignRow[],
    deliveries: [] as Delivery[],
    scheduled: [...(opts.scheduled ?? [])],
    scheduledSent: [] as number[],
    seq: 1000,
    audience: { accounts: [], betaLeads: [], imported: [], blocked: new Map(), ...opts.audience } as Audience,
  }
  if (opts.sentNews) {
    state.campaigns.push({ id: 1, sendDate: "2026-12-01", subject: "n", newsIds: opts.sentNews, items: [], status: "done", kind: "nouveautes" })
  }
  const store: NewsletterStore = {
    async getSettings() {
      return { paused: false, since: null }
    },
    async countFailureStreak() {
      return 0
    },
    async hasSuccessfulDelivery(id) {
      return state.deliveries.some((d) => d.campaignId === id && d.status === "sent")
    },
    async releaseFailedDeliveries() {},
    async countDeliveriesOnDay(day) {
      return state.deliveries.filter((d) => d.dayKey === day).length
    },
    async countSendDaysBefore() {
      return 3
    },
    async listOpenCampaigns() {
      return state.campaigns.filter((c) => c.status === "sending")
    },
    async listSentNewsIds() {
      return state.campaigns.filter((c) => (c.kind ?? "nouveautes") === "nouveautes").flatMap((c) => c.newsIds)
    },
    async listSentAdviceIds() {
      return state.campaigns.filter((c) => c.kind === "conseil").map((c) => c.adviceId!)
    },
    async findDueScheduled(day) {
      return state.scheduled.find((s) => s.sendOn === day) ?? null
    },
    async markScheduledSent(id) {
      state.scheduledSent.push(id)
      state.scheduled = state.scheduled.filter((s) => s.id !== id)
    },
    async weekSendCounts(from, to, exclude) {
      const m = new Map<string, number>()
      for (const d of state.deliveries) {
        if (d.dayKey >= from && d.dayKey <= to && d.status !== "failed" && d.campaignId !== exclude) m.set(d.email, (m.get(d.email) ?? 0) + 1)
      }
      return m
    },
    async createCampaign(input) {
      if (state.campaigns.some((c) => c.sendDate === input.sendDate)) return null
      const row: CampaignRow = { id: state.campaigns.length + 1, status: "sending", ...input }
      state.campaigns.push(row)
      return row
    },
    async completeCampaign(id) {
      state.campaigns.find((c) => c.id === id)!.status = "done"
    },
    async loadAudience() {
      return state.audience
    },
    async listCampaignEmails(id) {
      return new Set(state.deliveries.filter((d) => d.campaignId === id).map((d) => d.email))
    },
    async claimDelivery({ campaignId, email, dayKey }) {
      if (state.deliveries.some((d) => d.campaignId === campaignId && d.email === email)) return null
      const id = ++state.seq
      state.deliveries.push({ id, campaignId, email, dayKey, status: "sending" })
      return id
    },
    async finishDelivery(id, r) {
      state.deliveries.find((d) => d.id === id)!.status = r.ok ? "sent" : "failed"
    },
    async releaseDelivery() {},
    async pause() {},
    async listPart2Pending() {
      return []
    },
    async claimPart2() {
      return false
    },
    async finishPart2() {},
  }
  return { state, store }
}

const accounts = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ email: `owner${i}@garage.fr`, name: "Julie Martin", emailVerified: true, superAdmin: false, companyName: "Garage Martin" }))

let sent: NewsletterMessage[] = []
const sender = vi.fn(async (m: NewsletterMessage) => {
  sent.push(m)
  return { ok: true, id: `msg-${sent.length}` }
})
beforeEach(() => {
  sent = []
  sender.mockClear()
})

const tick = (now: Date, store: NewsletterStore, advice: readonly AdviceEntry[] = PACK) =>
  runNewsletterTick({ now, store, sender, config: READY, advice, news: [] })

describe("L169 — choix du conseil", () => {
  it("premier conseil relu, jamais deux fois, ordre du pack", () => {
    expect(pickAdvice([], PACK)?.id).toBe("A1")
    expect(pickAdvice(["A1"], PACK)?.id).toBe("A2")
    expect(pickAdvice(["A1", "A2", "A3"], PACK)).toBeNull()
  })
  it("jamais deux thèmes identiques d'affilée", () => {
    const pack = [entry("A1", "x"), entry("A2", "x"), entry("A3", "y")]
    expect(pickAdvice(["A1"], pack)?.id).toBe("A3")
  })
  it("entrée non relue = jamais envoyée ; stock vide = rien", () => {
    const pack = [entry("A1", "x", false), entry("A2", "y", false)]
    expect(pickAdvice([], pack)).toBeNull()
    expect(adviceStock([], pack)).toBe(0)
    expect(adviceStock(["A1"], PACK)).toBe(2)
  })
  it("le pack livré n'est pas relu : aucun envoi tant que Clément ne valide pas", () => {
    expect(pickAdvice([], ADVICE_PACK)).toBeNull()
    expect(ADVICE_PACK.every((a) => a.valide === false)).toBe(true)
  })
})

describe("L169 — pack conseils-semaine.json", () => {
  const pages = (href: string) => existsSync(join(process.cwd(), "app/admin/(dashboard)", href.replace(/^\/admin\//, ""), "page.tsx"))
  it("au moins 12 entrées, catégories alternées, ids uniques", () => {
    expect(ADVICE_PACK.length).toBeGreaterThanOrEqual(12)
    expect(new Set(ADVICE_PACK.map((a) => a.id)).size).toBe(ADVICE_PACK.length)
    for (let i = 1; i < ADVICE_PACK.length; i++) {
      expect(ADVICE_PACK[i].categorie).not.toBe(ADVICE_PACK[i - 1].categorie)
      expect(ADVICE_PACK[i].theme).not.toBe(ADVICE_PACK[i - 1].theme)
    }
  })
  it("chaque fonction Flow citée existe (chemin d'écran admin vérifié)", () => {
    for (const a of ADVICE_PACK) {
      expect(a.href, a.id).toMatch(/^\/admin\/[a-z-]+$/)
      expect(pages(a.href), `${a.id} ${a.href}`).toBe(true)
      expect(a.where, a.id).toMatch(/^Plus › /)
    }
  })
  it("rédaction : aucun emoji, aucune mention d'IA, aucun chiffre, pas de « Flow sait tout » ni de questions Flow", () => {
    for (const a of ADVICE_PACK) {
      const all = [a.titre, a.texte, a.flowTitre, a.flowTexte, a.cta].join(" ")
      expect(all, a.id).not.toMatch(/\p{Extended_Pictographic}/u)
      expect(all, a.id).not.toMatch(/\b(IA|intelligence artificielle|ChatGPT|GPT)\b/i)
      expect(all, a.id).not.toMatch(/\d/)
      expect(all, a.id).not.toMatch(/sait tout|demandez à Flow/i)
    }
  })
})

describe("L169 — jour et heure (Paris)", () => {
  it("jeudi 10 h à 18 h 59, heure d'hiver et d'été ; jamais le mardi", () => {
    expect(isAdviceWindow(THU_10H)).toBe(true)
    expect(isAdviceWindow(THU_18H)).toBe(true)
    expect(isAdviceWindow(THU_9H)).toBe(false)
    expect(isAdviceWindow(THU_19H)).toBe(false)
    expect(isAdviceWindow(THU_SUMMER_10H)).toBe(true)
    expect(isAdviceWindow(THU_SUMMER_9H)).toBe(false)
    expect(isAdviceWindow(TUE_10H)).toBe(false)
  })
  it("semaine lundi–dimanche", () => {
    expect(weekBounds("2026-12-03")).toEqual({ from: "2026-11-30", to: "2026-12-06" })
    expect(weekBounds("2026-12-06")).toEqual({ from: "2026-11-30", to: "2026-12-06" })
    expect(weekBounds("2026-11-30")).toEqual({ from: "2026-11-30", to: "2026-12-06" })
  })
  it("jeudi 9 h : aucun accès base ; 19 h : le conseil ne part pas", async () => {
    const { state, store } = fakeStore({ audience: { accounts: accounts(1) }, sentNews: ["L1"] })
    const spy = vi.spyOn(store, "getSettings")
    expect(await tick(THU_9H, store)).toEqual({ status: "skipped", reason: "hors-fenetre" })
    expect(spy).not.toHaveBeenCalled()
    expect(await tick(THU_19H, store)).toEqual({ status: "skipped", reason: "hors-fenetre" })
    expect(sent).toHaveLength(0)
    expect(state.campaigns.filter((c) => c.kind === "conseil")).toHaveLength(0)
  })
})

describe("L169 — envoi du conseil du jeudi", () => {
  it("envoie le conseil aux comptes seulement (ni prospects, ni désinscrits, ni rebonds)", async () => {
    const { state, store } = fakeStore({
      sentNews: ["L1"],
      audience: {
        accounts: accounts(3),
        betaLeads: [{ email: "lead@x.fr", contactName: "L", phone: null, status: "new" }],
        imported: [{ email: "p@x.fr", firstName: "P", country: "FR", consent: true, source: "csv" }],
        blocked: new Map([
          ["owner1@garage.fr", "unsubscribed"],
          ["owner2@garage.fr", "bounced"],
        ]),
      },
    })
    const r = await tick(THU_10H, store)
    expect(r).toMatchObject({ status: "sent", sent: 1, completed: true })
    expect(sent.map((m) => m.to)).toEqual(["owner0@garage.fr"])
    const c = state.campaigns.find((x) => x.kind === "conseil")!
    expect(c.adviceId).toBe("A1")
    expect(c.sendDate).toBe("2026-12-03")
    expect(sent[0].subject).toBe("Le conseil de la semaine : Titre A1")
    expect(sent[0].html).toContain("FLOW VOUS FAIT GAGNER TANT DE TEMPS")
    expect(sent[0].html).toContain("POUR : GARAGE MARTIN")
    expect(sent[0].html).toContain("api/newsletter/unsubscribe")
  })

  it("idempotence : un deuxième passage ne renvoie rien", async () => {
    const { store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(2) } })
    await tick(THU_10H, store)
    const again = await tick(new Date(THU_10H.getTime() + 3600_000), store)
    expect(again).toMatchObject({ status: "skipped" })
    expect(sent).toHaveLength(2)
  })

  it("semaine suivante : conseil suivant, jamais le même", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(1) } })
    await tick(THU_10H, store)
    await tick(new Date("2026-12-10T09:00:00Z"), store)
    expect(state.campaigns.filter((c) => c.kind === "conseil").map((c) => c.adviceId)).toEqual(["A1", "A2"])
  })

  it("stock vide ou non relu : rien ne part", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(2) } })
    const r = await tick(THU_10H, store, [entry("B1", "x", false)])
    expect(r).toEqual({ status: "skipped", reason: "plus-de-conseil" })
    expect(sent).toHaveLength(0)
    expect(state.campaigns.filter((c) => c.kind === "conseil")).toHaveLength(0)
  })

  it("avant tout envoi de nouveautés, le jeudi garde le premier envoi des nouveautés", async () => {
    const { state, store } = fakeStore({ audience: { accounts: accounts(1) } })
    const r = await runNewsletterTick({
      now: THU_10H,
      store,
      sender,
      config: READY,
      advice: PACK,
      news: [{ id: "N1", date: "2026-12-01", title: "Un", body: "b" }],
    })
    expect(r).toMatchObject({ status: "sent" })
    expect(state.campaigns[0].kind ?? "nouveautes").toBe("nouveautes")
  })

  it("le jeudi n'écrit jamais dans la campagne du mardi : celle-ci repart avec son propre contenu", async () => {
    const { state, store } = fakeStore({ audience: { accounts: accounts(1) } })
    state.campaigns.push({
      id: 1,
      sendDate: "2026-12-01",
      subject: "Vos nouveautés DetailFlow : 1 nouveauté",
      newsIds: ["N1"],
      items: [{ title: "Reste du mardi", body: "b" }],
      status: "sending",
    })
    await tick(THU_10H, store)
    expect(sent).toHaveLength(1)
    expect(sent[0].subject).toContain("Vos nouveautés")
    expect(state.campaigns).toHaveLength(1)
  })
})

describe("L169 — limite de 2 e-mails collectifs par semaine et par adresse", () => {
  it("une adresse déjà à 2 envois dans la semaine est sautée, pas rattrapée", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(2) } })
    // owner0 : deux envois cette semaine (mardi + lundi) ; owner1 : un seul.
    state.deliveries.push(
      { id: 1, campaignId: 8, email: "owner0@garage.fr", dayKey: "2026-12-01", status: "sent" },
      { id: 2, campaignId: 9, email: "owner0@garage.fr", dayKey: "2026-11-30", status: "sent" },
      { id: 3, campaignId: 8, email: "owner1@garage.fr", dayKey: "2026-12-01", status: "sent" },
    )
    const r = await tick(THU_10H, store)
    expect(r).toMatchObject({ status: "sent", sent: 1, completed: true })
    expect(sent.map((m) => m.to)).toEqual(["owner1@garage.fr"])
    // Passage suivant : toujours pas rattrapée.
    await tick(new Date(THU_10H.getTime() + 3600_000), store)
    expect(sent).toHaveLength(1)
  })

  it("les envois de la semaine précédente ou échoués ne comptent pas", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(1) } })
    state.deliveries.push(
      { id: 1, campaignId: 8, email: "owner0@garage.fr", dayKey: "2026-11-24", status: "sent" },
      { id: 2, campaignId: 9, email: "owner0@garage.fr", dayKey: "2026-12-01", status: "failed" },
      { id: 3, campaignId: 7, email: "owner0@garage.fr", dayKey: "2026-12-01", status: "sent" },
    )
    await tick(THU_10H, store)
    expect(sent).toHaveLength(1)
  })
})

describe("L169 — campagne", () => {
  const camp: ScheduledCampaign = { id: 5, subject: "Fermeture de Noël", body: "Le <b>support</b> sera fermé.", ctaLabel: "Voir", ctaHref: "/admin", sendOn: "2026-12-05" }

  it("envoyée une seule fois à la date choisie, aux comptes", async () => {
    const { state, store } = fakeStore({
      sentNews: ["L1"],
      scheduled: [camp],
      audience: { accounts: accounts(2), imported: [{ email: "p@x.fr", firstName: "P", country: "FR", consent: true, source: "csv" }] },
    })
    const r = await tick(SAT_11H, store)
    expect(r).toMatchObject({ status: "sent", sent: 2, completed: true })
    expect(sent.map((m) => m.to).sort()).toEqual(["owner0@garage.fr", "owner1@garage.fr"])
    expect(sent[0].subject).toBe("Fermeture de Noël")
    expect(sent[0].html).toContain("&lt;b&gt;support&lt;/b&gt;")
    expect(sent[0].html).not.toContain("<b>support</b>")
    expect(state.scheduledSent).toEqual([5])
    expect(state.campaigns.find((c) => c.kind === "campagne")?.adviceId).toBe("S5")
    // Deuxième passage : rien.
    const again = await tick(new Date(SAT_11H.getTime() + 3600_000), store)
    expect(again).toMatchObject({ status: "skipped" })
    expect(sent).toHaveLength(2)
  })

  it("pas d'envoi un autre jour ni hors 10 h–18 h", async () => {
    const { store } = fakeStore({ sentNews: ["L1"], scheduled: [camp], audience: { accounts: accounts(1) } })
    expect(await tick(new Date("2026-12-04T10:00:00Z"), store)).toMatchObject({ status: "skipped" })
    expect(await tick(new Date("2026-12-05T08:00:00Z"), store)).toMatchObject({ status: "skipped" })
    expect(sent).toHaveLength(0)
  })

  it("validation : mardi et jeudi refusés, bouton invalide refusé, passé refusé", () => {
    const base = { subject: "S", body: "B", ctaLabel: "Go", ctaHref: "/admin", sendOn: "2026-12-05" }
    const today = "2026-12-01"
    expect(validateCampaignInput(base, today).ok).toBe(true)
    expect(validateCampaignInput({ ...base, sendOn: "2026-12-08" }, today).ok).toBe(false) // mardi
    expect(validateCampaignInput({ ...base, sendOn: "2026-12-10" }, today).ok).toBe(false) // jeudi
    expect(validateCampaignInput({ ...base, sendOn: "2026-12-01" }, today).ok).toBe(false)
    expect(validateCampaignInput({ ...base, sendOn: "pas une date" }, today).ok).toBe(false)
    for (const bad of ["javascript:alert(1)", "//evil.fr", "http://x.fr", "admin", "/a b", "", "data:text/html,x"]) {
      expect(validateCampaignInput({ ...base, ctaHref: bad }, today).ok, bad).toBe(false)
    }
    expect(validateCampaignInput({ ...base, ctaHref: "https://detailflow.fr/x" }, today).ok).toBe(true)
    expect(validateCampaignInput({ ...base, subject: "  " }, today).ok).toBe(false)
    expect(validateCampaignInput({ ...base, body: "x".repeat(2001) }, today).ok).toBe(false)
  })
})

describe("L169 — rendu du ticket", () => {
  it("conseil : blocs, temps passé, fin du ticket, désinscription, POUR", () => {
    const m = renderTicket({
      type: "conseil",
      item: adviceToItem(PACK[0]),
      subject: adviceSubject(PACK[0]),
      unsubscribeUrl: "https://x.fr/u?t=1",
      companyName: "Garage <Martin>",
      reportNumber: 7,
    })
    expect(m.html).toContain("LE CONSEIL")
    expect(m.html).toContain("FLOW S&#39;OCCUPE DE ÇA")
    expect(m.html).toContain("Temps passé de votre côté")
    expect(m.html).toContain("FLOW VOUS FAIT GAGNER TANT DE TEMPS")
    expect(m.html).toContain("POUR : GARAGE &lt;MARTIN&gt;")
    expect(m.html).toContain("Me désinscrire en un clic")
    expect(m.html).toContain("CONSEIL N° 007")
    expect(m.text).toContain("Temps passé de votre côté : 0 min")
    expect(m.text).toContain("https://x.fr/u?t=1")
    expect(m.html).not.toMatch(/\p{Extended_Pictographic}/u)
  })
  it("campagne : lien https gardé, interne préfixé", () => {
    const a = renderTicket({ type: "campagne", item: campaignToItem({ subject: "S", body: "B", ctaLabel: "Go", ctaHref: "https://detailflow.fr/x" }), subject: "S", unsubscribeUrl: "u" })
    expect(a.html).toContain('href="https://detailflow.fr/x"')
    const b = renderTicket({ type: "campagne", item: campaignToItem({ subject: "S", body: "B", ctaLabel: "Go", ctaHref: "/admin" }), subject: "S", unsubscribeUrl: "u", baseUrl: "https://s.fr" })
    expect(b.html).toContain('href="https://s.fr/admin"')
  })
})

describe("L169 — actions super-admin", () => {
  const requireSuperAdmin = vi.fn()
  const createScheduledCampaign = vi.fn()
  const cancelScheduledCampaign = vi.fn()
  vi.doMock("@/lib/admin", () => ({ requireSuperAdmin }))
  vi.doMock("@/lib/newsletter/store", () => ({
    createScheduledCampaign,
    cancelScheduledCampaign,
    importNewsletterContacts: vi.fn(),
    setNewsletterPaused: vi.fn(),
  }))
  vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }))
  const form = (o: Record<string, string>) => {
    const fd = new FormData()
    for (const [k, v] of Object.entries(o)) fd.set(k, v)
    return fd
  }
  // Premier samedi / jeudi de 2099 (la date doit être dans le futur).
  const firstWeekday = (wd: number) => {
    for (let d = 1; d <= 7; d++) {
      const iso = `2099-01-${String(d).padStart(2, "0")}`
      if (new Date(`${iso}T12:00:00Z`).getUTCDay() === wd) return iso
    }
    throw new Error("jour introuvable")
  }
  const valid = { subject: "S", body: "B", ctaLabel: "Go", ctaHref: "/admin", sendOn: firstWeekday(6) }

  it("non connecté ou simple admin : aucune écriture", async () => {
    requireSuperAdmin.mockRejectedValue(new Error("NEXT_NOT_FOUND"))
    const a = await import("@/app/super-admin/nouveautes/actions")
    await expect(a.createCampaignAction(null, form(valid))).rejects.toThrow()
    await expect(a.cancelCampaignAction(null, form({ id: "1" }))).rejects.toThrow()
    expect(createScheduledCampaign).not.toHaveBeenCalled()
    expect(cancelScheduledCampaign).not.toHaveBeenCalled()
  })

  it("super-admin : planifie, refuse un jeudi, annule", async () => {
    requireSuperAdmin.mockResolvedValue({ id: "u1" })
    createScheduledCampaign.mockResolvedValue(undefined)
    cancelScheduledCampaign.mockResolvedValue(true)
    const a = await import("@/app/super-admin/nouveautes/actions")
    expect(await a.createCampaignAction(null, form(valid))).toMatchObject({ ok: true })
    expect(createScheduledCampaign).toHaveBeenCalledTimes(1)
    expect(await a.createCampaignAction(null, form({ ...valid, sendOn: firstWeekday(4) }))).toMatchObject({ ok: false })
    expect(createScheduledCampaign).toHaveBeenCalledTimes(1)
    expect(await a.cancelCampaignAction(null, form({ id: "4" }))).toMatchObject({ ok: true })
    expect(await a.cancelCampaignAction(null, form({ id: "abc" }))).toMatchObject({ ok: false })
  })

  it("chaque action commence par requireSuperAdmin()", () => {
    const src = readFileSync(join(process.cwd(), "app/super-admin/nouveautes/actions.ts"), "utf8")
    for (const name of ["createCampaignAction", "cancelCampaignAction"]) {
      const body = src.slice(src.indexOf(`export async function ${name}`))
      expect(body.slice(0, 400)).toContain("await requireSuperAdmin()")
    }
  })
})
