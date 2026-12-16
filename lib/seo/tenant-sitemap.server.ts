import "server-only"

/**
 * L78 — Partie « base de données » du sitemap d'un hôte :
 *  - sous-domaine officiel d'un site STANDARD (interrupteur actif) → ses pages principales,
 *    seulement si elles sont indexables (même règle que `resolvePublicPageRobots`) ;
 *  - articles de blog publiés de l'hôte (voir `blogSitemapEntriesForHost`).
 * Les sites sur mesure gardent leur catalogue (`host-sitemap.ts`). Toute erreur → aucune entrée.
 */
import type { MetadataRoute } from "next"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { companies } from "@/lib/db/schema"
import { hasFeature, loadLicenseContext } from "@/lib/licensing/server"
import { isOverrideActive } from "@/lib/licensing/resolver"
import { resolvePublicPageForCompany } from "@/lib/public-page/config"
import { isValidSlug, subdomainSlugForHost, tenantCanonicalPathPrefix, tenantOfficialHost } from "@/lib/tenant-shared"
import { resolvePublicRobots } from "./robots"
import { tenantCanonicalUrl, tenantSeoIdentity } from "./tenant-url"
import { isCatalogTenant, type HostUrlOptions } from "./host-sitemap"
import { blogSitemapEntriesForHost, listPublishedPostRefs, siteSupportsBlog } from "@/lib/blog/server"
import { customDomainsEnabled } from "@/lib/custom-domains/shared"
import { getActiveDomainForCompany } from "@/lib/custom-domains/store"
import { loadPublicOffer } from "@/lib/customer-subscriptions/public-offer"
import { getGiftCardSettings } from "@/lib/gift-cards/queries"
import { getCompanyPaymentConfig } from "@/lib/payments/queries"
import { getPublicSiteCatalog, listSitemapPaths } from "@/lib/public-site/provider"

/** Pages principales d'un site standard listées dans son sitemap. */
export const STANDARD_SITE_SITEMAP_PATHS: readonly { path: string; priority: number }[] = [
  { path: "/", priority: 1 },
  { path: "/prestations", priority: 0.8 },
  { path: "/contact", priority: 0.5 },
]

async function standardSiteEntries(host: string | null | undefined, opts: HostUrlOptions): Promise<MetadataRoute.Sitemap> {
  const slug = subdomainSlugForHost(host, opts)
  if (!slug || isCatalogTenant(slug)) return []
  const [company] = await db
    .select({
      id: companies.id,
      slug: companies.slug,
      status: companies.status,
      customSiteKey: companies.customSiteKey,
      brandPrimary: companies.brandPrimary,
      brandSecondary: companies.brandSecondary,
    })
    .from(companies)
    .where(eq(companies.slug, slug))
    .limit(1)
  if (!company || company.status === "ARCHIVED" || company.status === "SUSPENDED") return []
  const isCustomSite = Boolean(company.customSiteKey?.trim())
  let hasWebsiteFeature = false
  try {
    hasWebsiteFeature = await hasFeature(company.id, "website")
  } catch {
    hasWebsiteFeature = false
  }
  let isPublished = false
  let seoIndexable = false
  if (!isCustomSite && !hasWebsiteFeature) {
    const pp = await resolvePublicPageForCompany(company)
    isPublished = pp.isPublished
    seoIndexable = pp.seoIndexable
  }
  const directive = resolvePublicRobots({ hasTenant: true, isCustomSite, hasWebsiteFeature, isPublished, seoIndexable })
  if (directive && !directive.index) return []
  const identity = tenantSeoIdentity({ slug: company.slug, publicDomain: tenantOfficialHost(company.slug, opts) })
  return STANDARD_SITE_SITEMAP_PATHS.map(({ path, priority }) => ({
    url: tenantCanonicalUrl(path, identity),
    changeFrequency: "monthly" as const,
    priority,
  }))
}

/* ------------------------------------------------------------------------- */
/*  L190 — Pros listés sur la plateforme (adresses www.detailflow.fr seules). */
/* ------------------------------------------------------------------------- */

const platformProColumns = {
  id: companies.id,
  slug: companies.slug,
  status: companies.status,
  noindex: companies.noindex,
  customSiteKey: companies.customSiteKey,
  brandPrimary: companies.brandPrimary,
  brandSecondary: companies.brandSecondary,
}

type PlatformPro = {
  id: number
  slug: string
  status: string
  noindex: boolean
  customSiteKey: string | null
  brandPrimary: string | null
  brandSecondary: string | null
}

/**
 * Vrai si le pro a sa place sur la plateforme : actif, indexable, page publique visible et indexable,
 * sans adresse propre (sinon ses pages sont dans le sitemap de son hôte). Toute erreur remonte :
 * l'appelant écarte alors le pro (jamais listé dans le doute).
 */
