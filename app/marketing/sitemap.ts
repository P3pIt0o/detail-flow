import type { MetadataRoute } from "next"
import { siteConfig } from "@/config/site"
import { formationSitemapEntries } from "@/lib/formation/seo"

/**
 * Sitemap des pages de la vitrine (`/marketing/sitemap.xml`), déclaré par robots.txt sur la
 * plateforme seulement. Séparé d'`app/sitemap.ts`, qui ne liste que l'accueil et les sites tenant.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteConfig.seo.url.replace(/\/+$/, "")
  // 14/12 (Search Console) : toutes les pages publiques indexables de la vitrine, pas seulement /partenaires.
  // Les pages en noindex (concours, diagnostic, mentions, conditions, cookies) restent exclues.
  return [
    { url: `${base}/nouveautes`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${base}/ticket`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${base}/partenaires`, changeFrequency: "monthly", priority: 0.5 },
    // L187 : l'index du blog ; chaque article y est lié (JSON-LD, fil d'Ariane).
    { url: `${base}/blog`, changeFrequency: "weekly", priority: 0.6 },
    ...formationSitemapEntries(base),
  ]
}
