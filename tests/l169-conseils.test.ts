import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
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
  adviceToItem,
  campaignToItem,
  pickAdvice,
  validateCampaignInput,
  type AdviceEntry,
} from "@/lib/newsletter/conseils"
import { renderNewsletter, renderTicket } from "@/lib/newsletter/template"
import { listNews, pickFreshNews } from "@/lib/newsletter/news"
import { buildPlusGroups } from "@/lib/admin/nav"
import type { NewsletterConfig, NewsletterMessage } from "@/lib/newsletter/send"

process.env.BETTER_AUTH_SECRET = "test-secret-for-newsletter-0123456789"

// Mardi 1er décembre 2026 (hiver, UTC+1) ; mardi 7 juillet 2026 (été, UTC+2). Semaine du 30/11 au 06/12.
const TUE_10H = new Date("2026-12-01T09:00:00Z")
const TUE_9H = new Date("2026-12-01T08:00:00Z")
const TUE_19H = new Date("2026-12-01T18:00:00Z")
const TUE_SUMMER_10H = new Date("2026-07-07T08:00:00Z")
const TUE_SUMMER_9H = new Date("2026-07-07T07:59:00Z")
const THU_10H = new Date("2026-12-03T09:00:00Z")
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
  feature: "flow",
  zeroMin: true,
  valide,
})
const PACK: AdviceEntry[] = [entry("A1", "t1"), { ...entry("A2", "t2"), categorie: "business" }, entry("A3", "t3")]

type Delivery = { id: number; campaignId: number; email: string; dayKey: string; status: string }

