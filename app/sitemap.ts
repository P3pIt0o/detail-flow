import type { MetadataRoute } from "next"
import { headers } from "next/headers"
import { sitemapEntriesForHost } from "@/lib/seo/host-sitemap"
import { tenantDbSitemapEntriesForHost } from "@/lib/seo/tenant-sitemap.server"

/**
 * Sitemap décidé par l'hôte de la requête (voir `lib/seo/host-sitemap.ts`) :
 * domaine personnalisé ou sous-domaine officiel (L78) → pages de ce seul tenant ;
 * sinon plateforme DetailFlow + tenants sans adresse propre. Exclut /admin, API, pages noindex.
 * L78 : pages des sites standard sur leur sous-domaine + articles de blog publiés
 * (échec BDD → partie statique inchangée).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const h = await headers()
  const host = h.get("x-forwarded-host") ?? h.get("host")
  const dynamicEntries = await tenantDbSitemapEntriesForHost(host).catch(() => [])
  return [...sitemapEntriesForHost(host), ...dynamicEntries]
}
