import type { MetadataRoute } from "next"
import { siteConfig } from "@/config/site"
import { tenantSeoIdentity, tenantCanonicalUrl } from "@/lib/seo/tenant-url"
import {
  CUSTOM_SITE_TENANT_SLUGS,
  resolveCustomDomainSlug,
  subdomainSlugForHost,
  tenantCanonicalPathPrefix,
  tenantOfficialHost,
} from "@/lib/tenant-shared"
import { getPublicSiteCatalog, listSitemapPaths } from "@/lib/public-site/provider"

const SITE_KEYS = Object.keys(CUSTOM_SITE_TENANT_SLUGS)

/** Options d'adresse (L78) : par défaut lues dans l'environnement (`TENANT_SUBDOMAIN_URLS`, `NEXT_PUBLIC_ROOT_DOMAIN`). */
export type HostUrlOptions = { subdomainUrls?: boolean; rootDomain?: string }

/** Slug du tenant dont `host` est le domaine personnalisé, sinon null. L'hôte n'est jamais recopié : simple recherche dans la table fermée. */
function customSlugForHost(host: string | null | undefined): string | null {
  const clean = (host ?? "").trim().toLowerCase().replace(/:\d+$/, "")
  return resolveCustomDomainSlug(clean)
}

/**
 * Slug du tenant PROPRIÉTAIRE de l'hôte : domaine personnalisé (table fermée) ou, interrupteur L78 actif,
 * sous-domaine `{slug}.{racine}`. null = hôte de la plateforme.
 */
export function tenantSlugForHost(host: string | null | undefined, opts: HostUrlOptions = {}): string | null {
  return customSlugForHost(host) ?? subdomainSlugForHost(host, opts)
}

export function sitemapEntriesForHost(host: string | null | undefined, opts: HostUrlOptions = {}): MetadataRoute.Sitemap {
  const now = new Date()
  const domainSlug = tenantSlugForHost(host, opts)
  const entries: MetadataRoute.Sitemap = []

  if (!domainSlug) {
    entries.push({ url: siteConfig.seo.url, lastModified: now, changeFrequency: "weekly", priority: 1 })
  }

  for (const key of SITE_KEYS) {
    const catalog = getPublicSiteCatalog(key as Parameters<typeof getPublicSiteCatalog>[0])
    if (!catalog) continue
    const slug = catalog.tenantSlug
    const officialHost = tenantOfficialHost(slug, opts)
    // Hôte d'un tenant : uniquement CE tenant. Plateforme : seulement les tenants sans adresse officielle propre.
    if (domainSlug ? slug !== domainSlug : officialHost) continue
    const identity = tenantSeoIdentity({
      slug,
      publicDomain: officialHost,
      publicPathPrefix: tenantCanonicalPathPrefix(slug),
    })
    for (const { path, priority } of listSitemapPaths(catalog)) {
      // Spirit ACS : aucune date réelle disponible → pas de lastmod (jamais une fausse date).
      // Accueil sans « / » final, comme la canonique que Next rend pour la racine.
      const isSpirit = slug === "spirit-acs"
      const url = tenantCanonicalUrl(path, identity)
      entries.push({
        url: isSpirit && path === "/" ? url.replace(/\/$/, "") : url,
        ...(isSpirit ? {} : { lastModified: now }),
        changeFrequency: "monthly",
        priority,
      })
    }
  }
  return entries
}

/** Vrai si le slug est un site sur mesure (pages listées par son catalogue, pas par la base). */
export function isCatalogTenant(slug: string): boolean {
  return Object.values(CUSTOM_SITE_TENANT_SLUGS).includes(slug)
}

export function robotsSitemapUrlForHost(host: string | null | undefined, opts: HostUrlOptions = {}): string {
  const slug = tenantSlugForHost(host, opts)
  const official = slug ? tenantOfficialHost(slug, opts) : null
  return `${official ? `https://${official}` : siteConfig.seo.url.replace(/\/+$/, "")}/sitemap.xml`
}
