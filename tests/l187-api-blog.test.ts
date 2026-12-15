// L187 — API de l'outil de contenu, blog de la plateforme et actions super-admin sur une vraie base PostgreSQL en mémoire (PGlite).
// Entreprise 1 = plateforme ; entreprise 2 = un detailer. Aucune base réelle.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

const h = vi.hoisted(() => ({ db: null as unknown, superAdmin: true }))
vi.mock("@/lib/db", () => ({
  get db() {
    return h.db
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "www.detailflow.fr" }) }))
vi.mock("@/lib/tenant", () => ({ getCurrentTenant: async () => null }))
vi.mock("@/lib/admin", () => ({
  requireSuperAdmin: async () => {
    if (!h.superAdmin) throw new Error("NEXT_REDIRECT")
    return { id: "sa" }
  },
}))

import { GET as getContent, POST as postContent } from "@/app/api/platform/content/route"
import { GET as cron } from "@/app/api/cron/blog-scheduled/route"
import {
  getPlatformLivePost,
  getRecentPlatformPost,
  isPlatformLiveImage,
  listPlatformLivePosts,
  publishDuePlatformPosts,
  unpublishPlatformPost,
} from "@/lib/blog/platform"
import { getReadyWeeklyNews, markWeeklyNewsSent, retireWeeklyNews, saveWeeklyNews } from "@/lib/newsletter/store"
import { retireWeeklyNewsAction, saveWeeklyNewsAction, unpublishBlogPostAction } from "@/app/super-admin/nouveautes/actions"
import { currentWeekKey, nextWeekKey } from "@/lib/platform-content/weekly-news"

const pg = new PGlite()
const SECRET = "s".repeat(40)
const NOW = new Date()
const iso = (offsetMs: number) => new Date(NOW.getTime() + offsetMs).toISOString()
const HOUR = 3_600_000

beforeAll(async () => {
  await pg.exec(`
    CREATE TABLE "companies" ("id" serial PRIMARY KEY, "slug" text NOT NULL, "name" text NOT NULL, "status" text NOT NULL DEFAULT 'ACTIVE', "customSiteKey" text);
    CREATE TABLE "services" ("id" serial PRIMARY KEY);
    INSERT INTO "companies" ("slug","name") VALUES ('detailflow','DetailFlow'), ('garage-b','Garage B');
  `)
  for (const f of ["l78-seo-blog-migration", "l187-actu-blog-plateforme-migration"]) {
    await pg.exec(readFileSync(join(process.cwd(), "scripts", `${f}.sql`), "utf8"))
  }
  h.db = drizzle(pg)
}, 60_000)

beforeEach(async () => {
  h.superAdmin = true
  vi.stubEnv("PLATFORM_CONTENT_API_SECRET", SECRET)
  vi.stubEnv("PLATFORM_BLOG_COMPANY_ID", "1")
  vi.stubEnv("CRON_SECRET", "cron-secret-value")
  await pg.exec(`DELETE FROM "blogPosts"; DELETE FROM "platform_weekly_news";`)
})
afterEach(() => vi.unstubAllEnvs())

