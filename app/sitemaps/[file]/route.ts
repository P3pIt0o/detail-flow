import { siteConfig } from "@/config/site"
import { isPlatformSeoHost } from "@/lib/seo/host-sitemap"
import { listPlatformSitemapSlugs, platformProSitemapEntries } from "@/lib/seo/tenant-sitemap.server"

/**
 * L190 — `/sitemaps/index.xml` (servi aussi en `/sitemap.xml`, voir next.config.mjs) et
 * `/sitemaps/pro-<slug>.xml`. Plateforme seulement : 404 sur le domaine d'un pro.
 */
export const dynamic = "force-dynamic"

const BASE = siteConfig.seo.url.replace(/\/+$/, "")
const escapeXml = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const notFound = () => new Response("Not found", { status: 404 })
const xml = (root: "sitemapindex" | "urlset", body: string[]) =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<${root} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body.join("\n")}\n</${root}>\n`,
    { headers: { "content-type": "application/xml; charset=utf-8" } },
  )

export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host
  if (!isPlatformSeoHost(host)) return notFound()
  const { file } = await params

  if (file === "index.xml") {
    const slugs = await listPlatformSitemapSlugs().catch((error) => {
      console.error("[sitemap] index servi sans les pros", error)
      return []
    })
    const locs = [`${BASE}/marketing/sitemap.xml`, ...slugs.map((s) => `${BASE}/sitemaps/pro-${s}.xml`)]
    return xml("sitemapindex", locs.map((l) => `  <sitemap><loc>${escapeXml(l)}</loc></sitemap>`))
  }

  const slug = /^pro-([a-z0-9-]+)\.xml$/.exec(file)?.[1]
  if (!slug) return notFound()
  let entries
  try {
    entries = await platformProSitemapEntries(slug)
  } catch {
    // Panne passagère : « réessayez plus tard », jamais « page disparue ».
    return new Response("Unavailable", { status: 503 })
  }
  if (!entries) return notFound()
  return xml(
    "urlset",
    entries.map((e) => {
      const lastmod = e.lastModified ? `<lastmod>${new Date(e.lastModified).toISOString()}</lastmod>` : ""
      return `  <url><loc>${escapeXml(e.url)}</loc>${lastmod}</url>`
    }),
  )
}
