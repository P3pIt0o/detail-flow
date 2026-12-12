import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L78 — Isolation des tenants : le tenant A ne lit ni ne modifie les articles, la prestation liée
 * ou les réglages de B ; l'article de B sous l'hôte de A est introuvable (404). Fausse base qui
 * évalue réellement les filtres eq/and (un where sans companyId fuirait).
 */
type Cond = { col?: string; val?: unknown; all?: Cond[] } | undefined

const h = vi.hoisted(() => ({
  tenantId: 1,
  customSiteKey: null as string | null,
  allowed: true,
  role: "OWNER" as "OWNER" | "ADMIN" | "EMPLOYEE",
  isSuperAdmin: false,
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  wheres: [] as Array<{ table: string; kind: string; cond: unknown }>,
  upserts: [] as Array<Record<string, unknown>>,
  failAll: false,
  nextId: 100,
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "www.detailflow.fr" }) }))
vi.mock("@/lib/admin", () => ({
  ALL_ROLES: ["OWNER", "ADMIN", "EMPLOYEE"],
  requireCompanyMember: async () => ({
    tenant: { id: h.tenantId, slug: h.tenantId === 1 ? "garage-a" : "garage-b", customSiteKey: h.customSiteKey },
    role: h.role,
    isSuperAdmin: h.isSuperAdmin,
  }),
}))
vi.mock("@/lib/licensing/enforce", () => ({
  FEATURE_LOCKED_MESSAGE: "locked",
  canUseFeature: async () => h.allowed,
}))
vi.mock("@/lib/tenant", () => ({
  getCurrentTenant: async () => ({ id: h.tenantId, slug: "garage-a", name: "Garage A", customSiteKey: h.customSiteKey }),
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
  return true // sql`` : ignoré par la fausse base
}

vi.mock("@/lib/db", () => {
  const nameOf = (t: unknown) => (t as Record<symbol, string>)[Symbol.for("drizzle:Name")]
  const query = (kind: "select" | "insert" | "update" | "delete", first?: unknown) => {
    let table = kind === "select" ? "" : nameOf(first)
    let cond: Cond
    let join = false
    let patch: Record<string, unknown> = {}
    let vals: Record<string, unknown> = {}
    const rows = () => (h.tables[table] ??= [])
    const run = () => {
      if (h.failAll) throw new Error('relation "x" does not exist')
      if (kind === "select") {
        if (join) {
          return rows()
            .filter((r) => matches(r, cond) || true)
            .filter((r) => r.status === "published")
            .map((r) => ({ ...r, companySlug: r.companyId === 1 ? "garage-a" : "garage-b", customSiteKey: null }))
        }
        return rows().filter((r) => matches(r, cond)).map((r) => ({ ...r }))
      }
      if (kind === "insert") {
        if (table === "tenantSeoSettings") {
          h.upserts.push(vals)
          return []
        }
        const row = { id: h.nextId++, status: "draft", publishedAt: null, summary: "", body: "", coverImage: null, coverAlt: "", ...vals }
        rows().push(row)
        return [{ id: row.id }]
      }
      const hit = rows().filter((r) => matches(r, cond))
      if (kind === "update") hit.forEach((r) => Object.assign(r, patch))
      else h.tables[table] = rows().filter((r) => !hit.includes(r))
      return hit.map((r) => ({ id: r.id }))
    }
    const q: Record<string, unknown> = {}
    for (const m of ["orderBy", "limit", "returning", "onConflictDoUpdate"]) q[m] = () => q
    q.from = (t: unknown) => ((table = nameOf(t)), q)
    q.innerJoin = () => ((join = true), q)
    q.where = (c: Cond) => ((cond = c), h.wheres.push({ table, kind, cond: c }), q)
    q.set = (p: Record<string, unknown>) => ((patch = p), q)
    q.values = (v: Record<string, unknown>) => ((vals = v), q)
    q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve().then(run).then(res, rej)
    q.catch = (rej: (e: unknown) => unknown) => Promise.resolve().then(run).catch(rej)
    return q
  }
  return {
    db: {
      select: () => query("select"),
      insert: (t: unknown) => query("insert", t),
      update: (t: unknown) => query("update", t),
      delete: (t: unknown) => query("delete", t),
    },
  }
})

import * as blog from "@/app/admin/(dashboard)/blog/actions"
import { saveSeoSettingsAction } from "@/app/admin/(dashboard)/referencement/actions"
import { blogSitemapEntriesForHost, getOwnPost, getPublishedPost, listPublishedPosts, tenantHasPublishedBlog } from "@/lib/blog/server"
import { getSeoSettings } from "@/lib/seo/settings.server"
import { BLOG_EDIT_PUBLISHED_DENIED, BLOG_MANAGE_DENIED, BLOG_SERVICE_INVALID, BLOG_SLUG_LOCKED } from "@/lib/blog/model"

const post = (id: number, companyId: number, extra: Record<string, unknown> = {}) => ({
  id,
  companyId,
  slug: `p-${id}`,
  title: `T${id}`,
  summary: "",
  body: "corps",
  coverImage: null,
  coverAlt: "",
  cities: "",
  serviceId: null,
  status: "draft",
  publishedAt: null,
  updatedAt: new Date("2026-11-20T10:00:00Z"),
  ...extra,
})
const find = (id: number) => h.tables.blogPosts.find((p) => p.id === id)
const flat = (c: Cond): Array<{ col?: string; val?: unknown }> => (c?.all ? c.all.flatMap(flat) : c ? [c] : [])

beforeEach(() => {
  h.tenantId = 1
  h.customSiteKey = null
  h.allowed = true
  h.role = "OWNER"
  h.isSuperAdmin = false
  h.failAll = false
  h.wheres = []
  h.upserts = []
  h.tables = {
    blogPosts: [
      post(10, 1),
      post(11, 1, { status: "published", publishedAt: new Date("2026-11-21T10:00:00Z"), slug: "hiver" }),
      post(20, 2, { status: "published", publishedAt: new Date("2026-11-21T10:00:00Z"), slug: "secret-b" }),
      post(21, 2),
    ],
    services: [
      { id: 501, companyId: 1, name: "Céramique A" },
      { id: 601, companyId: 2, name: "Céramique B" },
    ],
  }
})

describe("L78 — articles : tenant A ne touche jamais aux articles de B", () => {
  it("modifier, publier, dépublier, supprimer l'article de B → introuvable, B intact", async () => {
    const before = JSON.stringify(h.tables.blogPosts.filter((p) => p.companyId === 2))
    expect(await blog.updateBlogPost(21, { title: "pirate", body: "x" })).toEqual({ ok: false, error: "Article introuvable." })
    expect(await blog.publishBlogPost(21)).toEqual({ ok: false, error: "Article introuvable." })
    expect(await blog.unpublishBlogPost(20)).toEqual({ ok: false, error: "Article introuvable." })
    expect(await blog.deleteBlogPost(20)).toEqual({ ok: false, error: "Article introuvable." })
    expect(JSON.stringify(h.tables.blogPosts.filter((p) => p.companyId === 2))).toBe(before)
  })

  it("toute écriture et lecture admin filtre par le companyId de la session", async () => {
    await blog.updateBlogPost(10, { title: "Nouveau titre", body: "x" })
    await blog.publishBlogPost(10)
    await blog.deleteBlogPost(10)
    expect(await getOwnPost(1, 20)).toBeNull()
    const blogWheres = h.wheres.filter((w) => w.table === "blogPosts")
    expect(blogWheres.length).toBeGreaterThan(0)
    for (const w of blogWheres) expect(flat(w.cond as Cond)).toContainEqual({ col: "companyId", val: 1 })
  })

  it("création : companyId imposé par la session (jamais celui envoyé)", async () => {
    const r = await blog.createBlogPost({ title: "Mon article", body: "x", companyId: 2 } as never)
    expect(r.ok).toBe(true)
    if (r.ok) expect(find(r.id)?.companyId).toBe(1)
  })

  it("prestation liée de B refusée ; prestation de A acceptée", async () => {
    expect(await blog.createBlogPost({ title: "A", body: "x", serviceId: 601 })).toEqual({ ok: false, error: BLOG_SERVICE_INVALID })
    expect(await blog.updateBlogPost(10, { title: "A", body: "x", serviceId: "601" })).toEqual({ ok: false, error: BLOG_SERVICE_INVALID })
    expect(find(10)?.serviceId).toBeNull()
    expect((await blog.updateBlogPost(10, { title: "A", body: "x", serviceId: "501" })).ok).toBe(true)
    expect(find(10)?.serviceId).toBe(501)
  })

  it("rôles : EMPLOYEE brouillons seulement ; adresse figée après publication", async () => {
    h.role = "EMPLOYEE"
    expect(await blog.publishBlogPost(10)).toEqual({ ok: false, error: BLOG_MANAGE_DENIED })
    expect(await blog.deleteBlogPost(10)).toEqual({ ok: false, error: BLOG_MANAGE_DENIED })
    expect(await blog.updateBlogPost(11, { title: "x", body: "y" })).toEqual({ ok: false, error: BLOG_EDIT_PUBLISHED_DENIED })
    expect((await blog.updateBlogPost(10, { title: "Brouillon modifié", body: "y" })).ok).toBe(true)
    h.role = "OWNER"
    expect(await blog.updateBlogPost(11, { title: "x", body: "y", slug: "autre-adresse" })).toEqual({ ok: false, error: BLOG_SLUG_LOCKED })
  })

  it("tous les plans ont le blog ; site sur mesure sans blog : actions refusées", async () => {
    expect((await blog.createBlogPost({ title: "A", body: "x" })).ok).toBe(true)
    h.customSiteKey = "cleanyzer"
    expect(await blog.publishBlogPost(10)).toEqual({ ok: false, error: "Le blog n'est pas disponible sur votre site." })
  })

  it("article publié : enregistrer un corps vide est refusé, l'article reste intact", async () => {
    expect(await blog.updateBlogPost(11, { title: "Hiver", body: "   " })).toEqual({
      ok: false,
      error: "Rédigez l'article avant de le publier.",
    })
    expect(find(11)?.body).toBe("corps")
    expect((await blog.updateBlogPost(10, { title: "Brouillon vide", body: "" })).ok).toBe(true)
  })

  it("EMPLOYEE : l'écriture exige status = draft (article publié entre-temps non écrasé)", async () => {
    h.role = "EMPLOYEE"
    await blog.updateBlogPost(10, { title: "Brouillon", body: "y" })
    const upd = h.wheres.filter((w) => w.table === "blogPosts" && w.kind === "update")
    expect(flat(upd.at(-1)!.cond as Cond)).toContainEqual({ col: "status", val: "draft" })
  })

  it("publication refusée si la couverture n'a pas de description", async () => {
    find(10)!.coverImage = "blog/company-1-a.jpg"
    expect((await blog.publishBlogPost(10)).ok).toBe(false)
    expect(find(10)?.status).toBe("draft")
  })
})

describe("L78 — pages publiques : brouillons absents, article de B introuvable sous l'hôte de A", () => {
  it("liste : seulement les articles publiés de A", async () => {
    expect((await listPublishedPosts(1)).map((p) => p.id)).toEqual([11])
  })

  it("article de B (ou brouillon) sous l'hôte de A → null (404)", async () => {
    expect(await getPublishedPost(1, "secret-b")).toBeNull()
    expect(await getPublishedPost(1, "p-10")).toBeNull()
    expect((await getPublishedPost(1, "hiver"))?.id).toBe(11)
  })

  it("lien « Blog » seulement avec un article publié et le droit", async () => {
    expect(await tenantHasPublishedBlog()).toBe(true)
  })

  it("table absente (migration en retard) : aucune erreur, aucun article", async () => {
    h.failAll = true
    expect(await listPublishedPosts(1)).toEqual([])
    expect(await getPublishedPost(1, "hiver")).toBeNull()
    expect(await getSeoSettings(1)).toEqual({ homeTitle: "", homeDescription: "", googleSiteVerification: "", googleBusinessUrl: "" })
    expect(await blogSitemapEntriesForHost("www.detailflow.fr", { subdomainUrls: false })).toEqual([])
  })

  it("sitemap : articles publiés seulement, chacun sur l'adresse de son tenant", async () => {
    const off = (await blogSitemapEntriesForHost("www.detailflow.fr", { subdomainUrls: false })).map((e) => e.url)
    expect(off).toEqual(expect.arrayContaining([expect.stringContaining("/blog/hiver?tenant=garage-a"), expect.stringContaining("/blog/secret-b?tenant=garage-b")]))
    expect(off.some((u) => u.includes("p-10") || u.includes("p-21"))).toBe(false)
    const onA = (await blogSitemapEntriesForHost("garage-a.detailflow.fr", { subdomainUrls: true, rootDomain: "detailflow.fr" })).map((e) => e.url)
    expect(onA).toEqual(["https://garage-a.detailflow.fr/blog/hiver"])
    const onPlatform = await blogSitemapEntriesForHost("www.detailflow.fr", { subdomainUrls: true, rootDomain: "detailflow.fr" })
    expect(onPlatform).toEqual([])
  })
})

describe("L78 — réglages « Référencement » : tenant de la session uniquement", () => {
  it("enregistre pour le tenant de la session (jamais un companyId envoyé)", async () => {
    const r = await saveSeoSettingsAction({ homeTitle: "Detailing à Annecy", companyId: 2 } as never)
    expect(r).toEqual({ ok: true })
    expect(h.upserts).toHaveLength(1)
    expect(h.upserts[0].companyId).toBe(1)
  })

  it("EMPLOYEE refusé ; saisie invalide refusée sans écriture", async () => {
    h.role = "EMPLOYEE"
    expect((await saveSeoSettingsAction({ homeTitle: "x" })).ok).toBe(false)
    h.role = "OWNER"
    expect((await saveSeoSettingsAction({ googleBusinessUrl: "https://evil.com/maps" })).ok).toBe(false)
    expect((await saveSeoSettingsAction({ googleSiteVerification: '"><script>' })).ok).toBe(false)
    expect(h.upserts).toHaveLength(0)
  })

  it("lecture des réglages filtrée par companyId", async () => {
    h.tables.tenantSeoSettings = [
      { companyId: 1, homeTitle: "A", homeDescription: "", googleSiteVerification: "", googleBusinessUrl: "" },
      { companyId: 2, homeTitle: "B", homeDescription: "", googleSiteVerification: "codeB1234567", googleBusinessUrl: "" },
    ]
    expect((await getSeoSettings(1)).homeTitle).toBe("A")
    expect((await getSeoSettings(2)).googleSiteVerification).toBe("codeB1234567")
  })
})