function fakeStore(opts: { audience?: Partial<Audience>; scheduled?: ScheduledCampaign[]; sentNews?: string[] } = {}) {
  const state = {
    campaigns: [] as CampaignRow[],
    deliveries: [] as Delivery[],
    scheduled: [...(opts.scheduled ?? [])],
    scheduledSent: [] as number[],
    part2: new Set<number>(),
    offers: [] as { partnerName: string; name: string; promoCode: string; url: string }[],
    rights: true,
    seq: 1000,
    audience: { accounts: [], betaLeads: [], imported: [], blocked: new Map(), ...opts.audience } as Audience,
  }
  if (opts.sentNews) {
    state.campaigns.push({ id: 1, sendDate: "2026-11-24", subject: "n", newsIds: opts.sentNews, items: [], status: "done", kind: "nouveautes" })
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
      return state.campaigns.filter((c) => (c.kind ?? "nouveautes") === "nouveautes" && c.adviceId).map((c) => c.adviceId!)
    },
    async findDueScheduled(day) {
      return state.scheduled.filter((s) => s.sendOn <= day && !state.scheduledSent.includes(s.id)).sort((a, b) => a.sendOn.localeCompare(b.sendOn))[0] ?? null
    },
    async claimScheduled(id) {
      if (state.scheduledSent.includes(id)) return false
      state.scheduledSent.push(id)
      return true
    },
    async releaseScheduled(id) {
      state.scheduledSent = state.scheduledSent.filter((x) => x !== id)
    },
    async listPartnerOffers() {
      return state.offers
    },
    async canUseFeature() {
      return state.rights
    },
    async hasTicketOn(dayKey) {
      return state.campaigns.some((c) => c.sendDate === dayKey && c.kind !== "campagne")
    },
    async weekSendCounts(from, to, exclude) {
      const m = new Map<string, number>()
      for (const d of state.deliveries) {
        if (d.dayKey >= from && d.dayKey <= to && d.status !== "failed" && d.campaignId !== exclude) m.set(d.email, (m.get(d.email) ?? 0) + (state.part2.has(d.id) ? 2 : 1))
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
  it("jamais deux catégories identiques d'affilée", () => {
    const pack = [entry("A1", "x"), entry("A2", "y"), { ...entry("A3", "z"), categorie: "business" as const }]
    expect(pickAdvice(["A1"], pack)?.id).toBe("A3")
  })
  it("vrai pack, seuls C01 et C04 relus (deux « technique ») : C04 ne suit pas C01", () => {
    const pack = ADVICE_PACK.map((a) => ({ ...a, valide: a.id === "C01" || a.id === "C04" }))
    expect(pickAdvice([], pack)?.id).toBe("C01")
    expect(pickAdvice(["C01"], pack)).toBeNull()
  })
  it("« 0 min » seulement si l'entrée est déclarée sans action restante ; aucune entrée du pack actuel ne l'est", () => {
    const render = (a: AdviceEntry) =>
      renderNewsletter({ items: [], advice: adviceToItem(a), kind: "account", source: null, unsubscribeUrl: "u" })
    for (const a of ADVICE_PACK.filter((x) => x.flowTitre)) {
      const m = render(a)
      expect(m.html, a.id).toContain("FLOW VOUS FAIT GAGNER TANT DE TEMPS")
      expect(m.html + m.text, a.id).not.toContain("0 min")
    }
    expect(render(PACK[0]).text).toContain("Temps passé de votre côté : 0 min")
  })
  it("entrée non relue = jamais envoyée ; stock vide = rien", () => {
    const pack = [entry("A1", "x", false), entry("A2", "y", false)]
    expect(pickAdvice([], pack)).toBeNull()
    expect(adviceStock([], pack)).toBe(0)
    expect(adviceStock(["A1"], PACK)).toBe(2)
  })
  it("un conseil non validé n'est jamais envoyé", () => {
    for (const a of ADVICE_PACK.filter((x) => !x.valide)) expect(pickAdvice([], [a])).toBeNull()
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
  it("bloc Flow : complet ou absent, libellé exact du menu, droit déclaré", () => {
    const menu = buildPlusGroups({ intent: null, customSiteKey: null }).flatMap((g) => g.items)
    for (const a of ADVICE_PACK) {
      if (!a.flowTitre) {
        expect([a.flowTexte, a.where, a.href, a.cta, a.feature], a.id).toEqual([undefined, undefined, undefined, undefined, undefined])
        continue
      }
      expect(pages(a.href!), `${a.id} ${a.href}`).toBe(true)
      expect(a.where, a.id).toBe(`Plus › ${menu.find((i) => i.href === a.href)?.label}`)
      expect(a.feature, a.id).toBe(a.href === "/admin/produits" ? "expense_management" : "flow")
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
  it("le conseil part avec le ticket du mardi 10 h, heure d'hiver et d'été", async () => {
    for (const [at, ok] of [
      [TUE_10H, true],
      [TUE_SUMMER_10H, true],
      [TUE_SUMMER_9H, false],
    ] as const) {
      sent = []
      const { store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(1) } })
      await tick(at, store)
      expect(sent.length > 0, at.toISOString()).toBe(ok)
    }
  })
  it("aucun envoi de conseil le jeudi : plus d'envoi séparé", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(1) } })
    expect(await tick(THU_10H, store)).toEqual({ status: "skipped", reason: "hors-fenetre" })
    expect(sent).toHaveLength(0)
    expect(state.campaigns).toHaveLength(1)
  })
  it("semaine lundi–dimanche", () => {
    expect(weekBounds("2026-12-03")).toEqual({ from: "2026-11-30", to: "2026-12-06" })
    expect(weekBounds("2026-12-06")).toEqual({ from: "2026-11-30", to: "2026-12-06" })
    expect(weekBounds("2026-11-30")).toEqual({ from: "2026-11-30", to: "2026-12-06" })
  })
  it("mardi 9 h : aucun accès base ; 19 h : rien ne part", async () => {
    const { state, store } = fakeStore({ audience: { accounts: accounts(1) }, sentNews: ["L1"] })
    const spy = vi.spyOn(store, "getSettings")
    expect(await tick(TUE_9H, store)).toEqual({ status: "skipped", reason: "hors-fenetre" })
    expect(spy).not.toHaveBeenCalled()
    expect(await tick(TUE_19H, store)).toEqual({ status: "skipped", reason: "hors-fenetre" })
    expect(sent).toHaveLength(0)
    expect(state.campaigns).toHaveLength(1)
  })
})

