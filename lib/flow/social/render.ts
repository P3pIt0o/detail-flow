import "server-only"
import { createHash } from "node:crypto"
import { get, put } from "@vercel/blob"
import type { PostLayout } from "./library"
import { isCompanyMediaPath, mediaPrefix } from "./media-path"

/**
 * L134 — images prêtes à publier, rendues côté serveur au format portrait 4:5 :
 * « côte à côte » (une image, étiquettes discrètes en haut) ou « glisser » (1re image
 * avec l'invitation à glisser, la 2e inchangée). `sharp` assemble les photos ; le texte
 * des étiquettes est dessiné par `next/og` (polices intégrées). Seules les photos de
 * l'entreprise sont lues ; l'image produite reste en Blob PRIVÉ sous son préfixe.
 */

export const POST_SIZE = { width: 1080, height: 1350 } as const
const GAP = 6
const HALF = (POST_SIZE.width - GAP) / 2
const LABEL_HEIGHT = 120
const HINT_HEIGHT = 260
const JPEG_QUALITY = 88

export type LabelRenderer = (input: {
  text: string
  color: string | null
  width: number
  height: number
  align: "start" | "center"
}) => Promise<Buffer>

export type MediaStore = {
  read: (pathname: string) => Promise<Buffer>
  save: (pathname: string, data: Buffer) => Promise<void>
}

export type RenderTexts = { before: string; after: string; swipeHint: string }

/** Couleur de la marque utilisable (#rrggbb), sinon null (pastille sobre). */
export function safeBrandColor(v: unknown): string | null {
  return typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : null
}

/** Texte lisible sur la pastille : noir sur une couleur claire, blanc sinon. */
export function textOn(color: string | null): string {
  if (!color) return "#ffffff"
  const n = Number.parseInt(color.slice(1), 16)
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum > 0.65 ? "#0f172a" : "#ffffff"
}

/**
 * `sharp` chargé à la demande (incident L33 : un import statique fait tomber toute la page si le
 * module natif manque). S'il est indisponible, le rendu échoue et la publication part avec les
 * photos brutes (repli géré par le service).
 */
async function loadSharp() {
  return (await import("sharp")).default
}

async function cover(input: Buffer, width: number, height: number): Promise<Buffer> {
  const sharp = await loadSharp()
  return sharp(input).rotate().resize(width, height, { fit: "cover", position: "centre" }).toBuffer()
}

export async function renderSideBySide(
  before: Buffer,
  after: Buffer,
  o: { before: string; after: string; color: string | null; drawLabel: LabelRenderer },
): Promise<Buffer> {
  const left = await cover(before, HALF, POST_SIZE.height)
  const right = await cover(after, HALF, POST_SIZE.height)
  const labelLeft = await o.drawLabel({ text: o.before, color: o.color, width: HALF, height: LABEL_HEIGHT, align: "start" })
  const labelRight = await o.drawLabel({ text: o.after, color: o.color, width: HALF, height: LABEL_HEIGHT, align: "start" })
  const x2 = HALF + GAP
  const sharp = await loadSharp()
  return sharp({ create: { width: POST_SIZE.width, height: POST_SIZE.height, channels: 3, background: "#ffffff" } })
    .composite([
      { input: left, left: 0, top: 0 },
      { input: right, left: x2, top: 0 },
      { input: labelLeft, left: 0, top: 0 },
      { input: labelRight, left: x2, top: 0 },
    ])
    .jpeg({ quality: JPEG_QUALITY })
    .toBuffer()
}

export async function renderSwipeCover(
  first: Buffer,
  o: { hint: string; color: string | null; drawLabel: LabelRenderer },
): Promise<Buffer> {
  const base = await cover(first, POST_SIZE.width, POST_SIZE.height)
  const band = await o.drawLabel({ text: o.hint, color: o.color, width: POST_SIZE.width, height: HINT_HEIGHT, align: "center" })
  const sharp = await loadSharp()
  return sharp(base)
    .composite([{ input: band, left: 0, top: POST_SIZE.height - HINT_HEIGHT }])
    .jpeg({ quality: JPEG_QUALITY })
    .toBuffer()
}

