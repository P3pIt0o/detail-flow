/**
 * L100 — D9 : visuels dessinés DANS LE NAVIGATEUR (canvas), téléchargés,
 * jamais envoyés ni stockés. Photo en plein cadre, bandeau aux couleurs de la
 * page avec la prestation, le prix « dès » et la zone.
 */

export type VisualContent = { title: string; price: string; zone: string; accent: string }

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = "anonymous"
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error("image"))
    img.src = url
  })
}

function hexToRgba(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

type Measure = (text: string, font: string) => number

/** Renvoi à la ligne mot par mot (un mot trop long est coupé), avec « … » au-delà de `maxLines`. */
function wrap(measure: Measure, text: string, font: string, maxWidth: number, maxLines: number): string[] {
  const fits = (s: string) => measure(s, font) <= maxWidth
  const lines: string[] = []
  let line = ""
  for (let word of text.split(/\s+/).filter(Boolean)) {
    const joined = line ? `${line} ${word}` : word
    if (fits(joined)) {
      line = joined
      continue
    }
    if (line) lines.push(line)
    while (word.length > 1 && !fits(word)) {
      let n = word.length - 1
      while (n > 1 && !fits(word.slice(0, n))) n--
      lines.push(word.slice(0, n))
      word = word.slice(n)
    }
    line = word
  }
  if (line) lines.push(line)
  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines)
  let last = kept[maxLines - 1]
  while (last && !fits(`${last}…`)) last = last.slice(0, -1)
  kept[maxLines - 1] = `${last}…`
  return kept
}

/**
 * Mise en page du bandeau, identique à l'aperçu : « dès X · zone » sur une ligne
 * en 4:5, sur deux lignes en 9:16. Le bandeau grandit avec le texte.
 */
export function layoutVisual(measure: Measure, width: number, height: number, c: VisualContent) {
  const story = height > width * 1.5
  const pad = Math.round(width * 0.06)
  const maxWidth = width - pad * 2
  const titleSize = Math.round(width * 0.07)
  const lineSize = Math.round(width * 0.045)
  const blocks: [text: string, weight: number, size: number, maxLines: number][] = [
    [c.title, 700, titleSize, 2],
    ...(story
      ? ([
          [`dès ${c.price}`, 600, lineSize, 1],
          [c.zone, 400, lineSize, 4],
        ] as [string, number, number, number][])
      : ([[`dès ${c.price} · ${c.zone}`, 500, lineSize, 4]] as [string, number, number, number][])),
  ]
  let offset = 0
  const rows = blocks.flatMap(([text, weight, size, maxLines]) => {
    const font = `${weight} ${size}px system-ui, sans-serif`
    return wrap(measure, text, font, maxWidth, maxLines).map((t) => {
      const row = { text: t, font, offset }
      offset += Math.round(size * 1.3)
      return row
    })
  })
  const band = Math.max(Math.round(height * (story ? 0.2 : 0.24)), offset + Math.round(pad * 1.6))
  const top = height - band + Math.round(pad * 0.8)
  return { band, pad, maxWidth, lines: rows.map((r) => ({ text: r.text, font: r.font, y: top + r.offset })) }
}

/** Dessine un visuel et renvoie un Blob PNG. */
export async function drawVisual(photoUrl: string, width: number, height: number, c: VisualContent): Promise<Blob> {
  const img = await loadImage(photoUrl)
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("canvas")

  // Photo recadrée pour couvrir tout le format.
  const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight)
  const w = img.naturalWidth * scale
  const h = img.naturalHeight * scale
  ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h)

  // Bandeau bas aux couleurs de la page.
  const layout = layoutVisual(
    (text, font) => {
      ctx.font = font
      return ctx.measureText(text).width
    },
    width,
    height,
    c,
  )
  ctx.fillStyle = hexToRgba(c.accent, 0.9)
  ctx.fillRect(0, height - layout.band, width, layout.band)

  ctx.fillStyle = "#ffffff"
  ctx.textBaseline = "top"
  for (const line of layout.lines) {
    ctx.font = line.font
    ctx.fillText(line.text, layout.pad, line.y)
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("blob"))), "image/png")
  })
}

/** Déclenche le téléchargement d'un Blob, sans le conserver. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
