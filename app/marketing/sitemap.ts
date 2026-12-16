import type { MetadataRoute } from "next"
import { siteConfig } from "@/config/site"
import { formationSitemapEntries } from "@/lib/formation/seo"

/**
 * Sitemap des pages de la vitrine (`/marketing/sitemap.xml`), référencé par l'index de la
 * plateforme (L190, `app/sitemaps/[file]`). Aucune date inventée : pas de `lastmod`.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteConfig.seo.url.replace(/\/+$/, "")
  // 14/12 (Search Console) : toutes les pages publiques indexables de la vitrine, pas seulement /partenaires.
  // Les pages en noindex (concours, diagnostic, mentions, conditions, cookies) restent exclues.
  return [
    { url: base, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/nouveautes`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${base}/ticket`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${base}/partenaires`, changeFrequency: "monthly", priority: 0.5 },
    ...formationSitemapEntries(base),
  ]
}
