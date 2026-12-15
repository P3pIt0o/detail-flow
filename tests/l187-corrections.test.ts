// L187 — corrections de revue (PGlite, aucune base réelle). Entreprise 1 = plateforme ; entreprise 2 = un detailer.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock("@/lib/db", () => ({
  get db() {
    return h.db
  },
}))
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "www.detailflow.fr" }) }))
vi.mock("@/lib/tenant", () => ({ getCurrentTenant: async () => null }))
vi.mock("@/app/super-admin/nouveautes/actions", () => ({
  retireWeeklyNewsAction: vi.fn(),
  saveWeeklyNewsAction: vi.fn(),
  unpublishBlogPostAction: vi.fn(),
}))

import { listPlatformLivePosts, publishDuePlatformPosts, savePlatformPost, unpublishPlatformPost } from "@/lib/blog/platform"
import { getOwnPost, getPublishedPost, listOwnPosts, listPublishedPosts } from "@/lib/blog/server"
import { saveWeeklyNews } from "@/lib/newsletter/store"
import { renderNewsletter } from "@/lib/newsletter/template"
import { blogToItem, weeklyNewsToItem } from "@/lib/platform-content/weekly-news"
import { PlatformContentCards, type PlatformContentData } from "@/components/super-admin/platform-content-cards"

const script = (name: string) => readFileSync(join(process.cwd(), "scripts", `${name}.sql`), "utf8")
const BASE = `
  CREATE TABLE "companies" ("id" serial PRIMARY KEY, "slug" text NOT NULL, "name" text NOT NULL, "status" text NOT NULL DEFAULT 'ACTIVE', "customSiteKey" text);
  CREATE TABLE "services" ("id" serial PRIMARY KEY);
  INSERT INTO "companies" ("slug","name") VALUES ('detailflow','DetailFlow'), ('garage-b','Garage B');
`
const pg = new PGlite()
const NOW = new Date("2026-12-16T09:00:00Z") // mercredi de la semaine 2026-W51

beforeAll(async () => {
  await pg.exec(BASE)
  await pg.exec(script("l78-seo-blog-migration"))
  await pg.exec(script("l187-actu-blog-plateforme-migration"))
  await pg.exec(`CREATE TABLE "newsletter_campaigns" ("id" serial PRIMARY KEY, "sendDate" date NOT NULL UNIQUE, "kind" text NOT NULL DEFAULT 'nouveautes')`)
  h.db = drizzle(pg)
}, 60_000)

beforeEach(async () => {
  vi.stubEnv("PLATFORM_BLOG_COMPANY_ID", "1")
  await pg.exec(`DELETE FROM "blogPosts"; DELETE FROM "platform_weekly_news"; DELETE FROM "newsletter_campaigns";`)
})

const article = {
  slug: "a",
  title: "Titre",
  summary: "Résumé.",
  body: "Texte.",
  category: "Conseil",
  coverImage: null,
  coverAlt: "",
  scheduledFor: new Date("2026-12-22T06:00:00Z"),
}
const news = (week: string) => ({ week, title: "T", summary: "S", sourceName: "N", sourceUrl: "https://a.fr", tool: null })
const rows = async (sql: string) => (await pg.query<Record<string, unknown>>(sql)).rows

describe("L187 — correction : migration avant la fusion", () => {
  it("l'en-tête demande la production AVANT la fusion", () => {
    const sql = script("l187-actu-blog-plateforme-migration")
    expect(sql).toContain("AVANT la fusion")
    expect(sql).not.toContain("après fusion")
  })

  it("migration en retard : les blogs des detailers restent lisibles", async () => {
    const old = new PGlite()
    await old.exec(BASE)
    await old.exec(script("l78-seo-blog-migration"))
    await old.exec(`INSERT INTO "blogPosts" ("companyId","slug","title","status","publishedAt") VALUES (2,'b','Article','published',now())`)
    const current = h.db
    h.db = drizzle(old)
    try {
      expect((await listPublishedPosts(2)).map((p) => p.slug)).toEqual(["b"])
      const post = await getPublishedPost(2, "b")
      expect(post?.title).toBe("Article")
      expect((await listOwnPosts(2)).length).toBe(1)
      expect((await getOwnPost(2, post!.id))?.slug).toBe("b")
    } finally {
      h.db = current
    }
  }, 60_000)
})

