import type { MetadataRoute } from "next"
import { siteConfig } from "@/config/site"
import { formationSitemapEntries } from "@/lib/formation/seo"

/**
 * Sitemap des pages de la vitrine (`/marketing/sitemap.xml`), déclaré par robots.txt sur la
 * plateforme seulement. Séparé d'`app/sitemap.ts`, qui ne liste que l'accueil et les sites tenant.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteConfig.seo.url.replace(/\/+$/, "")
  return [{ url: `${base}/partenaires`, changeFrequency: "monthly", priority: 0.5 }, ...formationSitemapEntries(base)]
}
