import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  BLOG_COVER_ALT_REQUIRED,
  BLOG_SERVICE_INVALID,
  blogCtaTarget,
  blogImagePrefix,
  canManageBlog,
  isOwnBlogImage,
  isSlugLocked,
  parseCities,
  parseMarkdown,
  parseServiceId,
  validateBlogInput,
} from "@/lib/blog/model"
import { buildBlogPostingJsonLd, buildBreadcrumbJsonLd, buildLocalBusinessJsonLd, serializeJsonLd } from "@/lib/seo/structured-data"
import { PLAN_MATRIX } from "@/lib/licensing/registry"

const ROOT = join(__dirname, "..")
const read = (p: string) => readFileSync(join(ROOT, p), "utf8")

describe("L78 — saisie d'un article", () => {
  const base = { title: "Protéger sa peinture en hiver", body: "Le sel abîme le vernis." }

  it("photo de couverture : texte alternatif obligatoire", () => {
    const cover = `${blogImagePrefix(1)}a.jpg`
    expect(validateBlogInput({ ...base, coverImage: cover }, 1)).toEqual({ ok: false, error: BLOG_COVER_ALT_REQUIRED })
    expect(validateBlogInput({ ...base, coverImage: cover, coverAlt: "   " }, 1)).toEqual({ ok: false, error: BLOG_COVER_ALT_REQUIRED })
    const ok = validateBlogInput({ ...base, coverImage: cover, coverAlt: "Capot traité après lavage" }, 1)
    expect(ok.ok && ok.value.coverAlt).toBe("Capot traité après lavage")
  })

  it("image d'un autre tenant refusée (préfixe imposé)", () => {
    expect(validateBlogInput({ ...base, coverImage: `${blogImagePrefix(2)}a.jpg`, coverAlt: "x" }, 1).ok).toBe(false)
    expect(isOwnBlogImage(`${blogImagePrefix(1)}../company-2-a.jpg`, 1)).toBe(false)
    expect(isOwnBlogImage(`${blogImagePrefix(12)}a.jpg`, 1)).toBe(false)
  })

  it("villes en texte libre, propres et sans doublon", () => {
    expect(parseCities(" Annecy,  seynod ; annecy\nCran-Gevrier ")).toEqual(["Annecy", "seynod", "Cran-Gevrier"])
    const ok = validateBlogInput({ ...base, cities: "Annecy, Seynod, annecy" }, 1)
    expect(ok.ok && ok.value.cities).toBe("Annecy, Seynod")
  })

  it("prestation liée : entier positif ou aucune", () => {
    expect(parseServiceId("")).toBeNull()
    expect(parseServiceId(null)).toBeNull()
    expect(parseServiceId("12")).toBe(12)
    expect(parseServiceId(7)).toBe(7)
    for (const v of ["abc", "-1", "0", "1.5", 1.5, "1e3"]) expect(parseServiceId(v)).toBe("invalid")
    expect(validateBlogInput({ ...base, serviceId: "abc" }, 1)).toEqual({ ok: false, error: BLOG_SERVICE_INVALID })
  })

  it("bouton de fin d'article « Réserver » : prestation liée → /reservation?service={id}", () => {
    expect(blogCtaTarget("/reservation", 12)).toEqual({ label: "Réserver", href: "/reservation?service=12" })
    expect(blogCtaTarget("/reservation", null)).toEqual({ label: "Réserver", href: "/reservation" })
  })

  it("Markdown restreint : un seul H1 (le titre), liens dangereux rendus en texte", () => {
    const blocks = parseMarkdown("# Section\n\n[clic](javascript:alert(1)) et [ok](https://exemple.fr)")
    expect(blocks[0]).toMatchObject({ t: "h", level: 2 })
    expect(JSON.stringify(blocks)).not.toContain("javascript:")
    expect(read("lib/blog/render.tsx")).not.toMatch(/dangerouslySetInnerHTML/)
  })

  it("adresse figée après la 1re publication ; publication réservée à OWNER/ADMIN", () => {
    expect(isSlugLocked(null)).toBe(false)
    expect(isSlugLocked(new Date())).toBe(true)
    expect(canManageBlog("OWNER")).toBe(true)
    expect(canManageBlog("ADMIN")).toBe(true)
    expect(canManageBlog("EMPLOYEE")).toBe(false)
    expect(canManageBlog("EMPLOYEE", true)).toBe(true)
  })
})

describe("L78 — droits par formule (décision L56)", () => {
  it("blog : Indépendant, Business, Enterprise, Fondateur ; pas Essentiel ni gratuit", () => {
    expect(PLAN_MATRIX.PRO.features.blog).toBe(true)
    expect(PLAN_MATRIX.BUSINESS.features.blog).toBe(true)
    expect(PLAN_MATRIX.ENTERPRISE.features.blog).toBe(true)
    expect(PLAN_MATRIX.FOUNDER.features.blog).toBe(true)
    expect(PLAN_MATRIX.ESSENTIAL.features.blog).toBe(false)
    expect(PLAN_MATRIX.FREE.features.blog).toBe(false)
  })

  it("contrôlé côté serveur (actions, upload, pages), pas seulement masqué", () => {
    expect(read("app/admin/(dashboard)/blog/actions.ts")).toMatch(/blogEnabledFor\(tenant\)/)
    expect(read("app/api/blog-upload/route.ts")).toMatch(/blogEnabledFor\(ctx\.tenant\)/)
    expect(read("app/admin/(dashboard)/blog/page.tsx")).toMatch(/canUseFeature\(tenant\.id, "blog"\)/)
    expect(read("app/admin/(dashboard)/blog/nouveau/page.tsx")).toMatch(/blogEnabledFor\(tenant\)/)
  })
})