describe("L169 — conseil dans le ticket du mardi", () => {
  it("un seul ticket : conseil seul (sans nouveauté), comptes et prospects, ni désinscrits ni rebonds", async () => {
    const { state, store } = fakeStore({
      sentNews: ["L1"],
      audience: {
        accounts: accounts(3),
        imported: [{ email: "p@x.fr", firstName: "P", country: "FR", consent: true, source: "csv" }],
        blocked: new Map([
          ["owner1@garage.fr", "unsubscribed"],
          ["owner2@garage.fr", "bounced"],
        ]),
      },
    })
    // Comptes d'abord, prospects au passage suivant (moteur L109).
    expect(await tick(TUE_10H, store)).toMatchObject({ status: "sent", sent: 1, completed: false })
    expect(await tick(new Date(TUE_10H.getTime() + 3600_000), store)).toMatchObject({ status: "sent", sent: 1, completed: true })
    expect(sent.map((m) => m.to).sort()).toEqual(["owner0@garage.fr", "p@x.fr"])
    const c = state.campaigns.find((x) => x.sendDate === "2026-12-01")!
    expect(c.kind ?? "nouveautes").toBe("nouveautes")
    expect(c.adviceId).toBe("A1")
    const account = sent.find((m) => m.to === "owner0@garage.fr")!
    expect(account.html).toContain("ASTUCE TERRAIN")
    expect(account.html).toContain("Titre A1")
    expect(account.html).toContain("FLOW S'OCCUPE DE ÇA")
    expect(account.html).toContain("POUR : GARAGE MARTIN")
    expect(account.html).toContain("api/newsletter/unsubscribe")
    expect(account.html).not.toContain("TOTAL")
    // Prospect : le conseil, mais jamais « Flow s'occupe de ça » (réservé aux comptes).
    const prospect = sent.find((m) => m.to === "p@x.fr")!
    expect(prospect.html).toContain("Titre A1")
    expect(prospect.html).not.toContain("FLOW S'OCCUPE DE ÇA")
    expect(prospect.text).not.toContain("FLOW S'OCCUPE DE ÇA")
  })

  it("avec des nouveautés : conseil en 01, nouveautés ensuite", async () => {
    const { store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(1) } })
    await runNewsletterTick({
      now: TUE_10H,
      store,
      sender,
      config: READY,
      advice: PACK,
      news: [{ id: "N1", date: "2026-12-01", title: "Une nouveauté", body: "b" }],
    })
    expect(sent).toHaveLength(1)
    expect(sent[0].subject).toContain("1 nouveauté")
    expect(sent[0].html.indexOf("ASTUCE TERRAIN")).toBeLessThan(sent[0].html.indexOf("Une nouveauté"))
    expect(sent[0].html).toContain(">02</span>")
  })

  it("idempotence : un deuxième passage ne renvoie rien", async () => {
    const { store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(2) } })
    await tick(TUE_10H, store)
    const again = await tick(new Date(TUE_10H.getTime() + 3600_000), store)
    expect(again).toMatchObject({ status: "skipped" })
    expect(sent).toHaveLength(2)
  })

  it("semaine suivante : conseil suivant, jamais le même", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(1) } })
    await tick(TUE_10H, store)
    await tick(new Date("2026-12-08T09:00:00Z"), store)
    expect(state.campaigns.filter((c) => c.adviceId).map((c) => c.adviceId)).toEqual(["A1", "A2"])
  })

  it("stock vide ou non relu et rien de nouveau : rien ne part", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(2) } })
    const r = await tick(TUE_10H, store, [entry("B1", "x", false)])
    expect(r).toEqual({ status: "skipped", reason: "rien-de-nouveau" })
    expect(sent).toHaveLength(0)
    expect(state.campaigns).toHaveLength(1)
  })

  it("stock non relu mais nouveautés : le ticket part sans conseil", async () => {
    const { store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(1) } })
    await runNewsletterTick({
      now: TUE_10H,
      store,
      sender,
      config: READY,
      advice: [entry("B1", "x", false)],
      news: [{ id: "N1", date: "2026-12-01", title: "Une nouveauté", body: "b" }],
    })
    expect(sent).toHaveLength(1)
    expect(sent[0].html).not.toContain("ASTUCE TERRAIN")
  })

  it("premier envoi (hors mardi) : nouveautés obligatoires, pas de conseil seul", async () => {
    const { store } = fakeStore({ audience: { accounts: accounts(1) } })
    expect(await tick(new Date("2026-12-02T10:00:00Z"), store)).toEqual({ status: "skipped", reason: "rien-de-nouveau" })
    expect(sent).toHaveLength(0)
  })

  it("la copie super-admin porte aussi le conseil", async () => {
    const { store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(1) } })
    await runNewsletterTick({ now: TUE_10H, store, sender, config: READY, advice: PACK, news: [], copyTo: ["clement@detailflow.fr"] })
    const copy = sent.find((m) => m.to === "clement@detailflow.fr")!
    expect(copy.html).toContain("ASTUCE TERRAIN")
  })
})

