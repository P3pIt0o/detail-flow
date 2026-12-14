import type { MetadataRoute } from "next"
import { headers } from "next/headers"
import { sitemapEntriesForHost, tenantSlugForHost } from "@/lib/seo/host-sitemap"
import { formationSitemapEntries } from "@/lib/formation/seo"
import { siteConfig } from "@/config/site"
import { tenantDbSitemapEntriesForHost } from "@/lib/seo/tenant-sitemap.server"
import { customDomainHost, customDomainsEnabled } from "@/lib/custom-domains/shared"
import { findActiveTenantByDomain } from "@/lib/custom-domains/store"

/**
 * Sitemap décidé par l'hôte de la requête (voir `lib/seo/host-sitemap.ts`) :
 * domaine personnalisé ou sous-domaine officiel (L78) → pages de ce seul tenant ;
 * sinon plateforme DetailFlow + tenants sans adresse propre. Exclut /admin, API, pages noindex.
 * L78 : pages des sites standard sur leur sous-domaine + articles de blog publiés
 * (échec BDD → partie statique inchangée).
 * L92 (interrupteur allumé) : domaine d'un pro ACTIF → sa seule page d'accueil ;
 * hôte inconnu, en attente ou détaché → sitemap vide (rien de DetailFlow recopié).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const h = await headers()
  const host = h.get("x-forwarded-host") ?? h.get("host")
  const domain = customDomainsEnabled() ? customDomainHost(host, process.env.NEXT_PUBLIC_ROOT_DOMAIN) : null
  if (domain) {
    const tenant = await findActiveTenantByDomain(domain, new Date()).catch(() => null)
    if (!tenant || tenant.noindex) return []
    return [{ url: `https://${domain}/`, lastModified: new Date(), changeFrequency: "weekly", priority: 1 }]
  }
  const dynamicEntries = await tenantDbSitemapEntriesForHost(host).catch(() => [])
  // L175 : pages de la formation (résumés d'étape indexables), uniquement sur l'hôte de la plateforme.
  const formationEntries = tenantSlugForHost(host) ? [] : formationSitemapEntries(siteConfig.seo.url)
  return [...sitemapEntriesForHost(host), ...dynamicEntries, ...formationEntries]
}
