import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { BRAND_ASSETS } from "@/lib/brand"
import { siteConfig } from "@/config/site"
import { GET } from "@/app/favicon.ico/route"

const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), "utf8")

describe("L148 métadonnées de la marque", () => {
  it("OG par défaut et OG/Twitter marketing pointent vers le nouveau visuel", () => {
    expect(siteConfig.seo.ogImage).toBe(BRAND_ASSETS.og)
    const layout = read("app/marketing/layout.tsx")
    expect(layout).toContain("BRAND_ASSETS.og")
    expect(layout).not.toContain("/og-image.png")
  })
  it("logo Organization = image carrée v2", () => {
    expect(read("app/marketing/page.tsx")).toContain("BRAND_ASSETS.logo512")
  })
  it("/favicon.ico répond 200 sans connexion avec le favicon 48 v2", async () => {
    const res = await GET(new Request("https://x.test/favicon.ico"))
    expect(res.status).toBe(200)
    const body = Buffer.from(await res.arrayBuffer())
    expect(body.equals(fs.readFileSync(path.join(process.cwd(), "public", BRAND_ASSETS.favicon48)))).toBe(true)
  })
  it("aucune référence résiduelle aux anciens chemins de marque", () => {
    const files = [
      "app/layout.tsx",
      "app/manifest.ts",
      "app/favicon.ico/route.ts",
      "app/marketing/layout.tsx",
      "app/marketing/page.tsx",
      "components/admin/pwa-install-hint.tsx",
      "components/marketing/v4/primitives.tsx",
      "public/sw.js",
    ]
    for (const f of files) expect(read(f), f).not.toMatch(/\/icons\/(icon|apple)|\/icon\.svg|\/og-image\.png/)
  })
})
