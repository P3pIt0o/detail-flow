/**
 * L78 (reprise L56) — Blog : accès aux données (serveur). Toute requête est filtrée par `companyId`
 * (jamais fourni par le client : tenant admin = requireCompanyMember, public = tenant de l'hôte).
 * Les lectures PUBLIQUES tolèrent l'absence de la table (migration en retard → aucun 500, D4).
 */
import "server-only"
import { cache } from "react"
import { headers } from "next/headers"
import type { MetadataRoute } from "next"
import { and, desc, eq, getTableColumns, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { blogPosts, companies, services } from "@/lib/db/schema"
import { getCurrentTenant, type Tenant } from "@/lib/tenant"
import { tenantCanonicalPathPrefix, tenantOfficialHost } from "@/lib/tenant-shared"
import { tenantCanonicalUrl, tenantSeoIdentity } from "@/lib/seo/tenant-url"
import { tenantSlugForHost, type HostUrlOptions } from "@/lib/seo/host-sitemap"
import { isOwnBlogImage } from "@/lib/blog/model"

export type BlogPost = Omit<typeof blogPosts.$inferSelect, "scheduledFor" | "category">

// L187 : les blogs des detailers ne lisent pas les colonnes ajoutées pour la plateforme (migration en retard → ils restent lisibles).
const { scheduledFor: _scheduledFor, category: _category, ...postColumns } = getTableColumns(blogPosts)

/** Sites personnalisés sans blog (décision L56) : /blog y rend 404, entrée absente de « Plus ». */
export const SITES_WITHOUT_BLOG: ReadonlySet<string> = new Set(["rozan", "cleanyzer"])
export const siteSupportsBlog = (customSiteKey: string | null | undefined) =>
  !SITES_WITHOUT_BLOG.has((customSiteKey ?? "").trim())

/** Blog ouvert à tous les plans (décision L78) : seul le site doit être compatible. */
export async function blogEnabledFor(tenant: Pick<Tenant, "id" | "customSiteKey">): Promise<boolean> {
  return siteSupportsBlog(tenant.customSiteKey)
}

async function tolerant<T>(fallback: T, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch {
    return fallback
  }
}

export async function listPublishedPosts(companyId: number): Promise<BlogPost[]> {
  return tolerant([], () =>
    db
      .select(postColumns)
      .from(blogPosts)
      .where(and(eq(blogPosts.companyId, companyId), eq(blogPosts.status, "published")))
      .orderBy(desc(blogPosts.publishedAt), desc(blogPosts.id)),
  )
}

export async function getPublishedPost(companyId: number, slug: string): Promise<BlogPost | null> {
  return tolerant(null, async () => {
    const [row] = await db
      .select(postColumns)
      .from(blogPosts)
      .where(and(eq(blogPosts.companyId, companyId), eq(blogPosts.slug, slug), eq(blogPosts.status, "published")))
      .limit(1)
    return row ?? null
  })
}

/** Admin : article de CE tenant uniquement (un id d'un autre tenant → null). */
export async function getOwnPost(companyId: number, id: number): Promise<BlogPost | null> {
  const [row] = await db
    .select(postColumns)
    .from(blogPosts)
    .where(and(eq(blogPosts.companyId, companyId), eq(blogPosts.id, id)))
    .limit(1)
  return row ?? null
}

export async function listOwnPosts(companyId: number): Promise<BlogPost[]> {
  return db.select(postColumns).from(blogPosts).where(eq(blogPosts.companyId, companyId)).orderBy(desc(blogPosts.updatedAt))
}

/** L187 : heures programmées des articles « scheduled » de CE tenant (colonne de la migration L187, lue à part). */
export async function listOwnScheduledDates(companyId: number): Promise<Map<number, Date>> {
  return tolerant(new Map<number, Date>(), async () => {
    const rows = await db
      .select({ id: blogPosts.id, scheduledFor: blogPosts.scheduledFor })
      .from(blogPosts)
      .where(and(eq(blogPosts.companyId, companyId), eq(blogPosts.status, "scheduled")))
    return new Map(rows.flatMap((r) => (r.scheduledFor ? [[r.id, r.scheduledFor] as const] : [])))
  })
}

/** Prestations de CE tenant proposées comme « prestation liée » (admin). */
export async function listOwnServicesForBlog(companyId: number): Promise<{ id: number; name: string }[]> {
  return tolerant([], () =>
    db.select({ id: services.id, name: services.name }).from(services).where(eq(services.companyId, companyId)).orderBy(services.name),
  )
}

/** Vrai si la prestation appartient à CE tenant (un id d'un autre tenant → false). */
export async function serviceBelongsToCompany(companyId: number, serviceId: number): Promise<boolean> {
  const [row] = await db
    .select({ id: services.id })
    .from(services)
    .where(and(eq(services.id, serviceId), eq(services.companyId, companyId)))
    .limit(1)
  return Boolean(row)
}

/** Tenant public courant pour qui le blog est actif (mémoïsé par requête). */
export const getPublicBlogTenant = cache(async (): Promise<Tenant | null> => {
  const tenant = await getCurrentTenant()
  if (!tenant || !(await blogEnabledFor(tenant))) return null
  return tenant
})

/**
 * Slug à ajouter aux liens internes (`?tenant=`) : null quand la page est déjà servie sur l'hôte
 * propre du tenant (domaine personnalisé ou sous-domaine officiel) → liens propres, une seule adresse.
 */
export async function blogLinkTenant(tenant: Pick<Tenant, "slug">): Promise<string | null> {
  const h = await headers()
  const host = h.get("x-forwarded-host") ?? h.get("host")
  return tenantSlugForHost(host) === tenant.slug ? null : tenant.slug
}

/** Le lien « Blog » ne s'affiche que s'il y a au moins un article publié. */
export const tenantHasPublishedBlog = cache(async (): Promise<boolean> => {
  const tenant = await getPublicBlogTenant()
  if (!tenant) return false
  return tolerant(false, async () => {
    const [row] = await db
      .select({ id: blogPosts.id })
      .from(blogPosts)
      .where(and(eq(blogPosts.companyId, tenant.id), eq(blogPosts.status, "published")))
      .limit(1)
    return Boolean(row)
  })
})

/** Image publique : référencée par un article PUBLIÉ de cette entreprise (couverture ou corps). */
export async function isPublishedBlogImage(companyId: number, pathname: string): Promise<boolean> {
  if (!isOwnBlogImage(pathname, companyId)) return false
  return tolerant(false, async () => {
    const [row] = await db
      .select({ id: blogPosts.id })
      .from(blogPosts)
      .where(
        and(
          eq(blogPosts.companyId, companyId),
          eq(blogPosts.status, "published"),
          sql`(${blogPosts.coverImage} = ${pathname} or position(${`(${pathname})`} in ${blogPosts.body}) > 0)`,
        ),
      )
      .limit(1)
    return Boolean(row)
  })
}

/**
 * Sitemap des articles publiés pour l'hôte : hôte d'un tenant (domaine personnalisé ou sous-domaine L78)
 * = ses articles seulement ; plateforme = tenants sans adresse officielle propre.
 */
export async function blogSitemapEntriesForHost(
  host: string | null | undefined,
  opts: HostUrlOptions = {},
): Promise<MetadataRoute.Sitemap> {
  const hostSlug = tenantSlugForHost(host, opts)
  const rows = await tolerant(
    [] as { companyId: number; slug: string; updatedAt: Date; companySlug: string; customSiteKey: string | null }[],
    () =>
      db
        .select({
          companyId: blogPosts.companyId,
          slug: blogPosts.slug,
          updatedAt: blogPosts.updatedAt,
          companySlug: companies.slug,
          customSiteKey: companies.customSiteKey,
        })
        .from(blogPosts)
        .innerJoin(companies, eq(companies.id, blogPosts.companyId))
        .where(
          and(
            eq(blogPosts.status, "published"),
            sql`${companies.status} not in ('ARCHIVED', 'SUSPENDED')`,
            ...(hostSlug ? [eq(companies.slug, hostSlug)] : []),
          ),
        ),
  )
  const allowed = new Map<number, boolean>()
  const entries: MetadataRoute.Sitemap = []
  for (const r of rows) {
    const officialHost = tenantOfficialHost(r.companySlug, opts)
    if (hostSlug ? r.companySlug !== hostSlug : officialHost) continue
    if (!allowed.has(r.companyId)) allowed.set(r.companyId, await blogEnabledFor({ id: r.companyId, customSiteKey: r.customSiteKey }))
    if (!allowed.get(r.companyId)) continue
    const identity = tenantSeoIdentity({
      slug: r.companySlug,
      publicDomain: officialHost,
      publicPathPrefix: tenantCanonicalPathPrefix(r.companySlug),
    })
    entries.push({
      url: tenantCanonicalUrl(`/blog/${r.slug}`, identity),
      lastModified: r.updatedAt,
      changeFrequency: "monthly",
      priority: 0.6,
    })
  }
  return entries
}