describe("L169 — limite de 2 e-mails collectifs par semaine et par adresse", () => {
  it("une adresse déjà à 2 envois dans la semaine est sautée, pas rattrapée", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(2) } })
    // owner0 : deux envois déjà cette semaine (lundi : deux campagnes) ; owner1 : un seul.
    state.deliveries.push(
      { id: 1, campaignId: 8, email: "owner0@garage.fr", dayKey: "2026-11-30", status: "sent" },
      { id: 2, campaignId: 9, email: "owner0@garage.fr", dayKey: "2026-11-30", status: "sent" },
      { id: 3, campaignId: 8, email: "owner1@garage.fr", dayKey: "2026-11-30", status: "sent" },
    )
    const r = await tick(TUE_10H, store)
    expect(r).toMatchObject({ status: "sent", sent: 1, completed: true })
    expect(sent.map((m) => m.to)).toEqual(["owner1@garage.fr"])
    // Passage suivant : toujours pas rattrapée.
    await tick(new Date(TUE_10H.getTime() + 3600_000), store)
    expect(sent).toHaveLength(1)
  })

  it("les envois de la semaine précédente ou échoués ne comptent pas", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(1) } })
    state.deliveries.push(
      { id: 1, campaignId: 8, email: "owner0@garage.fr", dayKey: "2026-11-24", status: "sent" },
      { id: 2, campaignId: 9, email: "owner0@garage.fr", dayKey: "2026-11-30", status: "failed" },
      { id: 3, campaignId: 7, email: "owner0@garage.fr", dayKey: "2026-11-30", status: "sent" },
    )
    await tick(TUE_10H, store)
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

  it("campagne non créée (date déjà prise) : reste planifiée, rien n'est marqué envoyé", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], scheduled: [camp], audience: { accounts: accounts(1) } })
    const r = await tick(SAT_11H, { ...store, createCampaign: async () => null })
    expect(r).toMatchObject({ status: "skipped" })
    expect(state.scheduledSent).toEqual([])
    expect(sent).toHaveLength(0)
  })

  it("pas d'envoi un autre jour ni hors 10 h–18 h", async () => {
    const { store } = fakeStore({ sentNews: ["L1"], scheduled: [camp], audience: { accounts: accounts(1) } })
    expect(await tick(new Date("2026-12-04T10:00:00Z"), store)).toMatchObject({ status: "skipped" })
    expect(await tick(new Date("2026-12-05T08:00:00Z"), store)).toMatchObject({ status: "skipped" })
    expect(sent).toHaveLength(0)
  })

  it("validation : mardi refusé (ticket de la semaine), bouton invalide refusé, passé refusé", () => {
    const base = { subject: "S", body: "B", ctaLabel: "Go", ctaHref: "/admin", sendOn: "2026-12-05" }
    const today = "2026-12-01"
    expect(validateCampaignInput(base, today).ok).toBe(true)
    expect(validateCampaignInput({ ...base, sendOn: "2026-12-08" }, today).ok).toBe(false) // mardi
    expect(validateCampaignInput({ ...base, sendOn: "2026-12-10" }, today).ok).toBe(true) // jeudi : libre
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

describe("L169 — correctifs de revue", () => {
  const camp: ScheduledCampaign = { id: 5, subject: "Annonce", body: "B", ctaLabel: "Voir", ctaHref: "/admin", sendOn: "2026-12-04" }

  it("sans le droit de la formule : le conseil part, sans bloc Flow ni phrase de fin", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(1).map((a) => ({ ...a, companyId: 3 })) } })
    state.rights = false
    const spy = vi.spyOn(store, "canUseFeature")
    await tick(TUE_10H, store)
    expect(spy).toHaveBeenCalledWith(3, "flow")
    expect(sent[0].html).toContain("Titre A1")
    expect(sent[0].html).not.toContain("FLOW S'OCCUPE DE ÇA")
    expect(sent[0].html).not.toContain("0 min")
  })

  it("code partenaire : comptes seulement, 3 au plus, numéroté 02", async () => {
    const { state, store } = fakeStore({
      sentNews: ["L1"],
      audience: { accounts: accounts(1), imported: [{ email: "p@x.fr", firstName: "P", country: "FR", consent: true, source: "csv" }] },
    })
    state.offers = [1, 2, 3, 4].map((n) => ({ partnerName: "Fournisseur", name: `Produit ${n}`, promoCode: `CODE${n}`, url: `https://x.fr/${n}` }))
    await tick(TUE_10H, store)
    await tick(new Date(TUE_10H.getTime() + 3600_000), store)
    const account = sent.find((m) => m.to === "owner0@garage.fr")!
    expect(account.html).toContain(">02</span>&nbsp; CODE PARTENAIRE")
    expect(account.text).toContain("CODE3")
    expect(account.html).not.toContain("CODE4")
    expect(sent.find((m) => m.to === "p@x.fr")!.html).not.toContain("CODE PARTENAIRE")
  })

  it("campagne en retard : reprise", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], scheduled: [camp], audience: { accounts: accounts(1) } })
    expect(await tick(SAT_11H, store)).toMatchObject({ status: "sent", sent: 1 })
    expect(state.campaigns.at(-1)?.adviceId).toBe("S5")
  })

  it("un reliquat de prospects ne bloque ni la campagne ni le ticket suivant", async () => {
    const imported = Array.from({ length: 400 }, (_, i) => ({ email: `p${i}@x.fr`, firstName: "P", country: "FR", consent: true, source: "csv" }))
    const { state, store } = fakeStore({ sentNews: ["L1"], scheduled: [{ ...camp, sendOn: "2026-12-05" }], audience: { accounts: accounts(1), imported } })
    await tick(TUE_10H, store)
    await tick(new Date(TUE_10H.getTime() + 3600_000), store)
    await tick(SAT_11H, store)
    await tick(new Date("2026-12-08T09:00:00Z"), store)
    expect(state.campaigns.slice(1).map((c) => c.sendDate)).toEqual(["2026-12-01", "2026-12-05", "2026-12-08"])
    expect(sent.filter((m) => m.to === "owner0@garage.fr")).toHaveLength(3)
  })

  it("compte inscrit entre deux mardis : le ticket de la semaine part avant le reliquat", async () => {
    const imported = Array.from({ length: 400 }, (_, i) => ({ email: `p${i}@x.fr`, firstName: "P", country: "FR", consent: true, source: "csv" }))
    const { state, store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(1), imported } })
    await tick(TUE_10H, store)
    await tick(new Date(TUE_10H.getTime() + 3600_000), store)
    state.audience.accounts = accounts(2)
    await tick(new Date("2026-12-08T09:00:00Z"), store)
    expect(state.campaigns.at(-1)).toMatchObject({ sendDate: "2026-12-08", adviceId: "A2" })
    expect(sent.find((m) => m.to === "owner1@garage.fr")!.html).toContain("Titre A2")
    // 2e passage du même mardi : l'ancien ticket resté ouvert ne sert plus que les prospects.
    const before = sent.length
    await tick(new Date("2026-12-08T10:00:00Z"), store)
    expect(sent.length).toBeGreaterThan(before)
    expect(sent.filter((m) => m.to === "owner1@garage.fr")).toHaveLength(1)
  })

  it("la majorité des comptes au plafond : la campagne attend, puis part la semaine suivante", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], scheduled: [camp], audience: { accounts: accounts(3) } })
    for (const [id, owner] of [[1, 0], [2, 0], [3, 1], [4, 1]]) {
      state.deliveries.push({ id, campaignId: 80 + id, email: `owner${owner}@garage.fr`, dayKey: "2026-11-30", status: "sent" })
    }
    await tick(SAT_11H, store)
    expect(sent).toHaveLength(0)
    expect(state.scheduledSent).toEqual([])
    await tick(new Date("2026-12-07T10:00:00Z"), store)
    expect(sent).toHaveLength(3)
  })

  it("ticket : titre NOUVEAUTÉS numéroté, « 0 min » dans le bloc Flow, 440 px (ticket v2), bouton pleine largeur sur mobile", () => {
    const base = { items: [{ title: "Nouvelle chose", body: "b" }], source: null, unsubscribeUrl: "u", advice: adviceToItem(PACK[0]) }
    const offers = [{ title: "Produit", body: "Partenaire", code: "C", href: "https://x.fr", block: "partner" as const }]
    for (const [extra, num] of [[{}, "02"], [{ offers }, "03"]] as const) {
      const m = renderNewsletter({ ...base, ...extra, kind: "account" })
      expect(m.html).toContain(`>${num}</span>&nbsp; NOUVEAUTÉS`)
      expect(m.text).toContain(`${num} NOUVEAUTÉS`)
      expect(m.html.indexOf("0 min")).toBeLessThan(m.html.indexOf("Nouvelle chose"))
      expect(m.text.indexOf("0 min")).toBeLessThan(m.text.indexOf("Nouvelle chose"))
      expect(m.html).toContain("max-width:440px") // ticket v2 (11/12, validé par Clément) : 440 px au lieu de 640
      expect(m.html).toMatch(/@media[^{]*max-width:480px[^<]*\.cta\{display:block!important/)
    }
    expect(renderNewsletter({ ...base, advice: null, kind: "account" }).html).not.toContain("&nbsp; NOUVEAUTÉS")
  })

  it("annonce : la réserve « quand il le peut » de la fiche", () => {
    const src = readFileSync(join(process.cwd(), "lib/newsletter/news.ts"), "utf8")
    expect(src).toContain("Chaque mardi, un conseil de terrain dans votre ticket, et ce que Flow fait à votre place quand il le peut.")
  })

  it("aucun compte éligible : campagne ni créée, ni marquée envoyée, ni copiée", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], scheduled: [camp], audience: { accounts: accounts(1) } })
    state.deliveries.push(
      { id: 1, campaignId: 8, email: "owner0@garage.fr", dayKey: "2026-11-30", status: "sent" },
      { id: 2, campaignId: 9, email: "owner0@garage.fr", dayKey: "2026-12-01", status: "sent" },
    )
    await runNewsletterTick({ now: SAT_11H, store, sender, config: READY, advice: PACK, news: [], copyTo: ["c@detailflow.fr"] })
    expect(sent).toHaveLength(0)
    expect(state.scheduledSent).toEqual([])
    expect(state.campaigns).toHaveLength(1)
  })

  it("annulation concurrente : rien n'est créé", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], scheduled: [camp], audience: { accounts: accounts(1) } })
    await tick(SAT_11H, { ...store, claimScheduled: async () => false })
    expect(sent).toHaveLength(0)
    expect(state.campaigns).toHaveLength(1)
  })

  it("le ticket 2/2 compte comme un envoi de plus", async () => {
    const { state, store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(1) } })
    state.deliveries.push({ id: 1, campaignId: 8, email: "owner0@garage.fr", dayKey: "2026-11-30", status: "sent" })
    state.part2.add(1)
    await tick(TUE_10H, store)
    expect(sent).toHaveLength(0)
  })

  it("contenu figé : le conseil retiré du pack reste envoyé aux destinataires restants", async () => {
    const { store } = fakeStore({ sentNews: ["L1"], audience: { accounts: accounts(100) } })
    await tick(TUE_10H, store)
    await tick(new Date(TUE_10H.getTime() + 3600_000), store, [])
    expect(sent).toHaveLength(100)
    expect(sent.at(-1)!.html).toContain("Titre A1")
  })

  it("entrée L169 des nouveautés écartée tant qu'aucun conseil n'est validé", () => {
    const valide = ADVICE_PACK.some((a) => a.valide)
    expect(listNews().some((n) => n.id === "L169")).toBe(valide)
    expect(pickFreshNews([]).all.some((n) => n.id === "L169")).toBe(valide)
  })

  it("bouton du conseil : bleu et pleine largeur", () => {
    const m = renderNewsletter({ items: [], kind: "account", source: null, unsubscribeUrl: "u", advice: adviceToItem(PACK[0]) })
    expect(m.html).toMatch(/<a class="cta" href="[^"]*\/admin\/factures" style="display:inline-block;[^"]*background:#3B82FF/)
  })
})

