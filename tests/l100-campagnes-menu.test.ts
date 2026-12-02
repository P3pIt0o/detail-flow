import { describe, expect, it } from "vitest"
import { buildPlusGroups } from "@/lib/admin/nav"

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
