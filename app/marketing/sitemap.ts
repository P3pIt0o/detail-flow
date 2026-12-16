import type { MetadataRoute } from "next"
import { siteConfig } from "@/config/site"
import { formationSitemapEntries } from "@/lib/formation/seo"
import { getPlatformBlogIdentity, listPlatformLivePosts } from "@/lib/blog/platform"

/** L187 : les articles programmés apparaissent à leur heure, sans redéploiement. */
export const dynamic = "force-dynamic"

/**
 * Sitemap des pages de la vitrine (`/marketing/sitemap.xml`), déclaré par robots.txt sur la
 * plateforme seulement. Séparé d'`app/sitemap.ts`, qui ne liste que l'accueil et les sites tenant.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteConfig.seo.url.replace(/\/+$/, "")
  // L187 : /blog et ses articles en ligne ; rien si le blog est vide ou non configuré (pages 404 ou noindex).
  const posts = (await getPlatformBlogIdentity()) ? await listPlatformLivePosts() : []
  const blog: MetadataRoute.Sitemap = posts.length
    ? [
        { url: `${base}/blog`, changeFrequency: "weekly", priority: 0.6 },
        ...posts.map((p) => ({
          url: `${base}/blog/${p.slug}`,
          lastModified: p.updatedAt,
          changeFrequency: "monthly" as const,
          priority: 0.6,
        })),
      ]
    : []
  // 14/12 (Search Console) : toutes les pages publiques indexables de la vitrine, pas seulement /partenaires.
  // Les pages en noindex (concours, diagnostic, mentions, conditions, cookies) restent exclues.
  return [
    { url: `${base}/nouveautes`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${base}/ticket`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${base}/partenaires`, changeFrequency: "monthly", priority: 0.5 },
    ...blog,
    ...formationSitemapEntries(base),
  ]
}
