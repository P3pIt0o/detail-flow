import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import {
  LAUNCH_HIGHLIGHTS_MAX,
  buildLaunchOfferFromDisplay,
  buildLaunchOfferView,
} from "@/lib/billing/launch-offer"
import { ALL_IN_MONTHLY_PRICE_CENTS, ALL_IN_REGULAR_MONTHLY_PRICE_CENTS, ALL_IN_YEARLY_PRICE_CENTS } from "@/lib/pricing/plans"

describe("L158 — correctifs de relecture", () => {
  it("prix de lancement applicable : la fenêtre est construite", () => {
    const view = buildLaunchOfferFromDisplay({
      monthlyPriceCents: ALL_IN_MONTHLY_PRICE_CENTS,
      yearlyPriceCents: ALL_IN_YEARLY_PRICE_CENTS,
      yearlyAvailable: true,
    })
    expect(view).not.toBeNull()
    expect(view?.monthlyCents).toBe(ALL_IN_MONTHLY_PRICE_CENTS)
  })

  it("ancien abonné payé (prix régulier au Checkout) : aucune fenêtre", () => {
    expect(
      buildLaunchOfferFromDisplay({
        monthlyPriceCents: ALL_IN_REGULAR_MONTHLY_PRICE_CENTS,
        yearlyPriceCents: ALL_IN_YEARLY_PRICE_CENTS,
        yearlyAvailable: true,
      }),
    ).toBeNull()
  })

  it("éligibilité invérifiable (affichage null) : aucune fenêtre", () => {
    expect(buildLaunchOfferFromDisplay(null)).toBeNull()
  })

  it("« Tout est inclus » limité aux points de l'aperçu validé", () => {
    const view = buildLaunchOfferView({
      monthlyCents: ALL_IN_MONTHLY_PRICE_CENTS,
      yearlyCents: ALL_IN_YEARLY_PRICE_CENTS,
      yearlyAvailable: true,
    })
    expect(LAUNCH_HIGHLIGHTS_MAX).toBe(4)
    expect(view.highlights.length).toBeLessThanOrEqual(LAUNCH_HIGHLIGHTS_MAX)
    expect(view.highlights.some((l) => /commission/i.test(l))).toBe(false)
  })

  it("le layout utilise l'éligibilité du Checkout, pas un prix de lancement forcé", () => {
    const src = readFileSync("app/admin/(dashboard)/layout.tsx", "utf8")
    expect(src).toContain("loadAllInOfferDisplay")
    expect(src).toContain("buildLaunchOfferFromDisplay")
    expect(src).not.toMatch(/getAllInOfferDisplay\([^)]*true\)/)
  })
})
