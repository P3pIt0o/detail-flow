import "server-only"
import { del, put } from "@vercel/blob"
import { optimizeSpiritPhoto } from "@/lib/custom-sites/spirit-photo-optimize"
import { siteHost } from "@/lib/flow/agent/outreach-rules"
import { followSameHost, realNet, type NetDeps } from "@/lib/flow/agent/site-reader"
import { listProductsAdmin, setProductImageIfMissing } from "@/lib/shop/store"
import { SHOP_IMAGE_MAX_BYTES, SHOP_IMAGE_PREFIX, SHOP_IMAGE_TYPES } from "@/lib/shop/types"

/**
 * L171 — photo d'un article lue sur la page de son lien, chez le partenaire.
 * Réseau : protection de `site-reader` (https, IP publiques, même hôte).
 * L'appelant a déjà vérifié le super-admin.
 */

const PAGE_MAX_BYTES = 2_000_000
const SOURCE_MAX_BYTES = 10 * 1024 * 1024
const BUDGET_MS = 40_000
const PARALLEL = 4

/** Attributs des balises `<name …>` (longueur bornée : la page n'est pas de confiance). */
function tags(html: string, name: "meta" | "img"): Record<string, string>[] {
  return (html.match(new RegExp(`<${name}\\b[^<>]{0,4000}>`, "gi")) ?? []).map((tag) =>
    Object.fromEntries(
      [...tag.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3] ?? ""]),
    ),
  )
}

/** `og:image`, sinon l'image produit (WooCommerce ou `itemprop`) ; jamais une image quelconque. */
export function extractImageUrl(html: string, pageUrl: string): string | null {
  const og = tags(html, "meta").find((a) => a.property?.toLowerCase() === "og:image" && a.content)?.content
  const img = og
    ? undefined
    : tags(html, "img").find((a) => a.class?.split(/\s+/).includes("wp-post-image") || a.itemprop === "image")
  const raw = og || img?.["data-large_image"] || img?.["data-src"] || img?.src
  if (!raw) return null
  try {
    return new URL(raw.replace(/&(amp|#0*38|#x0*26);/gi, "&"), pageUrl).href
  } catch {
    return null
  }
}

/** Signature du fichier : l'en-tête `content-type` n'est pas cru, et sharp accepterait SVG ou GIF. */
function isPhoto(b: Buffer): boolean {
  const hex = b.subarray(0, 12).toString("hex")
  return hex.startsWith("ffd8ff") || hex.startsWith("89504e470d0a1a0a") || /^52494646.{8}57454250/.test(hex)
}

async function fetchPhoto(link: string, net: NetDeps): Promise<Buffer | null> {
  const read = (url: string, accept: string, maxBytes: number) =>
    followSameHost(url, net.resolve, (u, address) => net.request(u, address, { accept, maxBytes }))

  const page = await read(link, "text/html", PAGE_MAX_BYTES)
  if (page?.res.status !== 200) return null
  const src = extractImageUrl(page.res.body.toString("utf8"), page.url.href)
  if (!src || siteHost(src) !== siteHost(link)) return null
  const image = await read(src, SHOP_IMAGE_TYPES.join(","), SOURCE_MAX_BYTES)
  if (image?.res.status !== 200 || image.res.truncated || !isPhoto(image.res.body)) return null
  const out = await optimizeSpiritPhoto(image.res.body)
  return out.ok && out.data.length <= SHOP_IMAGE_MAX_BYTES ? out.data : null
}

export type ImportResult = { added: number; notFound: number; remaining: number }

export async function importMissingPhotos(partnerId: number, net: NetDeps = realNet, budgetMs = BUDGET_MS): Promise<ImportResult> {
  const todo = (await listProductsAdmin()).filter((p) => p.partnerId === partnerId && p.active && !p.imagePathname)
  const result = { added: 0, notFound: 0, remaining: 0 }
  const deadline = Date.now() + budgetMs
  let next = 0
  // shortcut: les introuvables sont relus à chaque clic ; à mémoriser si un catalogue en a assez pour remplir les 40 s.
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      while (next < todo.length && Date.now() < deadline) {
        const product = todo[next++]
        try {
          const data = await fetchPhoto(product.url, net)
          if (!data) {
            result.notFound++
            continue
          }
          const blob = await put(`${SHOP_IMAGE_PREFIX}photo.webp`, data, {
            access: "private",
            contentType: "image/webp",
            addRandomSuffix: true,
          })
          let kept = false
          try {
            kept = await setProductImageIfMissing(product.id, blob.pathname)
          } finally {
            if (!kept) await del(blob.pathname)
          }
          if (kept) result.added++
        } catch (e) {
          console.error("[boutique] photo non récupérée", product.id, e)
          result.notFound++
        }
      }
    }),
  )
  result.remaining = todo.length - next
  return result
}

export function importSummary({ added, notFound, remaining }: ImportResult): string {
  if (added + notFound + remaining === 0) return "Aucune photo manquante."
  const s = (n: number) => (n > 1 ? "s" : "")
  const manual = notFound > 0 ? ` : ajoutez-${notFound > 1 ? "les" : "la"} à la main` : ""
  const left = remaining > 0 ? ` ${remaining} article${s(remaining)} restant${s(remaining)} : relancez.` : ""
  return `${added} photo${s(added)} ajoutée${s(added)}, ${notFound} introuvable${s(notFound)}${manual}.${left}`
}
