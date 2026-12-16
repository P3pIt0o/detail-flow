import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L190 — Sitemap index de la plateforme. Fausse base qui évalue réellement les filtres eq/and
 * (une requête d'articles sans companyId mélangerait les pros).
 */
type Cond = { col?: string; val?: unknown; all?: Cond[] } | undefined

const h = vi.hoisted(() => ({
  host: "www.detailflow.fr",
  failAll: false,
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  plan: {} as Record<number, string>,
  website: {} as Record<number, boolean>,
  page: {} as Record<number, { isPublished: boolean; seoIndexable: boolean }>,
  formulas: new Set<number>(),
  giftCards: new Set<number>(),
  customDomain: {} as Record<number, string>,
}))

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: h.host }) }))
vi.mock("@/lib/tenant", () => ({ getCurrentTenant: async () => null }))
vi.mock("@/lib/licensing/server", () => ({
  hasFeature: async (id: number) => h.website[id] ?? true,
  loadLicenseContext: async (id: number) => ({ plan: h.plan[id] ?? "ENTERPRISE", overrides: [] }),
}))
vi.mock("@/lib/public-page/config", () => ({
  resolvePublicPageForCompany: async (c: { id: number }) => h.page[c.id] ?? { isPublished: true, seoIndexable: true },
}))
vi.mock("@/lib/customer-subscriptions/public-offer", () => ({
  loadPublicOffer: async (_db: unknown, id: number) => (h.formulas.has(id) ? { mode: "request", plans: [{}] } : null),
}))
vi.mock("@/lib/gift-cards/queries", () => ({
  getGiftCardSettings: async (id: number) => ({ enabled: h.giftCards.has(id) }),
}))
vi.mock("@/lib/payments/queries", () => ({ getCompanyPaymentConfig: async () => ({ canCollect: true }) }))
vi.mock("@/lib/custom-domains/store", () => ({
  getActiveDomainForCompany: async (id: number) => h.customDomain[id] ?? null,
  findActiveTenantByDomain: async () => null,
}))
vi.mock("drizzle-orm", async (orig) => ({
  ...(await orig<typeof import("drizzle-orm")>()),
  eq: (c: { name: string }, v: unknown) => ({ col: c.name, val: v }),
  and: (...all: unknown[]) => ({ all: all.filter(Boolean) }),
  desc: (c: unknown) => c,
  asc: (c: unknown) => c,
}))

const matches = (row: Record<string, unknown>, c: Cond): boolean => {
  if (!c) return true
  if (c.all) return c.all.every((x) => matches(row, x))
  if (c.col) return row[c.col] === c.val
  return true
}

vi.mock("@/lib/db", () => {
  const nameOf = (t: unknown) => (t as Record<symbol, string>)[Symbol.for("drizzle:Name")]
  const select = () => {
    let table = ""
    let cond: Cond
    const run = () => {
      if (h.failAll) throw new Error("base indisponible")
      return (h.tables[table] ?? []).filter((r) => matches(r, cond)).map((r) => ({ ...r }))
    }
    const q: Record<string, unknown> = {}
    for (const m of ["orderBy", "limit"]) q[m] = () => q
    q.from = (t: unknown) => ((table = nameOf(t)), q)
    q.where = (c: Cond) => ((cond = c), q)
    q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve().then(run).then(res, rej)
    return q
  }
  return { db: { select } }
})

import { GET } from "@/app/sitemaps/[file]/route"
import robots from "@/app/robots"
import platformSitemap from "@/app/marketing/sitemap"
import nextConfig from "@/next.config.mjs"

const company = (id: number, slug: string, extra: Record<string, unknown> = {}) => ({
  id,
  slug,
  status: "ACTIVE",
  noindex: false,
  customSiteKey: null,
  brandPrimary: null,
  brandSecondary: null,
  ...extra,
})
const post = (companyId: number, slug: string, status = "published") => ({
  companyId,
  slug,
  status,
  updatedAt: new Date("2026-11-20T10:00:00Z"),
})

