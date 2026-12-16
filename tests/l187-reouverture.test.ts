// L187 — réouverture : sitemap, article programmé dans l'admin, cartes super-admin, textes validés.
// PGlite, aucune base réelle. Entreprise 1 = plateforme ; entreprise 2 = un detailer.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

const h = vi.hoisted(() => ({ db: null as unknown, companyId: 1, role: "OWNER" }))
vi.mock("@/lib/db", () => ({
  get db() {
    return h.db
  },
}))
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "www.detailflow.fr" }) }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  notFound: () => {
    throw new Error("404")
  },
}))
vi.mock("@/lib/tenant", () => ({ getCurrentTenant: async () => null }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({
    tenant: { id: h.companyId, slug: h.companyId === 1 ? "detailflow" : "garage-b", customSiteKey: null },
    role: h.role,
    isSuperAdmin: false,
  }),
}))
vi.mock("@/app/super-admin/nouveautes/actions", () => ({
  retireWeeklyNewsAction: vi.fn(),
  saveWeeklyNewsAction: vi.fn(),
  unpublishBlogPostAction: vi.fn(),
}))

import platformSitemap from "@/app/marketing/sitemap"
import PlatformBlogPage from "@/app/marketing/blog/page"
import PlatformBlogPostPage from "@/app/marketing/blog/[slug]/page"
import AdminBlogPage from "@/app/admin/(dashboard)/blog/page"
import EditBlogPostPage from "@/app/admin/(dashboard)/blog/[id]/page"
import { updateBlogPost } from "@/app/admin/(dashboard)/blog/actions"
import {
  BLOG_EDIT_SCHEDULED_DENIED,
  BLOG_SCHEDULED_BODY_REQUIRED,
  BLOG_SCHEDULED_SLUG_LOCKED,
  parisDayTimeLabel,
} from "@/lib/blog/model"
import { PlatformContentCards, WeeklyNewsForm, type PlatformContentData } from "@/components/super-admin/platform-content-cards"

const script = (name: string) => readFileSync(join(process.cwd(), "scripts", `${name}.sql`), "utf8")
const pg = new PGlite()

beforeAll(async () => {
  await pg.exec(`
    CREATE TABLE "companies" ("id" serial PRIMARY KEY, "slug" text NOT NULL, "name" text NOT NULL, "status" text NOT NULL DEFAULT 'ACTIVE', "customSiteKey" text);
    CREATE TABLE "services" ("id" serial PRIMARY KEY, "companyId" integer, "name" text);
    INSERT INTO "companies" ("slug","name") VALUES ('detailflow','DetailFlow'), ('garage-b','Garage B');
  `)
  await pg.exec(script("l78-seo-blog-migration"))
  await pg.exec(script("l187-actu-blog-plateforme-migration"))
  h.db = drizzle(pg)
}, 60_000)

beforeEach(async () => {
  vi.stubEnv("PLATFORM_BLOG_COMPANY_ID", "1")
  h.companyId = 1
  h.role = "OWNER"
  await pg.exec(`DELETE FROM "blogPosts"`)
})

// 06:00 UTC en hiver = 07:00 à Paris.
const SCHEDULED_AT = "2099-12-22 06:00:00"
async function insert(id: number, companyId: number, slug: string, status: "draft" | "scheduled" | "published") {
  await pg.query(
    `INSERT INTO "blogPosts" ("id","companyId","slug","title","body","status","publishedAt","scheduledFor","category")
     VALUES ($1,$2,$3,'Titre','Texte.',$4,$5,$6,'Conseil')`,
    [
      id,
      companyId,
      slug,
      status,
      status === "published" ? "2026-12-01 06:00:00" : null,
      status === "scheduled" ? SCHEDULED_AT : null,
    ],
  )
}
const row = async (id: number) =>
  (await pg.query<Record<string, unknown>>(`SELECT * FROM "blogPosts" WHERE "id" = $1`, [id])).rows[0]
const urls = async () => (await platformSitemap()).map((e) => e.url)
const html = async (page: Promise<ReactElement>) => renderToStaticMarkup(await page)
const BLOG = "https://www.detailflow.fr/blog"

