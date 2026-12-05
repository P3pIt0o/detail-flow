// Génère les icônes de la marque DetailFlow (v2) depuis public/brand/detailflow-logo-source.jpg.
// Usage : node scripts/generate-brand-icons.mjs  (hors production ; sorties versionnées dans public/brand/)
import sharp from "sharp"
import path from "node:path"

const dir = path.join(process.cwd(), "public", "brand")
const src = path.join(dir, "detailflow-logo-source.jpg")
const BG = { r: 0, g: 0, b: 0, alpha: 1 }

// Recadrage carré centré (sans déformation), puis redimensionnement.
const square = (size) => sharp(src).resize(size, size, { fit: "cover", position: "centre" }).png()

// Logo réduit centré sur fond noir (maskable : 80 % ; OG : hauteur 90 %).
async function onBlack(w, h, logoSize) {
  const logo = await square(logoSize).toBuffer()
  return sharp({ create: { width: w, height: h, channels: 4, background: BG } })
    .composite([{ input: logo, gravity: "centre" }])
    .png()
}

const out = (name, img) => img.toFile(path.join(dir, name))

for (const s of [192, 512]) await out(`icon-${s}-v2.png`, square(s))
await out("icon-maskable-512-v2.png", await onBlack(512, 512, 410))
await out("apple-touch-180-v2.png", square(180))
for (const s of [16, 32, 48]) await out(`favicon-${s}-v2.png`, square(s))
await out("logo-512-v2.png", square(512))
await out("og-1200x630-v2.png", await onBlack(1200, 630, 567))
console.log("Icônes de marque générées dans public/brand/")