const call = async (file: string, host = h.host) => {
  h.host = host
  const res = await GET(new Request(`https://x.test/sitemaps/${file}`, { headers: { host } }), { params: Promise.resolve({ file }) })
  const body = await res.text()
  return { res, body, locs: [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, "&")) }
}
const ROOT = "https://www.detailflow.fr"

beforeEach(() => {
  h.host = "www.detailflow.fr"
  h.failAll = false
  h.plan = {}
  h.website = {}
  h.page = {}
  h.formulas = new Set()
  h.giftCards = new Set()
  h.customDomain = {}
  delete process.env.TENANT_SUBDOMAIN_URLS
  delete process.env.CUSTOM_DOMAINS_ENABLED
  h.tables = {
    companies: [company(1, "garage-a"), company(2, "garage-b")],
    blogPosts: [post(1, "hiver-a"), post(2, "secret-b"), post(1, "brouillon-a", "draft")],
  }
})

describe("L190 index", () => {
  it("contient la vitrine et les pros de test, sur www.detailflow.fr uniquement", async () => {
    const { res, body, locs } = await call("index.xml")
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("application/xml")
    expect(body).toContain("<sitemapindex")
    expect(locs).toEqual([
      `${ROOT}/marketing/sitemap.xml`,
      `${ROOT}/sitemaps/pro-garage-a.xml`,
      `${ROOT}/sitemaps/pro-garage-b.xml`,
    ])
  })

  it("la vitrine liste l'accueil et la formation, sans fausse date", () => {
    const entries = platformSitemap()
    const urls = entries.map((e) => e.url)
    expect(urls).toContain(ROOT)
    expect(urls).toContain(`${ROOT}/formation`)
    for (const e of entries) expect(e.lastModified, e.url).toBeUndefined()
  })

  it.each([
    ["noindex", { noindex: true }],
    ["suspendu", { status: "SUSPENDED" }],
    ["archivé", { status: "ARCHIVED" }],
  ])("pro %s : absent de l'index et sitemap en 404", async (_n, extra) => {
    h.tables.companies[1] = company(2, "garage-b", extra)
    expect((await call("index.xml")).locs.join()).not.toContain("garage-b")
    expect((await call("pro-garage-b.xml")).res.status).toBe(404)
  })

  it("brouillon ou indexation refusée : absent (sans feature website, et en libre-service gratuit)", async () => {
    h.website[2] = false
    h.page[2] = { isPublished: false, seoIndexable: true }
    expect((await call("index.xml")).locs.join()).not.toContain("garage-b")
    h.website[2] = true
    h.plan[2] = "FREE"
    expect((await call("index.xml")).locs.join()).not.toContain("garage-b")
    h.page[2] = { isPublished: true, seoIndexable: false }
    expect((await call("pro-garage-b.xml")).res.status).toBe(404)
    h.page[2] = { isPublished: true, seoIndexable: true }
    expect((await call("pro-garage-b.xml")).res.status).toBe(200)
  })

  it("pro avec sous-domaine ou domaine personnalisé : hors index", async () => {
    process.env.CUSTOM_DOMAINS_ENABLED = "true"
    h.customDomain[2] = "reservation.garage-b.fr"
    expect((await call("index.xml")).locs.join()).not.toContain("garage-b")
    expect((await call("pro-garage-b.xml")).res.status).toBe(404)
    process.env.TENANT_SUBDOMAIN_URLS = "1"
    expect((await call("index.xml")).locs).toEqual([`${ROOT}/marketing/sitemap.xml`])
    expect((await call("pro-garage-a.xml")).res.status).toBe(404)
  })

  it("erreur base : la partie statique est servie", async () => {
    h.failAll = true
    const { res, locs } = await call("index.xml")
    expect(res.status).toBe(200)
    expect(locs).toEqual([`${ROOT}/marketing/sitemap.xml`])
  })
})

