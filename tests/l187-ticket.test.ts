// L187 — Ticket du mardi : « L'ACTU DU DETAILING » (+ « NOUVEL OUTIL ») et « SUR LE BLOG ». Rendu pur + passage horaire simulé.
import { beforeEach, describe, expect, it, vi } from "vitest"
import { runNewsletterTick, type Audience, type CampaignRow, type NewsletterStore } from "@/lib/newsletter/campaign"
import { adviceToItem, type AdviceEntry } from "@/lib/newsletter/conseils"
import { renderNewsletter, type NewsletterItem } from "@/lib/newsletter/template"
import { blogToItem, weeklyNewsToItem, type WeeklyNewsRecord } from "@/lib/platform-content/weekly-news"
import type { NewsletterConfig, NewsletterMessage } from "@/lib/newsletter/send"

process.env.BETTER_AUTH_SECRET = "test-secret-for-newsletter-0123456789"

const NEWS = weeklyNewsToItem({
  title: "Un nouveau vernis céramique arrive",
  summary: "Un fabricant annonce un vernis plus résistant. Notre lecture en deux phrases.",
  sourceName: "Detailing Mag",
  sourceUrl: "https://exemple.fr/article?a=1&b=2",
  tool: { name: "Outil Brillance", text: "Mesure l'épaisseur du vernis.", url: "https://exemple.fr/outil" },
})
const NEWS_NO_TOOL = weeklyNewsToItem({ ...{ title: "Actu seule", summary: "Résumé.", sourceName: "Source", sourceUrl: "https://exemple.fr/a" }, tool: null })
const BLOG = blogToItem({ title: "Réussir son premier devis", slug: "reussir-son-premier-devis" })
const ADVICE: NewsletterItem = { block: "advice", title: "Astuce du jour", body: "Un texte." }
const OFFER: NewsletterItem = { block: "partner", title: "Produit", body: "Partenaire", code: "CODE10", href: "https://p.fr/o" }
const ROW: NewsletterItem = { title: "Nouveauté A", body: "Détail A", section: "Réservation", kind: "new", href: "/nouveautes", cta: "Voir" }

const render = (over: Partial<Parameters<typeof renderNewsletter>[0]> = {}) =>
  renderNewsletter({ items: [ROW], kind: "account", source: null, unsubscribeUrl: "https://x.fr/u", baseUrl: "https://www.detailflow.fr", ...over })

