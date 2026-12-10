import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it } from "vitest"
import {
  CLICK_DEDUPE_WINDOW_MS,
  resetCampaignClickDedupe,
  shouldCountCampaignClick,
} from "@/lib/ad-campaigns/click-dedupe"

describe("L100 — compteur public : dédoublonnage par IP et par code (30 min)", () => {
  beforeEach(() => resetCampaignClickDedupe())

  it("compte la première ouverture, ignore la répétition dans la fenêtre", () => {
    const t = 1_000_000
    expect(shouldCountCampaignClick(1, "1.2.3.4", "df-abcdefgh", t)).toBe(true)
    expect(shouldCountCampaignClick(1, "1.2.3.4", "df-abcdefgh", t + 1000)).toBe(false)
    expect(shouldCountCampaignClick(1, "1.2.3.4", "df-abcdefgh", t + CLICK_DEDUPE_WINDOW_MS - 1)).toBe(false)
  })

  it("recompte après 30 minutes", () => {
    const t = 1_000_000
    shouldCountCampaignClick(1, "1.2.3.4", "df-abcdefgh", t)
    expect(shouldCountCampaignClick(1, "1.2.3.4", "df-abcdefgh", t + CLICK_DEDUPE_WINDOW_MS)).toBe(true)
  })

  it("une autre IP, un autre code ou un autre tenant compte séparément", () => {
    const t = 1_000_000
    shouldCountCampaignClick(1, "1.2.3.4", "df-abcdefgh", t)
    expect(shouldCountCampaignClick(1, "5.6.7.8", "df-abcdefgh", t)).toBe(true)
    expect(shouldCountCampaignClick(1, "1.2.3.4", "df-zzzzzzzz", t)).toBe(true)
    expect(shouldCountCampaignClick(2, "1.2.3.4", "df-abcdefgh", t)).toBe(true)
  })

  it("refuse un code qui n'est pas du texte", () => {
    expect(shouldCountCampaignClick(1, "1.2.3.4", { a: 1 })).toBe(false)
  })

  it("la route de suivi passe par le dédoublonnage, après le contrôle du prévisualiseur", () => {
    const src = readFileSync("app/api/track/route.ts", "utf8")
    expect(src).toContain("shouldCountCampaignClick(tenant.id")
    expect(src.indexOf("isCurrentTenantPreviewer(tenant.id)")).toBeLessThan(src.indexOf("shouldCountCampaignClick(tenant.id"))
  })
})

describe("L100 — écritures réservées aux propriétaires et administrateurs", () => {
  it("guard() exige OWNER ou ADMIN (un employé est refusé)", () => {
    const src = readFileSync("app/admin/(dashboard)/campagnes/actions.ts", "utf8")
    expect(src).toContain('requireCompanyMember(["OWNER", "ADMIN"])')
    expect(src).not.toMatch(/requireCompanyMember\(\)/)
  })
})