describe("L187 — sitemap", () => {
  it("liste /blog et les articles en ligne de la plateforme seulement", async () => {
    await insert(1, 1, "en-ligne", "published")
    await insert(2, 1, "plus-tard", "scheduled")
    await insert(3, 1, "brouillon", "draft")
    await insert(4, 2, "detailer", "published")
    expect((await urls()).filter((u) => u.startsWith(BLOG))).toEqual([BLOG, `${BLOG}/en-ligne`])
  })

  it("ni /blog ni article si le blog est vide ou non configuré", async () => {
    expect((await urls()).some((u) => u.startsWith(BLOG))).toBe(false)
    await insert(1, 1, "en-ligne", "published")
    vi.stubEnv("PLATFORM_BLOG_COMPANY_ID", "")
    expect((await urls()).some((u) => u.startsWith(BLOG))).toBe(false)
  })
})

describe("L187 — article programmé dans l'admin", () => {
  const input = { title: "Titre", body: "Nouveau texte." }

  it("la liste affiche « Programmé » avec la date (heure de Paris)", async () => {
    await insert(1, 1, "plus-tard", "scheduled")
    const out = await html(AdminBlogPage())
    expect(out).toContain("Programmé le 22/12/2099 à 07:00")
    expect(out).not.toContain("Brouillon")
  })

  it("l'éditeur affiche la date, « Enregistrer », l'annulation et verrouille l'adresse", async () => {
    await insert(1, 1, "plus-tard", "scheduled")
    const out = await html(EditBlogPostPage({ params: Promise.resolve({ id: "1" }) }))
    expect(out).toContain("Programmé le 22/12/2099 à 07:00")
    expect(out).toContain(">Enregistrer<")
    expect(out).toContain("Annuler la programmation")
    expect(out).not.toContain("Enregistrer le brouillon")
    expect(out).toContain('readOnly=""')
  })

  it("un article programmé exige un texte et garde son adresse", async () => {
    await insert(1, 1, "plus-tard", "scheduled")
    expect(await updateBlogPost(1, { ...input, body: "  " })).toEqual({ ok: false, error: BLOG_SCHEDULED_BODY_REQUIRED })
    expect(await updateBlogPost(1, { ...input, slug: "autre" })).toEqual({ ok: false, error: BLOG_SCHEDULED_SLUG_LOCKED })
    expect((await updateBlogPost(1, { ...input, slug: "plus-tard" })).ok).toBe(true)
    expect(await row(1)).toMatchObject({ slug: "plus-tard", status: "scheduled", body: "Nouveau texte." })
  })

  it("un EMPLOYEE ne modifie pas un article programmé", async () => {
    await insert(1, 1, "plus-tard", "scheduled")
    h.role = "EMPLOYEE"
    expect(await updateBlogPost(1, input)).toEqual({ ok: false, error: BLOG_EDIT_SCHEDULED_DENIED })
    expect((await row(1)).body).toBe("Texte.")
    const out = await html(EditBlogPostPage({ params: Promise.resolve({ id: "1" }) }))
    expect(out).not.toContain(">Enregistrer<")
    expect(out).not.toContain("Annuler la programmation")
  })

  it("le tenant B ne voit ni ne modifie l'article programmé du tenant A", async () => {
    await insert(1, 1, "plus-tard", "scheduled")
    h.companyId = 2
    expect(await html(AdminBlogPage())).not.toContain("Programmé")
    await expect(EditBlogPostPage({ params: Promise.resolve({ id: "1" }) })).rejects.toThrow("404")
    expect(await updateBlogPost(1, input)).toEqual({ ok: false, error: "Article introuvable." })
    expect((await row(1)).body).toBe("Texte.")
  })
})