async function isListedOnPlatform(company: PlatformPro): Promise<boolean> {
  if (company.noindex || company.status === "ARCHIVED" || company.status === "SUSPENDED") return false
  if (!isValidSlug(company.slug) || tenantOfficialHost(company.slug)) return false
  if (customDomainsEnabled() && (await getActiveDomainForCompany(company.id, new Date()))) return false

  // Sites sur mesure compris : sans le droit `website`, leurs pages répondent 404.
  const ctx = await loadLicenseContext(company.id)
  if (!ctx) return false
  const now = new Date()
  // Même règle que `requireWebsiteFeature` : en libre-service gratuit, un brouillon répond 404.
  const selfServiceFree =
    ctx.plan === "FREE" &&
    !ctx.overrides.some((o) => o.featureKey === "website" && o.state === "ENABLED" && isOverrideActive(o, now))
  const hasWebsiteFeature = !selfServiceFree && (await hasFeature(company.id, "website"))
  if (hasWebsiteFeature) return true
  const page = await resolvePublicPageForCompany(company)
  const directive = resolvePublicRobots({
    hasTenant: true,
    isCustomSite: false,
    hasWebsiteFeature,
    isPublished: page.isPublished,
    seoIndexable: page.seoIndexable,
  })
  return !directive
}

/** Slugs des pros listés dans l'index. Base indisponible → erreur (l'index garde sa partie statique). */
export async function listPlatformSitemapSlugs(): Promise<string[]> {
  const rows: PlatformPro[] = await db.select(platformProColumns).from(companies).where(eq(companies.noindex, false))
  const listed = await Promise.all(
    rows.map((c) =>
      isListedOnPlatform(c).catch((error) => {
        console.error(`[sitemap] pro ${c.id} écarté de l'index`, error)
        return false
      }),
    ),
  )
  return rows
    .filter((_, i) => listed[i])
    .map((c) => c.slug)
    .sort()
}

/** Une fonction facultative illisible n'ajoute simplement pas sa page. */
const optional = (check: () => Promise<boolean>) => check().catch(() => false)

/** Pages et articles d'UN pro listé, ou null (inconnu ou non listé). Toute lecture est bornée à ce pro. */
export async function platformProSitemapEntries(slug: string): Promise<MetadataRoute.Sitemap | null> {
  if (!isValidSlug(slug)) return null
  const [company]: PlatformPro[] = await db.select(platformProColumns).from(companies).where(eq(companies.slug, slug)).limit(1)
  if (!company || !(await isListedOnPlatform(company))) return null

  const [formulas, giftCards, posts] = await Promise.all([
    optional(async () => Boolean(await loadPublicOffer(db, company.id))),
    optional(
      async () =>
        (await getGiftCardSettings(company.id)).enabled &&
        Boolean((await getCompanyPaymentConfig(company.id))?.canCollect),
    ),
    siteSupportsBlog(company.customSiteKey) ? listPublishedPostRefs(company.id) : Promise.resolve([]),
  ])

  const catalog = getPublicSiteCatalog(company.customSiteKey)
  const common = [
    ...STANDARD_SITE_SITEMAP_PATHS,
    { path: "/avis", priority: 0.5 },
    ...(formulas ? [{ path: "/formules", priority: 0.6 }] : []),
  ]
  // Site sur mesure : son catalogue, complété des pages communes qu'il ne déclare pas.
  const own = catalog
    ? listSitemapPaths(catalog).filter(({ path }) => path !== "/blog" && path !== "/cartes-cadeaux")
    : []
  const pages = [...own, ...common.filter((c) => !own.some((o) => o.path === c.path))]
  const extras = [
    ...(giftCards ? [{ path: "/cartes-cadeaux", priority: 0.5 }] : []),
    ...(posts.length ? [{ path: "/blog", priority: 0.6 }] : []),
  ]
  const identity = tenantSeoIdentity({ slug: company.slug, publicPathPrefix: tenantCanonicalPathPrefix(company.slug) })

  return [
    ...[...pages, ...extras].map(({ path, priority }) => ({ url: tenantCanonicalUrl(path, identity), priority })),
    ...posts.map((p) => ({ url: tenantCanonicalUrl(`/blog/${p.slug}`, identity), lastModified: p.updatedAt, priority: 0.6 })),
  ]
}

export async function tenantDbSitemapEntriesForHost(
  host: string | null | undefined,
  opts: HostUrlOptions = {},
): Promise<MetadataRoute.Sitemap> {
  const [pages, blog] = await Promise.all([
    standardSiteEntries(host, opts).catch(() => []),
    blogSitemapEntriesForHost(host, opts).catch(() => []),
  ])
  return [...pages, ...blog]
}
