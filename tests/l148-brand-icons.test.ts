import { describe, it, expect } from "vitest"
import path from "node:path"
import sharp from "sharp"
import manifest from "@/app/manifest"
import { BRAND_ASSETS } from "@/lib/brand"

const dims = async (url: string) => {
  const m = await sharp(path.join(process.cwd(), "public", url)).metadata()
  return `${m.width}x${m.height}`
}

describe("L148 icônes de la marque", () => {
  it("chaque icône du manifest existe et a la taille annoncée", async () => {
    const icons = manifest().icons ?? []
    expect(icons.length).toBe(3)
    for (const i of icons) expect(await dims(i.src)).toBe(i.sizes)
  })
  it("les icônes du manifest sont celles de la marque v2", () => {
    for (const i of manifest().icons ?? []) expect(i.src.startsWith("/brand/")).toBe(true)
  })
  it("tailles apple, favicons, OG et logo Organization", async () => {
    expect(await dims(BRAND_ASSETS.appleTouch180)).toBe("180x180")
    expect(await dims(BRAND_ASSETS.favicon16)).toBe("16x16")
    expect(await dims(BRAND_ASSETS.favicon32)).toBe("32x32")
    expect(await dims(BRAND_ASSETS.favicon48)).toBe("48x48")
    expect(await dims(BRAND_ASSETS.og)).toBe("1200x630")
    const [w, h] = (await dims(BRAND_ASSETS.logo512)).split("x").map(Number)
    expect(w).toBe(h)
    expect(w).toBeGreaterThanOrEqual(112)
  })
})