describe("L187 — textes et catégorie du blog public", () => {
  it("liste : catégorie, titre, puis date avec le jour (heure de Paris)", async () => {
    await insert(1, 1, "en-ligne", "published")
    // 23:30 UTC le lundi = mardi 00:30 à Paris.
    await pg.exec(`UPDATE "blogPosts" SET "publishedAt" = '2026-11-30 23:30:00' WHERE "id" = 1`)
    const out = await html(PlatformBlogPage())
    const [category, title, date] = [">Conseil<", ">Titre<", "Mardi 1 décembre 2026"].map((t) => out.indexOf(t))
    expect(category).toBeGreaterThan(-1)
    expect(title).toBeGreaterThan(category)
    expect(date).toBeGreaterThan(title)
  })

  it("catégorie dans la liste et l'article, texte validé de l'encart final", async () => {
    await insert(1, 1, "en-ligne", "published")
    expect(await html(PlatformBlogPage())).toContain(">Conseil<")
    const out = await html(PlatformBlogPostPage({ params: Promise.resolve({ slug: "en-ligne" }) }))
    expect(out).toContain(">Conseil<")
    expect(out).toContain("Prêt à gagner du temps sur votre activité ?")
  })
})

describe("L187 — cartes super-admin conformes à l'aperçu", () => {
  const actu = {
    id: 1,
    week: "2026-W51",
    title: "Actu prête",
    summary: "Le résumé",
    sourceName: "La source",
    sourceUrl: "https://a.fr",
    tool: { name: "Outil", text: "Phrase", url: "https://o.fr" },
    status: "prete",
  }
  const data: PlatformContentData = {
    migrationApplied: true,
    blogConfigured: true,
    blogTenant: "detailflow",
    currentWeek: "2026-W51",
    nextWeek: "2026-W52",
    weekly: [actu],
    posts: [{ id: 7, title: "A", slug: "a", status: "scheduled", dateLabel: "mar. 22/12 07:00" }],
  }

  it("cartes empilées, étiquette PRÊTE, tableau sur ordinateur, liste sur mobile, historique replié", () => {
    const out = renderToStaticMarkup(createElement(PlatformContentCards, { data }))
    expect(out).not.toContain("lg:grid-cols-2")
    expect(out).toContain(">PRÊTE<")
    expect(out).toMatch(/<table class="[^"]*hidden[^"]*sm:table/)
    for (const head of ["Date", "Titre", "Statut"]) expect(out).toContain(`>${head}</th>`)
    expect(out).toMatch(/<ul class="[^"]*sm:hidden/)
    expect(out).toMatch(/<details[^>]*><summary[^>]*>Historique<\/summary>/)
    expect(out).not.toMatch(/<details[^>]*open[^>]*><summary[^>]*>Historique/)
  })

  it("ticket de la semaine parti : l'actu du prochain ticket est affichée, PRÊTE et retirable", () => {
    const next = { ...actu, id: 2, week: "2026-W52", title: "Actu du prochain ticket" }
    const out = renderToStaticMarkup(createElement(PlatformContentCards, { data: { ...data, currentTicketGone: true, weekly: [next] } }))
    expect(out).toContain(">PRÊTE<")
    expect(out).toContain(">Actu du prochain ticket</p>")
    expect(out).toContain('name="id" value="2"')
    expect(out).not.toContain("le ticket part sans ce bloc")
  })

  it("ticket parti et rien de prêt ensuite : la carte parle du prochain ticket", () => {
    const sent = { ...actu, status: "envoyee" }
    const out = renderToStaticMarkup(createElement(PlatformContentCards, { data: { ...data, currentTicketGone: true, weekly: [sent] } }))
    expect(out).toContain("Envoyée dans le ticket de cette semaine")
    expect(out).toContain("Aucune actu pour le prochain ticket")
    expect(out).not.toContain(">PRÊTE<")
  })

  it("« Changer » : le formulaire est prérempli avec l'actu prête", () => {
    const out = renderToStaticMarkup(
      createElement(WeeklyNewsForm, { currentWeek: "2026-W51", nextWeek: "2026-W52", weekly: [actu] }),
    )
    for (const value of ["Actu prête", "La source", "https://a.fr", "Outil", "Phrase", "https://o.fr"]) {
      expect(out).toContain(`value="${value}"`)
    }
    expect(out).toContain(">Le résumé</textarea>")
  })

  it("date et heure d'un article à l'heure de Paris", () => {
    expect(parisDayTimeLabel(new Date("2026-12-22T06:00:00Z"))).toMatch(/22\/12.*07:00/)
  })
})