describe("L78 — données structurées", () => {
  it("JSON-LD échappé : un titre ne peut pas fermer la balise <script>", () => {
    const evil = 'Titre </script><script>alert(1)</script> & co  '
    const out = serializeJsonLd(buildBlogPostingJsonLd({
      title: evil,
      description: evil,
      url: "https://garage.detailflow.fr/blog/a",
      publishedAt: new Date("2026-11-24T10:00:00Z"),
      updatedAt: new Date("2026-11-25T10:00:00Z"),
      author: { name: evil, url: "https://garage.detailflow.fr/" },
    }))
    expect(out).not.toMatch(/[<>&]/)
    expect(out.includes(String.fromCharCode(0x2028)) || out.includes(String.fromCharCode(0x2029))).toBe(false)
  })

  it("BlogPosting (villes) + fil d'Ariane", () => {
    const post = buildBlogPostingJsonLd({
      title: "T",
      description: "D",
      url: "https://garage.detailflow.fr/blog/t",
      publishedAt: new Date("2026-11-24T10:00:00Z"),
      updatedAt: new Date("2026-11-25T10:00:00Z"),
      author: { name: "Garage", url: "https://garage.detailflow.fr/" },
      image: "https://garage.detailflow.fr/api/blog-image?company=garage&p=x",
      cities: ["Annecy", " "],
    })
    expect(post).toMatchObject({ "@type": "BlogPosting", datePublished: "2026-11-24T10:00:00.000Z", contentLocation: [{ "@type": "City", name: "Annecy" }] })
    const crumbs = buildBreadcrumbJsonLd([
      { name: "Accueil", url: "https://garage.detailflow.fr/" },
      { name: "Blog", url: "https://garage.detailflow.fr/blog" },
      { name: "T", url: "https://garage.detailflow.fr/blog/t" },
    ])
    expect(crumbs["@type"]).toBe("BreadcrumbList")
    expect(read("app/(site)/blog/[slug]/page.tsx")).toMatch(/serializeJsonLd\(jsonLd\)/)
  })

  it("fiche entreprise à copier : prestations et note seulement si fournies (sortie historique inchangée sinon)", () => {
    const plain = buildLocalBusinessJsonLd({ name: "Garage" })
    expect(plain).not.toHaveProperty("hasOfferCatalog")
    expect(plain).not.toHaveProperty("aggregateRating")
    const full = buildLocalBusinessJsonLd({ name: "Garage", services: ["Lavage", ""], aggregateRating: { ratingValue: 4.86, reviewCount: 31 } })
    expect(full).toMatchObject({ aggregateRating: { ratingValue: 4.9, reviewCount: 31 } })
    expect((full.hasOfferCatalog as { itemListElement: unknown[] }).itemListElement).toHaveLength(1)
    for (const bad of [{ ratingValue: 6, reviewCount: 3 }, { ratingValue: 4, reviewCount: 0 }]) {
      expect(buildLocalBusinessJsonLd({ name: "G", aggregateRating: bad })).not.toHaveProperty("aggregateRating")
    }
  })
})

describe("L78 — pages publiques du blog", () => {
  it("liste et article : brouillon jamais lu (filtre status published), tenant de l'hôte", () => {
    const server = read("lib/blog/server.ts")
    expect(server).toMatch(/getPublishedPost[\s\S]*eq\(blogPosts\.companyId, companyId\), eq\(blogPosts\.slug, slug\), eq\(blogPosts\.status, "published"\)/)
    expect(read("app/(site)/blog/[slug]/page.tsx")).toMatch(/getPublishedPost\(tenant\.id/)
  })

  it("images en next/image avec tailles et texte alternatif", () => {
    for (const f of ["components/blog/blog-list.tsx", "app/(site)/blog/[slug]/page.tsx", "lib/blog/render.tsx", "components/sections/photo-gallery-section.tsx"]) {
      const src = read(f)
      expect(src, f).toMatch(/from "next\/image"/)
      expect(src, f).toMatch(/sizes=/)
      expect(src, f).toMatch(/unoptimized/)
      expect(src, f).not.toMatch(/<img\s/)
    }
  })

  it("Cleanyzer et Rozan : pas de blog ; Spirit ACS : lien Blog dans sa DA", () => {
    expect(read("lib/blog/server.ts")).toMatch(/new Set\(\["rozan", "cleanyzer"\]\)/)
    expect(read("components/custom-sites/spirit-acs/shell-props.ts")).toMatch(/tenantHasPublishedBlog/)
    expect(read("components/custom-sites/spirit-acs/home-page.tsx")).toMatch(/tenantHasPublishedBlog/)
  })
})
