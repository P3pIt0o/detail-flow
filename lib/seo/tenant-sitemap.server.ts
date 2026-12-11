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
import { hasFeature } from "@/lib/licensing/server"
import { resolvePublicPageForCompany } from "@/lib/public-page/config"
import { subdomainSlugForHost, tenantOfficialHost } from "@/lib/tenant-shared"
import { resolvePublicRobots } from "./robots"
import { tenantCanonicalUrl, tenantSeoIdentity } from "./tenant-url"
import { isCatalogTenant, type HostUrlOptions } from "./host-sitemap"
import { blogSitemapEntriesForHost } from "@/lib/blog/server"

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
  const now = new Date()
  return STANDARD_SITE_SITEMAP_PATHS.map(({ path, priority }) => ({
    url: tenantCanonicalUrl(path, identity),
    lastModified: now,
    changeFrequency: "monthly" as const,
    priority,
  }))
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
