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
  const band = Math.round(height * (height > width * 1.5 ? 0.2 : 0.24))
  ctx.fillStyle = hexToRgba(c.accent, 0.9)
  ctx.fillRect(0, height - band, width, band)

  const pad = Math.round(width * 0.06)
  ctx.fillStyle = "#ffffff"
  ctx.textBaseline = "top"
  const titleSize = Math.round(width * 0.07)
  const lineSize = Math.round(width * 0.045)
  let y = height - band + pad * 0.8
  ctx.font = `700 ${titleSize}px system-ui, sans-serif`
  ctx.fillText(c.title, pad, y, width - pad * 2)
  y += titleSize * 1.25
  ctx.font = `600 ${lineSize}px system-ui, sans-serif`
  ctx.fillText(`dès ${c.price}`, pad, y, width - pad * 2)
  y += lineSize * 1.3
  ctx.font = `400 ${lineSize}px system-ui, sans-serif`
  ctx.fillText(c.zone, pad, y, width - pad * 2)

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
