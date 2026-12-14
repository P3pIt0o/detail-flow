import type { MetadataRoute } from "next"
import { headers } from "next/headers"
import { siteConfig } from "@/config/site"
import { robotsSitemapUrlForHost } from "@/lib/seo/host-sitemap"
import { customDomainHost, customDomainsEnabled } from "@/lib/custom-domains/shared"

/**
 * robots.txt — autorise l'indexation publique, bloque les zones privées et
 * pointe vers le sitemap de l'hôte de la requête (hôte validé, jamais recopié).
 * L92 (interrupteur allumé) : sur le domaine d'un pro, sitemap de ce domaine
 * (son contenu est vide tant que le domaine n'est pas ACTIF, voir app/sitemap.ts).
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const h = await headers()
  const host = h.get("x-forwarded-host") ?? h.get("host")
  const domain = customDomainsEnabled() ? customDomainHost(host, process.env.NEXT_PUBLIC_ROOT_DOMAIN) : null
  const main = domain ? `https://${domain}/sitemap.xml` : robotsSitemapUrlForHost(host)
  // L170 : sitemap de la vitrine, sur le domaine de la plateforme uniquement.
  const platform = new URL(siteConfig.seo.url)
  const clean = (host ?? "").trim().toLowerCase().replace(/:\d+$/, "")
  const isPlatform = clean === platform.host || `www.${clean}` === platform.host
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/compte", "/api"],
    },
    sitemap: isPlatform ? [main, `${platform.origin}/marketing/sitemap.xml`] : main,
  }
}