describe("L190 sitemap d'un pro", () => {
  it("pages standard et articles publiés ; rien de l'autre pro", async () => {
    const a = (await call("pro-garage-a.xml")).locs
    expect(a).toEqual([
      `${ROOT}/?tenant=garage-a`,
      `${ROOT}/prestations?tenant=garage-a`,
      `${ROOT}/contact?tenant=garage-a`,
      `${ROOT}/avis?tenant=garage-a`,
      `${ROOT}/blog?tenant=garage-a`,
      `${ROOT}/blog/hiver-a?tenant=garage-a`,
    ])
    const b = (await call("pro-garage-b.xml")).locs
    expect(b.join()).not.toMatch(/garage-a|hiver-a|brouillon/)
    expect(b).toContain(`${ROOT}/blog/secret-b?tenant=garage-b`)
  })

  it("formules et cartes cadeaux seulement si actives ; lastmod sur les articles seuls", async () => {
    h.formulas.add(1)
    h.giftCards.add(1)
    const { locs, body } = await call("pro-garage-a.xml")
    expect(locs).toContain(`${ROOT}/formules?tenant=garage-a`)
    expect(locs).toContain(`${ROOT}/cartes-cadeaux?tenant=garage-a`)
    expect(body.match(/<lastmod>/g)).toHaveLength(1)
    expect((await call("pro-garage-b.xml")).locs.join()).not.toMatch(/formules|cartes-cadeaux/)
  })

  it("site sur mesure : son catalogue", async () => {
    h.tables.companies.push(company(3, "rozancleaningservice", { customSiteKey: "rozan" }))
    const { locs } = await call("pro-rozancleaningservice.xml")
    expect(locs.some((u) => u.includes("/prestations/"))).toBe(true)
    for (const u of locs) expect(u.startsWith(ROOT) && u.includes("tenant=rozancleaningservice"), u).toBe(true)
  })

  it("site sur mesure : aussi ses pages communes, sans doublon", async () => {
    h.tables.companies.push(company(3, "rozancleaningservice", { customSiteKey: "rozan" }))
    h.formulas.add(3)
    const { locs } = await call("pro-rozancleaningservice.xml")
    for (const p of ["/prestations", "/contact", "/avis", "/formules"])
      expect(locs).toContain(`${ROOT}${p}?tenant=rozancleaningservice`)
    expect(new Set(locs).size).toBe(locs.length)
  })

  it("site sur mesure sans le droit website ni page publiée : absent", async () => {
    h.tables.companies.push(company(3, "rozancleaningservice", { customSiteKey: "rozan" }))
    h.website[3] = false
    h.page[3] = { isPublished: false, seoIndexable: true }
    expect((await call("index.xml")).locs.join()).not.toContain("rozan")
    expect((await call("pro-rozancleaningservice.xml")).res.status).toBe(404)
  })

  it.each(["pro-inconnu.xml", "pro-.xml", "pro-GARAGE-A.xml", "autre.xml", "pro-detailflow.xml"])("%s → 404", async (f) => {
    expect((await call(f)).res.status).toBe(404)
  })

  it.each(["garage-a.detailflow.fr", "www.spiritacs.com", "reservation.garage-b.fr"])(
    "%s (domaine d'un pro) → 404",
    async (host) => {
      expect((await call("index.xml", host)).res.status).toBe(404)
      expect((await call("pro-garage-a.xml", host)).res.status).toBe(404)
    },
  )
})

describe("L190 robots.txt et /sitemap.xml", () => {
  it("la plateforme ne déclare que /sitemap.xml", async () => {
    for (const host of ["detailflow.fr", "www.detailflow.fr"]) {
      h.host = host
      expect((await robots()).sitemap).toBe(`${ROOT}/sitemap.xml`)
    }
  })

  it("/sitemap.xml réécrit vers l'index sur detailflow.fr et www seulement", async () => {
    const rewrites = await (nextConfig as { rewrites: () => Promise<{ beforeFiles: any[] }> }).rewrites()
    const [rule] = rewrites.beforeFiles
    expect(rule).toMatchObject({ source: "/sitemap.xml", destination: "/sitemaps/index.xml" })
    const re = new RegExp(`^${rule.has[0].value}$`)
    for (const ok of ["detailflow.fr", "www.detailflow.fr"]) expect(re.test(ok), ok).toBe(true)
    for (const ko of ["garage-a.detailflow.fr", "www.spiritacs.com", "detailflowXfr", "detailflow.fr.evil.com"])
      expect(re.test(ko), ko).toBe(false)
  })
})