describe("L187 — rendu du Ticket", () => {
  it("sans actu ni blog : aucun bloc, rien de vide", () => {
    const { html, text } = render({ advice: ADVICE })
    for (const out of [html, text]) {
      expect(out).not.toContain("L'ACTU DU DETAILING")
      expect(out).not.toContain("SUR LE BLOG")
      expect(out).not.toContain("NOUVEL OUTIL")
    }
  })

  it("actu + outil + blog : ordre 01 astuce, 02 actu, 03 blog, 04 codes, 05 nouveautés (HTML et texte)", () => {
    const { html, text } = render({ advice: ADVICE, weeklyNews: NEWS, blogPost: BLOG, offers: [OFFER] })
    const order = (s: string, marks: string[]) => marks.map((m) => s.indexOf(m))
    for (const [out, marks] of [
      [text, ["01 ASTUCE TERRAIN", "02 L'ACTU DU DETAILING", "NOUVEL OUTIL", "03 SUR LE BLOG", "04 CODE PARTENAIRE", "05 NOUVEAUTÉS"]],
      [html, ["&nbsp; ASTUCE TERRAIN", "&nbsp; L'ACTU DU DETAILING", "NOUVEL OUTIL", "&nbsp; SUR LE BLOG", "&nbsp; CODE PARTENAIRE", "&nbsp; NOUVEAUTÉS<"]],
    ] as const) {
      const idx = order(out, [...marks])
      expect(idx.every((i) => i >= 0)).toBe(true)
      expect([...idx].sort((a, b) => a - b)).toEqual(idx)
    }
    expect(html).toContain("02</span>&nbsp; L'ACTU DU DETAILING")
    expect(html).toContain("03</span>&nbsp; SUR LE BLOG")
    expect(html).toContain("04</span>&nbsp; CODE PARTENAIRE")
    expect(html).toContain("05</span>&nbsp; NOUVEAUTÉS")
  })

  it("numérotation suivie sans astuce ni codes partenaires : l'actu prend 01, le blog 02, les nouveautés 03", () => {
    const { text } = render({ weeklyNews: NEWS_NO_TOOL, blogPost: BLOG })
    expect(text).toContain("01 L'ACTU DU DETAILING")
    expect(text).toContain("02 SUR LE BLOG")
    expect(text).toContain("03 NOUVEAUTÉS")
    expect(text).not.toContain("NOUVEL OUTIL")
  })

  it("blog seul avec astuce : 02 SUR LE BLOG ; lien vers le blog de la plateforme", () => {
    const { text, html } = render({ advice: ADVICE, blogPost: BLOG })
    expect(text).toContain("02 SUR LE BLOG")
    expect(text).toContain("https://www.detailflow.fr/blog/reussir-son-premier-devis")
    expect(html).toContain('href="https://www.detailflow.fr/blog/reussir-son-premier-devis"')
  })

  it("« Lire l'article » est sur sa propre ligne, sous la source (HTML et texte)", () => {
    const { html, text } = render({ weeklyNews: NEWS_NO_TOOL })
    expect(html).toMatch(/Source : <span[^>]*>Source<\/span>(<\/span>)?<\/td><\/tr>\s*<tr><td[^>]*>(<span[^>]*>)?<a href="https:\/\/exemple\.fr\/a"[^>]*>Lire l'article →<\/a>/)
    expect(text).toContain("Source : Source\n→ Lire l'article : https://exemple.fr/a")
  })

  it("comptes ET prospects reçoivent l'actu et le blog", () => {
    for (const kind of ["account", "prospect"] as const) {
      const { text } = render({ kind, source: "liste", weeklyNews: NEWS, blogPost: BLOG })
      expect(text).toContain("L'ACTU DU DETAILING")
      expect(text).toContain("SUR LE BLOG")
    }
  })

  it("ticket 2/2 : ni actu ni blog (ils ne sont que sur le ticket 1/2)", () => {
    const { text } = render({ part: { index: 2, total: 2 }, weeklyNews: NEWS, blogPost: BLOG })
    expect(text).not.toContain("L'ACTU DU DETAILING")
    expect(text).not.toContain("SUR LE BLOG")
  })

  it("échappe tout le texte et refuse les liens qui ne sont pas http(s)", () => {
    const evil = weeklyNewsToItem({
      title: `<script>alert(1)</script>`,
      summary: `"><img src=x onerror=alert(1)>`,
      sourceName: `<b>Source</b>`,
      sourceUrl: "javascript:alert(1)",
      tool: { name: "<i>Outil</i>", text: "texte", url: "data:text/html,boom" },
    })
    const { html } = render({ weeklyNews: evil })
    expect(html).not.toContain("<script>alert(1)")
    expect(html).not.toContain("<img src=x")
    expect(html).not.toContain("<b>Source</b>")
    expect(html).not.toContain("javascript:")
    expect(html).not.toContain("data:text/html")
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
  })

  it("le lien de l'article est échappé dans l'attribut href", () => {
    const { html } = render({ weeklyNews: NEWS })
    expect(html).toContain('href="https://exemple.fr/article?a=1&amp;b=2"')
  })

  it("un lien de blog hors du site n'est jamais repris", () => {
    const { html, text } = render({ blogPost: { block: "blog", title: "Titre", body: "", href: "//evil.example/x" } })
    expect(html).not.toContain("evil.example")
    expect(text).not.toContain("evil.example")
  })
})

/* ------------------------------ passage horaire ------------------------------ */

const TUE_10H = new Date("2026-12-01T09:00:00Z") // semaine ISO 2026-W49
const THU_10H = new Date("2026-12-03T09:00:00Z")
const READY: NewsletterConfig = {
  ready: true,
  from: "DetailFlow <bonjour@nouveautes.detailflow.fr>",
  accountFrom: "DetailFlow <bonjour@nouveautes.detailflow.fr>",
  missing: [],
  problems: [],
}
const PACK: AdviceEntry[] = [
  { id: "A1", categorie: "technique", theme: "t", titre: "Titre A1", texte: "Texte A1", valide: true },
]

function fakeStore(opts: { weekly?: WeeklyNewsRecord | null; post?: { title: string; slug: string } | null; failWeekly?: boolean }) {
  const state = { campaigns: [] as CampaignRow[], sentWeekly: [] as number[], weeksAsked: [] as string[], delivered: 0 }
  const audience: Audience = {
    accounts: [{ email: "owner@garage.fr", name: "Julie", emailVerified: true, superAdmin: false, companyName: "Garage" }],
    betaLeads: [],
    imported: [],
    blocked: new Map(),
  }
  const store: NewsletterStore = {
    async getSettings() {
      return { paused: false, since: null }
    },
    async countFailureStreak() {
      return 0
    },
    async hasSuccessfulDelivery() {
      return state.delivered > 0
    },
    async releaseFailedDeliveries() {},
    async countDeliveriesOnDay() {
      return state.delivered
    },
    async countSendDaysBefore() {
      return 3
    },
    async listOpenCampaigns() {
      return state.campaigns.filter((c) => c.status === "sending")
    },
    async listSentNewsIds() {
      return []
    },
    async listSentAdviceIds() {
      return []
    },
    async hasTicketOn() {
      return false
    },
    async listPartnerOffers() {
      return []
    },
    async canUseFeature() {
      return true
    },
    async weekSendCounts() {
      return new Map()
    },
    async getReadyWeeklyNews(week) {
      state.weeksAsked.push(week)
      if (opts.failWeekly) throw new Error("relation does not exist")
      return opts.weekly ?? null
    },
    async markWeeklyNewsSent(id) {
      state.sentWeekly.push(id)
    },
    async getRecentBlogPost() {
      return opts.post ?? null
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
      return audience
    },
    async listCampaignEmails() {
      return new Set()
    },
    async claimDelivery() {
      return ++state.delivered
    },
    async finishDelivery() {},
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

const WEEKLY: WeeklyNewsRecord = {
  id: 7,
  week: "2026-W49",
  title: "Actu de la semaine",
  summary: "Résumé de l'actu.",
  sourceName: "Detailing Mag",
  sourceUrl: "https://exemple.fr/a",
  tool: null,
  status: "prete",
}

let sent: NewsletterMessage[] = []
const sender = vi.fn(async (m: NewsletterMessage) => {
  sent.push(m)
  return { ok: true, id: `msg-${sent.length}` }
})
beforeEach(() => {
  sent = []
  sender.mockClear()
})
const tick = (now: Date, store: NewsletterStore) => runNewsletterTick({ now, store, sender, config: READY, advice: PACK, news: [] })

describe("L187 — passage du mardi", () => {
  it("fige l'actu de la semaine et le dernier article dans la campagne, marque l'actu « envoyée », envoie les blocs", async () => {
    const { state, store } = fakeStore({ weekly: WEEKLY, post: { title: "Mon article", slug: "mon-article" } })
    expect(await tick(TUE_10H, store)).toMatchObject({ status: "sent", sent: 1 })
    expect(state.weeksAsked).toEqual(["2026-W49"])
    expect(state.campaigns[0].items.map((i) => i.block)).toEqual(["advice", "news", "blog"])
    expect(state.sentWeekly).toEqual([7])
    expect(sent[0].text).toContain("02 L'ACTU DU DETAILING")
    expect(sent[0].text).toContain("03 SUR LE BLOG")
    expect(sent[0].text).toContain("https://")
  })

  it("rien de prêt : le ticket part comme avant, sans bloc", async () => {
    const { state, store } = fakeStore({})
    await tick(TUE_10H, store)
    expect(state.campaigns[0].items.map((i) => i.block)).toEqual(["advice"])
    expect(state.sentWeekly).toEqual([])
    expect(sent[0].text).not.toContain("L'ACTU DU DETAILING")
  })

  it("une lecture en échec (migration en retard) n'empêche pas le ticket", async () => {
    const { state, store } = fakeStore({ failWeekly: true, post: { title: "Article", slug: "article" } })
    expect(await tick(TUE_10H, store)).toMatchObject({ status: "sent", sent: 1 })
    expect(state.campaigns[0].items.map((i) => i.block)).toEqual(["advice", "blog"])
  })

  it("l'actu ne déclenche pas un envoi à elle seule : hors du mardi, rien ne part", async () => {
    const { state, store } = fakeStore({ weekly: WEEKLY })
    expect(await tick(THU_10H, store)).toMatchObject({ status: "skipped" })
    expect(state.campaigns).toEqual([])
    expect(state.sentWeekly).toEqual([])
    expect(state.weeksAsked).toEqual([])
  })

  it("le contenu est figé : les passages suivants ne relisent ni l'actu ni le blog", async () => {
    const { state, store } = fakeStore({ weekly: WEEKLY })
    await tick(TUE_10H, store)
    await tick(new Date(TUE_10H.getTime() + 3600_000), store)
    expect(state.weeksAsked).toHaveLength(1)
    expect(adviceToItem(PACK[0]).block).toBe("advice")
  })
})
