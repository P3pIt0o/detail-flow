import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { buildPlusGroups } from "@/lib/admin/nav"
import { searchSettings } from "@/lib/admin/settings-search"

const hrefs = (adCampaigns?: boolean) =>
  buildPlusGroups({ intent: null, customSiteKey: null, adCampaigns }).flatMap((g) => g.items.map((i) => i.href))

describe("L100 — entrée de menu « Campagnes pub » masquée sans le droit", () => {
  it("sans le droit : absente", () => {
    expect(hrefs(false)).not.toContain("/admin/campagnes")
  })
  it("avec le droit : présente", () => {
    expect(hrefs(true)).toContain("/admin/campagnes")
  })
})

describe("L100 — recherche des réglages et branchement serveur", () => {
  const found = (adCampaigns?: boolean) =>
    searchSettings("campagnes", null, null, adCampaigns).some((r) => r.href === "/admin/campagnes")
  it("recherche : masquée sans le droit, visible avec", () => {
    expect(found(false)).toBe(false)
    expect(found(true)).toBe(true)
  })
  it("layout, Plus et Paramètres lisent le droit côté serveur", () => {
    for (const f of ["layout.tsx", "plus/page.tsx", "parametres/page.tsx"]) {
      const src = readFileSync(join(process.cwd(), "app/admin/(dashboard)", f), "utf8")
      expect(src).toContain("canUseFeature(")
      expect(src).toContain('"ad_campaigns"')
    }
  })
})