describe("L169 — rendu du ticket", () => {
  it("ticket du mardi avec conseil : 01 ASTUCE TERRAIN, Flow pour les comptes, texte échappé, désinscription, POUR", () => {
    const item = { ...adviceToItem(PACK[0]), body: "Texte <b>gras</b>" }
    const base = { items: [], source: null, unsubscribeUrl: "https://x.fr/u?t=1", companyName: "Garage <Martin>", reportNumber: 7, advice: item }
    const m = renderNewsletter({ ...base, kind: "account" })
    expect(m.html).toContain("ASTUCE TERRAIN")
    expect(m.html).toContain("FLOW S'OCCUPE DE ÇA")
    expect(m.html).toContain("Texte &lt;b&gt;gras&lt;/b&gt;")
    expect(m.html).toContain("POUR : GARAGE &lt;MARTIN&gt;")
    expect(m.html).toContain("Me désinscrire en un clic")
    expect(m.html).not.toContain("TOTAL")
    expect(m.text).toContain("01 ASTUCE TERRAIN")
    expect(m.text).toContain("https://x.fr/u?t=1")
    expect(m.html).not.toMatch(/\p{Extended_Pictographic}/u)
    const p = renderNewsletter({ ...base, kind: "prospect" })
    expect(p.html).toContain("ASTUCE TERRAIN")
    expect(p.html).not.toContain("FLOW S'OCCUPE DE ÇA")
    // Fin de ticket « Flow » : comptes seulement.
    expect(m.html).toContain("Temps passé de votre côté : 0 min")
    expect(m.text).toContain("FLOW VOUS FAIT GAGNER TANT DE TEMPS")
    expect(p.html).not.toContain("FLOW VOUS FAIT GAGNER TANT DE TEMPS")
    expect(m.html).toContain("Le conseil de la semaine")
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
  const findCampaignConflict = vi.fn()
  vi.doMock("@/lib/admin", () => ({ requireSuperAdmin }))
  vi.doMock("@/lib/newsletter/store", () => ({
    createScheduledCampaign,
    cancelScheduledCampaign,
    findCampaignConflict,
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

  it("super-admin : planifie, refuse un mardi, annule", async () => {
    requireSuperAdmin.mockResolvedValue({ id: "u1" })
    createScheduledCampaign.mockResolvedValue(undefined)
    cancelScheduledCampaign.mockResolvedValue(true)
    const a = await import("@/app/super-admin/nouveautes/actions")
    expect(await a.createCampaignAction(null, form(valid))).toMatchObject({ ok: true })
    expect(createScheduledCampaign).toHaveBeenCalledTimes(1)
    expect(await a.createCampaignAction(null, form({ ...valid, sendOn: firstWeekday(2) }))).toMatchObject({ ok: false })
    expect(createScheduledCampaign).toHaveBeenCalledTimes(1)
    expect(await a.cancelCampaignAction(null, form({ id: "4" }))).toMatchObject({ ok: true })
    expect(await a.cancelCampaignAction(null, form({ id: "abc" }))).toMatchObject({ ok: false })
  })

  it("date déjà prise ou 2e campagne la même semaine : refusée", async () => {
    requireSuperAdmin.mockResolvedValue({ id: "u1" })
    createScheduledCampaign.mockClear()
    const a = await import("@/app/super-admin/nouveautes/actions")
    for (const conflict of ["date", "semaine"]) {
      findCampaignConflict.mockResolvedValueOnce(conflict)
      expect(await a.createCampaignAction(null, form(valid))).toMatchObject({ ok: false })
    }
    expect(createScheduledCampaign).not.toHaveBeenCalled()
  })

  it("chaque action commence par requireSuperAdmin()", () => {
    const src = readFileSync(join(process.cwd(), "app/super-admin/nouveautes/actions.ts"), "utf8")
    for (const name of ["createCampaignAction", "cancelCampaignAction"]) {
      const body = src.slice(src.indexOf(`export async function ${name}`))
      expect(body.slice(0, 400)).toContain("await requireSuperAdmin()")
    }
  })
})