/**
 * Chemins finals d'une publication (sans rendu) : stables pour les mêmes photos et le même
 * format, ce qui permet de reconnaître un double envoi. Une seule photo : inchangée.
 */
export function plannedPaths(companyId: number, paths: string[], layout: PostLayout): string[] {
  if (paths.length !== 2) return paths
  const hash = createHash("sha256").update(JSON.stringify([companyId, layout, ...paths])).digest("hex").slice(0, 24)
  const target = `${mediaPrefix(companyId)}rendu-${layout}-${hash}.jpg`
  return layout === "side-by-side" ? [target] : [target, paths[1]]
}

/** Rend et enregistre l'image de la publication ; lève une erreur si une photo n'est pas à l'entreprise. */
export async function renderPostMedia(
  companyId: number,
  paths: string[],
  layout: PostLayout,
  o: { labels: RenderTexts; color: string | null; drawLabel: LabelRenderer; media: MediaStore },
): Promise<string[]> {
  if (!paths.every((p) => isCompanyMediaPath(companyId, p))) throw new Error("foreign_media")
  if (paths.length !== 2) return paths
  const planned = plannedPaths(companyId, paths, layout)
  const target = planned[0]
  if (!isCompanyMediaPath(companyId, target)) throw new Error("bad_target")
  const image =
    layout === "side-by-side"
      ? await renderSideBySide(await o.media.read(paths[0]), await o.media.read(paths[1]), {
          before: o.labels.before,
          after: o.labels.after,
          color: o.color,
          drawLabel: o.drawLabel,
        })
      : await renderSwipeCover(await o.media.read(paths[0]), { hint: o.labels.swipeHint, color: o.color, drawLabel: o.drawLabel })
  await o.media.save(target, image)
  return planned
}

/** Photos en Blob PRIVÉ (lecture et écriture côté serveur seulement). */
export const blobMediaStore: MediaStore = {
  async read(pathname) {
    const result = await get(pathname, { access: "private" })
    if (!result || result.statusCode !== 200 || !result.stream) throw new Error("media_not_found")
    return Buffer.from(await new Response(result.stream).arrayBuffer())
  },
  async save(pathname, data) {
    await put(pathname, data, { access: "private", contentType: "image/jpeg", addRandomSuffix: false, allowOverwrite: true })
  },
}

/** Étiquette dessinée par `next/og` (PNG transparent de la taille demandée). */
export const nextOgLabel: LabelRenderer = async ({ text, color, width, height, align }) => {
  const [{ ImageResponse }, { createElement }] = await Promise.all([import("next/og"), import("react")])
  const root =
    align === "center"
      ? createElement(
          "div",
          {
            style: {
              display: "flex",
              width: "100%",
              height: "100%",
              alignItems: "flex-end",
              justifyContent: "center",
              paddingBottom: 56,
              backgroundImage: "linear-gradient(to bottom, rgba(0,0,0,0), rgba(0,0,0,0.7))",
            },
          },
          createElement("div", { style: { display: "flex", color: "#ffffff", fontSize: 44, fontWeight: 700 } }, text),
        )
      : createElement(
          "div",
          { style: { display: "flex", width: "100%", height: "100%", alignItems: "flex-start", padding: 28 } },
          createElement(
            "div",
            {
              style: {
                display: "flex",
                padding: "8px 22px",
                borderRadius: 999,
                backgroundColor: color ?? "rgba(15,23,42,0.8)",
                color: textOn(color),
                fontSize: 28,
                fontWeight: 700,
                letterSpacing: 4,
              },
            },
            text,
          ),
        )
  const res = new ImageResponse(root, { width, height })
  return Buffer.from(await res.arrayBuffer())
}