const call = (method: "POST" | "GET", body?: unknown, headers: Record<string, string> = { authorization: `Bearer ${SECRET}` }, qs = "") => {
  const req = new Request(`https://www.detailflow.fr/api/platform/content${qs}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  })
  return method === "POST" ? postContent(req) : getContent(req)
}

const post = (over: Record<string, unknown> = {}) => ({
  type: "blog_post",
  title: "Réussir son premier devis",
  summary: "Un résumé court.",
  body: "# Titre\n\nUn paragraphe.",
  category: "Conseils",
  scheduledFor: iso(48 * HOUR),
  ...over,
})
const news = (over: Record<string, unknown> = {}) => ({
  type: "weekly_news",
  week: currentWeekKey(NOW),
  title: "Une actu",
  summary: "Un résumé.",
  sourceName: "Detailing Mag",
  sourceUrl: "https://exemple.fr/a",
  ...over,
})
const rows = async (sql: string) => (await pg.query<Record<string, unknown>>(sql)).rows

describe("L187 — accès par secret (fermé par défaut)", () => {
  it("secret absent : route inexistante (404), même avec un en-tête", async () => {
    vi.stubEnv("PLATFORM_CONTENT_API_SECRET", "")
    expect((await call("POST", news())).status).toBe(404)
    expect((await call("GET", undefined, { authorization: `Bearer ${SECRET}` }, "?type=blog_post")).status).toBe(404)
  })
  it("secret trop court : 404", async () => {
    vi.stubEnv("PLATFORM_CONTENT_API_SECRET", "court")
    expect((await call("POST", news(), { authorization: "Bearer court" })).status).toBe(404)
  })
  it("mauvais secret ou en-tête absent : 401, rien n'est écrit", async () => {
    expect((await call("POST", news(), { authorization: `Bearer ${"x".repeat(40)}` })).status).toBe(401)
    expect((await call("POST", news(), {})).status).toBe(401)
    expect((await call("GET", undefined, { authorization: `Bearer ${SECRET}x` }, "?type=blog_post")).status).toBe(401)
    expect(await rows(`SELECT 1 FROM "platform_weekly_news"`)).toHaveLength(0)
  })
  it("corps invalide : 400 ; type inconnu : 400", async () => {
    expect((await call("POST", "pas du json")).status).toBe(400)
    expect((await call("POST", "[1,2]")).status).toBe(400)
    expect((await call("POST", { type: "autre" })).status).toBe(400)
    expect((await call("GET", undefined, undefined, "?type=autre")).status).toBe(400)
  })
})

describe("L187 — actu de la semaine par l'API", () => {
  it("crée puis remplace (idempotent) : une seule actu « prete » par semaine", async () => {
    const first = await call("POST", news())
    expect(first.status).toBe(200)
    expect(await first.json()).toMatchObject({ ok: true, replaced: false })
    const second = await call("POST", news({ title: "Titre corrigé" }))
    expect(await second.json()).toMatchObject({ ok: true, replaced: true })
    const all = await rows(`SELECT "title","status" FROM "platform_weekly_news"`)
    expect(all).toEqual([{ title: "Titre corrigé", status: "prete" }])
  })
  it("refuse une semaine passée, un lien non http(s), un corps trop gros", async () => {
    expect((await call("POST", news({ week: "2020-W01" }))).status).toBe(400)
    expect((await call("POST", news({ sourceUrl: "javascript:alert(1)" }))).status).toBe(400)
    expect((await call("POST", JSON.stringify({ ...news(), summary: "x".repeat(130_000) }))).status).toBe(413)
    expect(await rows(`SELECT 1 FROM "platform_weekly_news"`)).toHaveLength(0)
  })
  it("semaine déjà envoyée ou retirée : 409, rien ne change", async () => {
    await call("POST", news())
    const ready = await getReadyWeeklyNews(currentWeekKey(NOW))
    await markWeeklyNewsSent(ready!.id)
    expect((await call("POST", news({ title: "Autre" }))).status).toBe(409)
    expect((await rows(`SELECT "title" FROM "platform_weekly_news"`))[0].title).toBe("Une actu")

    await call("POST", news({ week: nextWeekKey(NOW) }))
    const next = await getReadyWeeklyNews(nextWeekKey(NOW))
    expect(await retireWeeklyNews(next!.id)).toBe(true)
    expect((await call("POST", news({ week: nextWeekKey(NOW), title: "Relance de l'outil" }))).status).toBe(409)
    expect(await getReadyWeeklyNews(nextWeekKey(NOW))).toBeNull()
  })
  it("l'outil facultatif est enregistré", async () => {
    await call("POST", news({ tool: { name: "Outil", text: "Une phrase.", url: "https://exemple.fr/o" } }))
    expect((await getReadyWeeklyNews(currentWeekKey(NOW)))?.tool).toEqual({ name: "Outil", text: "Une phrase.", url: "https://exemple.fr/o" })
  })
})

describe("L187 — article de blog par l'API", () => {
  it("écrit UNIQUEMENT sous l'entreprise de la plateforme, statut « scheduled », slug depuis le titre", async () => {
    const res = await call("POST", post())
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, slug: "reussir-son-premier-devis", status: "scheduled", replaced: false })
    expect(await rows(`SELECT "companyId","slug","status","publishedAt" FROM "blogPosts"`)).toEqual([
      { companyId: 1, slug: "reussir-son-premier-devis", status: "scheduled", publishedAt: null },
    ])
  })
  it("un « companyId » envoyé dans le corps est ignoré", async () => {
    await call("POST", post({ companyId: 2, company: "garage-b" }))
    expect(await rows(`SELECT "companyId" FROM "blogPosts"`)).toEqual([{ companyId: 1 }])
  })
  it("variable de la plateforme absente : 503, rien d'écrit", async () => {
    vi.stubEnv("PLATFORM_BLOG_COMPANY_ID", "")
    expect((await call("POST", post())).status).toBe(503)
    expect(await rows(`SELECT 1 FROM "blogPosts"`)).toHaveLength(0)
  })
  it("même slug : met à jour (pas de doublon) tant que l'article n'est pas en ligne", async () => {
    await call("POST", post())
    const again = await call("POST", post({ summary: "Résumé corrigé.", scheduledFor: iso(72 * HOUR) }))
    expect(await again.json()).toMatchObject({ replaced: true })
    const all = await rows(`SELECT "summary" FROM "blogPosts"`)
    expect(all).toEqual([{ summary: "Résumé corrigé." }])
  })
  it("article déjà en ligne (publié, ou programmé dont l'heure est passée) : 409, jamais modifié", async () => {
    await call("POST", post({ scheduledFor: iso(-HOUR) }))
    const res = await call("POST", post({ summary: "Tentative de modification." }))
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ slug: "reussir-son-premier-devis" })
    expect((await rows(`SELECT "summary" FROM "blogPosts"`))[0].summary).toBe("Un résumé court.")
    await publishDuePlatformPosts(NOW)
    expect((await call("POST", post({ summary: "Encore." }))).status).toBe(409)
    // Dépublié mais déjà publié un jour : adresse figée, jamais réécrite.
    const [{ id }] = (await rows(`SELECT "id" FROM "blogPosts"`)) as { id: number }[]
    await unpublishPlatformPost(id)
    expect((await call("POST", post({ summary: "Après dépublication." }))).status).toBe(409)
  })
  it.each([
    ["date sans fuseau", { scheduledFor: "2026-12-22T07:00:00" }],
    ["date absente", { scheduledFor: undefined }],
    ["catégorie vide", { category: "" }],
    ["résumé vide", { summary: "" }],
    ["texte vide", { body: "  " }],
    ["titre vide", { title: "" }],
    ["slug avec majuscules", { slug: "Mon Slug" }],
    ["couverture externe", { coverUrl: "https://evil.example/x.jpg", coverAlt: "Une voiture" }],
    ["couverture d'un detailer", { coverUrl: "blog/company-2-photo.jpg", coverAlt: "Une voiture" }],
    ["couverture sans description", { coverUrl: "blog/company-1-photo.jpg" }],
  ])("refuse : %s (400)", async (_label, patch) => {
    expect((await call("POST", post(patch))).status).toBe(400)
    expect(await rows(`SELECT 1 FROM "blogPosts"`)).toHaveLength(0)
  })
  it("couverture du blog de la plateforme acceptée", async () => {
    const res = await call("POST", post({ coverUrl: "blog/company-1-photo.jpg", coverAlt: "Une voiture brillante" }))
    expect(res.status).toBe(200)
    expect((await rows(`SELECT "coverImage" FROM "blogPosts"`))[0].coverImage).toBe("blog/company-1-photo.jpg")
  })
  it("GET : liste titres, slugs et dates des articles de la plateforme seulement", async () => {
    await pg.exec(`INSERT INTO "blogPosts" ("companyId","slug","title","status") VALUES (2,'article-b','Article du detailer','published')`)
    await call("POST", post())
    const body = await (await call("GET", undefined, undefined, "?type=blog_post")).json()
    expect(body.posts).toHaveLength(1)
    expect(body.posts[0]).toMatchObject({ slug: "reussir-son-premier-devis", status: "scheduled" })
    expect(JSON.stringify(body)).not.toContain("detailer")
  })
})

describe("L187 — publication à l'heure et isolation", () => {
  const insert = (company: number, slug: string, status: string, scheduled: string | null, published: string | null = null) =>
    pg.exec(
      `INSERT INTO "blogPosts" ("companyId","slug","title","body","status","scheduledFor","publishedAt") VALUES (${company},'${slug}','Titre ${slug}','Texte','${status}',${scheduled ? `'${scheduled}'` : "NULL"},${published ? `'${published}'` : "NULL"})`,
    )

  it("avant l'heure : invisible ; à l'heure : visible avant même le cron ; le cron bascule et pose publishedAt", async () => {
    const at = new Date(NOW.getTime() - 5 * 60_000)
    await insert(1, "futur", "scheduled", new Date(NOW.getTime() + 2 * HOUR).toISOString())
    await insert(1, "arrive", "scheduled", at.toISOString())
    expect((await listPlatformLivePosts(NOW)).map((p) => p.slug)).toEqual(["arrive"])
    expect(await getPlatformLivePost("futur", NOW)).toBeNull()
    expect(await getPlatformLivePost("arrive", NOW)).not.toBeNull()

    const denied = await cron(new Request("https://x/api/cron/blog-scheduled"))
    expect(denied.status).toBe(401)
    const ok = await cron(new Request("https://x/api/cron/blog-scheduled", { headers: { authorization: "Bearer cron-secret-value" } }))
    expect(await ok.json()).toEqual({ ok: true, published: 1 })
    const state = await rows(`SELECT "slug","status","publishedAt","publishedAt" = "scheduledFor" AS "sameTime" FROM "blogPosts" ORDER BY "slug"`)
    expect(state[0]).toMatchObject({ slug: "arrive", status: "published", sameTime: true })
    expect(state[1]).toMatchObject({ slug: "futur", status: "scheduled", publishedAt: null })
    // Relancé : rien de plus à publier.
    expect(await publishDuePlatformPosts(NOW)).toBe(0)
  })

  it("le cron ne touche jamais les articles programmés d'une autre entreprise", async () => {
    await insert(2, "autre", "scheduled", new Date(NOW.getTime() - HOUR).toISOString())
    expect(await publishDuePlatformPosts(NOW)).toBe(0)
    expect((await rows(`SELECT "status" FROM "blogPosts"`))[0].status).toBe("scheduled")
  })

  it("cron sans variable de la plateforme : rien n'est fait", async () => {
    vi.stubEnv("PLATFORM_BLOG_COMPANY_ID", "")
    const res = await cron(new Request("https://x/api/cron/blog-scheduled", { headers: { authorization: "Bearer cron-secret-value" } }))
    expect(await res.json()).toEqual({ ok: true, skipped: "not_configured" })
  })

  it("un article de la plateforme n'apparaît jamais sur le blog d'un detailer, et inversement", async () => {
    await insert(1, "plateforme", "published", null, NOW.toISOString())
    await insert(2, "detailer", "published", null, NOW.toISOString())
    expect((await listPlatformLivePosts(NOW)).map((p) => p.slug)).toEqual(["plateforme"])
    expect(await getPlatformLivePost("detailer", NOW)).toBeNull()
    // Lecture du blog d'un detailer (tenant 2) : seulement ses articles.
    const { listPublishedPosts, getPublishedPost } = await import("@/lib/blog/server")
    expect((await listPublishedPosts(2)).map((p) => p.slug)).toEqual(["detailer"])
    expect(await getPublishedPost(2, "plateforme")).toBeNull()
    expect(await getPublishedPost(1, "detailer")).toBeNull()
  })

  it("variable de la plateforme absente : le blog de la plateforme est vide (aucune fuite d'un autre tenant)", async () => {
    await insert(2, "detailer", "published", null, NOW.toISOString())
    vi.stubEnv("PLATFORM_BLOG_COMPANY_ID", "")
    expect(await listPlatformLivePosts(NOW)).toEqual([])
    expect(await getPlatformLivePost("detailer", NOW)).toBeNull()
  })

  it("dernier article de la semaine : publié dans les 7 derniers jours seulement", async () => {
    expect(await getRecentPlatformPost(NOW)).toBeNull()
    await insert(1, "vieux", "published", null, new Date(NOW.getTime() - 9 * 24 * HOUR).toISOString())
    expect(await getRecentPlatformPost(NOW)).toBeNull()
    await insert(1, "recent", "published", null, new Date(NOW.getTime() - 2 * 24 * HOUR).toISOString())
    expect(await getRecentPlatformPost(NOW)).toMatchObject({ slug: "recent" })
  })

  it("image : servie seulement si un article EN LIGNE de la plateforme la référence", async () => {
    await pg.exec(`INSERT INTO "blogPosts" ("companyId","slug","title","body","status","scheduledFor","coverImage") VALUES
      (1,'a','A','Texte','scheduled','${new Date(NOW.getTime() - HOUR).toISOString()}','blog/company-1-a.jpg'),
      (1,'b','B','Texte','scheduled','${new Date(NOW.getTime() + HOUR).toISOString()}','blog/company-1-b.jpg')`)
    expect(await isPlatformLiveImage("blog/company-1-a.jpg", NOW)).toBe(true)
    expect(await isPlatformLiveImage("blog/company-1-b.jpg", NOW)).toBe(false)
    expect(await isPlatformLiveImage("blog/company-2-a.jpg", NOW)).toBe(false)
  })
})

describe("L187 — actions super-admin", () => {
  const form = (data: Record<string, string>) => {
    const f = new FormData()
    for (const [k, v] of Object.entries(data)) f.set(k, v)
    return f
  }
  const WEEK = { week: currentWeekKey(NOW), title: "Titre", summary: "Résumé.", sourceName: "Source", sourceUrl: "https://exemple.fr/a" }

  it("sans droit super-admin : aucune écriture (les trois actions refusent)", async () => {
    h.superAdmin = false
    await saveWeeklyNews({ week: currentWeekKey(NOW), title: "T", summary: "S", sourceName: "N", sourceUrl: "https://a.fr", tool: null }, "admin")
    await pg.exec(`INSERT INTO "blogPosts" ("companyId","slug","title","status") VALUES (1,'p','P','published')`)
    await expect(saveWeeklyNewsAction(null, form({ ...WEEK, title: "Piraté" }))).rejects.toThrow()
    await expect(retireWeeklyNewsAction(null, form({ id: "1" }))).rejects.toThrow()
    await expect(unpublishBlogPostAction(null, form({ id: "1" }))).rejects.toThrow()
    expect((await rows(`SELECT "title","status" FROM "platform_weekly_news"`))[0]).toEqual({ title: "T", status: "prete" })
    expect((await rows(`SELECT "status" FROM "blogPosts"`))[0].status).toBe("published")
  })

  it("« Changer » : même écriture que l'API, semaine en cours ou suivante seulement", async () => {
    expect(await saveWeeklyNewsAction(null, form(WEEK))).toMatchObject({ ok: true })
    expect(await saveWeeklyNewsAction(null, form({ ...WEEK, title: "Changé", toolName: "Outil", toolText: "Phrase.", toolUrl: "https://o.fr" }))).toMatchObject({ ok: true })
    const all = await rows(`SELECT "title","toolName" FROM "platform_weekly_news"`)
    expect(all).toEqual([{ title: "Changé", toolName: "Outil" }])
    expect(await saveWeeklyNewsAction(null, form({ ...WEEK, week: "2020-W01" }))).toMatchObject({ ok: false })
    expect(await saveWeeklyNewsAction(null, form({ ...WEEK, sourceUrl: "javascript:alert(1)" }))).toMatchObject({ ok: false })
  })

  it("« Retirer cette semaine » : l'actu repasse « retiree », une autre peut ensuite être posée par le super-admin", async () => {
    await saveWeeklyNewsAction(null, form(WEEK))
    const ready = await getReadyWeeklyNews(currentWeekKey(NOW))
    expect(await retireWeeklyNewsAction(null, form({ id: String(ready!.id) }))).toMatchObject({ ok: true })
    expect(await getReadyWeeklyNews(currentWeekKey(NOW))).toBeNull()
    expect(await retireWeeklyNewsAction(null, form({ id: String(ready!.id) }))).toMatchObject({ ok: false })
    expect(await saveWeeklyNewsAction(null, form({ ...WEEK, title: "Nouvelle" }))).toMatchObject({ ok: true })
    expect((await getReadyWeeklyNews(currentWeekKey(NOW)))?.title).toBe("Nouvelle")
  })

  it("« Dépublier » : article de la plateforme seulement ; l'article d'un detailer (tenant B) n'est jamais touché", async () => {
    await pg.exec(`INSERT INTO "blogPosts" ("companyId","slug","title","status","publishedAt") VALUES
      (1,'p','Plateforme','published',now()), (2,'b','Detailer B','published',now())`)
    const [p, b] = (await rows(`SELECT "id" FROM "blogPosts" ORDER BY "companyId"`)) as { id: number }[]
    expect(await unpublishBlogPostAction(null, form({ id: String(b.id) }))).toMatchObject({ ok: false })
    expect((await rows(`SELECT "status" FROM "blogPosts" WHERE "companyId" = 2`))[0].status).toBe("published")
    expect(await unpublishBlogPostAction(null, form({ id: String(p.id) }))).toMatchObject({ ok: true })
    expect((await rows(`SELECT "status" FROM "blogPosts" WHERE "companyId" = 1`))[0].status).toBe("draft")
  })
})

describe("L187 — actu : concurrence et semaine", () => {
  it("deux écritures simultanées de la même semaine : une seule ligne « prete »", async () => {
    const input = { week: currentWeekKey(NOW), title: "T", summary: "S", sourceName: "N", sourceUrl: "https://a.fr", tool: null }
    await Promise.all([saveWeeklyNews(input, "api"), saveWeeklyNews({ ...input, title: "T2" }, "api")])
    expect(await rows(`SELECT 1 FROM "platform_weekly_news" WHERE "status" = 'prete'`)).toHaveLength(1)
  })
})