describe("L187 — correction : blog de la plateforme", () => {
  it("un article programmé puis dépublié n'est jamais reprogrammé par l'outil", async () => {
    const saved = await savePlatformPost(article, NOW)
    expect(saved.kind).toBe("created")
    expect(await unpublishPlatformPost((saved as { id: number }).id, NOW)).toBe(true)
    expect((await savePlatformPost(article, NOW)).kind).toBe("withdrawn")
    expect((await rows(`SELECT "status" FROM "blogPosts"`))[0].status).toBe("draft")
  })

  it("la catégorie est enregistrée", async () => {
    await savePlatformPost(article, NOW)
    expect((await rows(`SELECT "category" FROM "blogPosts"`))[0].category).toBe("Conseil")
  })

  it("un article programmé vidé de son texte n'est ni affiché ni publié", async () => {
    await savePlatformPost(article, NOW)
    await pg.exec(`UPDATE "blogPosts" SET "body" = E'  \\n '`)
    const later = new Date("2026-12-23T00:00:00Z")
    expect(await listPlatformLivePosts(later)).toEqual([])
    expect(await publishDuePlatformPosts(later)).toBe(0)
  })
})

describe("L187 — correction : actu saisie après le départ du ticket", () => {
  it("semaine dont le ticket du mardi est parti : refusée ; semaine suivante acceptée", async () => {
    await pg.exec(`INSERT INTO "newsletter_campaigns" ("sendDate") VALUES ('2026-12-15')`)
    expect((await saveWeeklyNews(news("2026-W51"), "api")).kind).toBe("ticket_gone")
    expect((await saveWeeklyNews(news("2026-W51"), "admin")).kind).toBe("ticket_gone")
    expect(await rows(`SELECT 1 FROM "platform_weekly_news"`)).toHaveLength(0)
    expect((await saveWeeklyNews(news("2026-W52"), "api")).kind).toBe("created")
  })

  it("un premier envoi le lundi ne ferme pas la semaine", async () => {
    await pg.exec(`INSERT INTO "newsletter_campaigns" ("sendDate") VALUES ('2026-12-14')`)
    expect((await saveWeeklyNews(news("2026-W51"), "api")).kind).toBe("created")
  })
})

describe("L187 — correction : textes de l'aperçu", () => {
  it("libellés du ticket", () => {
    const { html, text } = renderNewsletter({
      items: [],
      kind: "account",
      source: null,
      unsubscribeUrl: "#",
      companyName: "X",
      weeklyNews: weeklyNewsToItem({ ...news("2026-W51"), tool: { name: "O", text: "P", url: "https://o.fr" } }),
      blogPost: blogToItem({ title: "Article", slug: "a" }),
    })
    for (const out of [html, text]) {
      expect(out).toContain("Voir l'outil")
      expect(out).toContain("Lire sur le blog")
      expect(out).not.toContain("Découvrir")
    }
  })
})

describe("L187 — correction : cartes super-admin", () => {
  const data: PlatformContentData = {
    migrationApplied: true,
    blogConfigured: true,
    blogTenant: "detailflow",
    currentWeek: "2026-W51",
    nextWeek: "2026-W52",
    weekly: [{ id: 1, week: "2026-W51", title: "Actu", summary: "S", sourceName: "N", sourceUrl: "https://a.fr", tool: null, status: "prete" }],
    posts: [{ id: 7, title: "A", slug: "a", status: "scheduled", dateLabel: "mar. 22/12 07:00" }],
  }
  const render = (d: PlatformContentData) => renderToStaticMarkup(createElement(PlatformContentCards, { data: d }))

  it("lien de l'article sous l'entreprise de la plateforme, bouton « Changer », annulation de la programmation", () => {
    const out = render(data)
    expect(out).toContain('href="/admin/blog/7?tenant=detailflow"')
    expect(out).toContain(">Changer<")
    expect(out).toContain("Annuler la programmation")
  })

  it("actu envoyée : la carte ne dit pas que le ticket part sans ce bloc", () => {
    const out = render({ ...data, weekly: [{ ...data.weekly[0], status: "envoyee" }] })
    expect(out).toContain("Envoyée dans le ticket de cette semaine")
    expect(out).not.toContain("part sans ce bloc")
  })
})
