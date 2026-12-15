import { describe, expect, it } from "vitest"
import {
  DEFAULT_CONTRIBUTION_BP,
  clampContributionBp,
  computeCeramicPrice,
  computeHourlyRate,
  computeTravelFee,
  formatEuroCents,
  parseEuroInput,
} from "@/lib/formation/calculators"

describe("L175 — taux horaire réel", () => {
  const base = { chargesCents: 40_000, revenuCents: 200_000, tauxBp: DEFAULT_CONTRIBUTION_BP, heures: 80 }
  it("applique la formule (charges + revenu × 100 / (100 − taux)) / heures, en centimes entiers", () => {
    const r = computeHourlyRate(base)!
    // 200000 × 10000 / 7880 = 253807,1 → 253807 ; (40000 + 253807) / 80 = 3672,59 → 3673
    expect(r.rateCents).toBe(3673)
    expect(Number.isInteger(r.rateCents)).toBe(true)
  })
  it("affiche aussi le résultat sans cotisations et l'écart", () => {
    const r = computeHourlyRate(base)!
    expect(r.rateWithoutContributionCents).toBe(3000)
    expect(r.gapCents).toBe(r.rateCents - r.rateWithoutContributionCents)
    expect(r.gapCents).toBeGreaterThan(0)
  })
  it("0 heure ou heures négatives → aucun résultat", () => {
    expect(computeHourlyRate({ ...base, heures: 0 })).toBeNull()
    expect(computeHourlyRate({ ...base, heures: -5 })).toBeNull()
    expect(computeHourlyRate({ ...base, heures: Number.NaN })).toBeNull()
    expect(computeHourlyRate({ ...base, heures: 10_000 })).toBeNull()
  })
  it("taux 0 : pas de cotisations, écart nul", () => {
    const r = computeHourlyRate({ ...base, tauxBp: 0 })!
    expect(r.rateCents).toBe(r.rateWithoutContributionCents)
    expect(r.gapCents).toBe(0)
  })
  it("taux ≥ 90 % borné à 90 % (jamais de division par zéro ni de résultat négatif)", () => {
    for (const t of [9000, 9500, 10_000, 20_000, 1e9]) {
      const r = computeHourlyRate({ ...base, tauxBp: t })!
      expect(r.tauxBp).toBe(9000)
      expect(Number.isFinite(r.rateCents)).toBe(true)
      expect(r.rateCents).toBeGreaterThan(0)
    }
    expect(clampContributionBp(-3)).toBe(0)
    expect(clampContributionBp("x")).toBe(0)
  })
  it("montants négatifs, décimaux absurdes ou énormes refusés", () => {
    expect(computeHourlyRate({ ...base, chargesCents: -1 })).toBeNull()
    expect(computeHourlyRate({ ...base, revenuCents: Number.POSITIVE_INFINITY })).toBeNull()
    expect(computeHourlyRate({ ...base, revenuCents: 1e15 })).toBeNull()
  })
  it("arrondi au centime, valeurs extrêmes sans perte", () => {
    const r = computeHourlyRate({ chargesCents: 1, revenuCents: 1, tauxBp: 1, heures: 3 })!
    expect(Number.isInteger(r.rateCents)).toBe(true)
    const big = computeHourlyRate({ chargesCents: 9_999_999_999, revenuCents: 9_999_999_999, tauxBp: 9000, heures: 1 })!
    expect(Number.isSafeInteger(big.rateCents)).toBe(true)
  })
})

describe("L175 — prix d'une céramique", () => {
  it("produit + main-d'œuvre au taux horaire", () => {
    expect(computeCeramicPrice({ productCostCents: 8_000, laborMinutes: 90, hourlyRateCents: 4_000 })).toEqual({
      productCents: 8_000,
      laborCents: 6_000,
      totalCents: 14_000,
    })
  })
  it("zéro minute : seulement le produit ; négatif refusé", () => {
    expect(computeCeramicPrice({ productCostCents: 5_000, laborMinutes: 0, hourlyRateCents: 4_000 })!.totalCents).toBe(5_000)
    expect(computeCeramicPrice({ productCostCents: -1, laborMinutes: 10, hourlyRateCents: 4_000 })).toBeNull()
    expect(computeCeramicPrice({ productCostCents: 1, laborMinutes: -10, hourlyRateCents: 4_000 })).toBeNull()
    expect(computeCeramicPrice({ productCostCents: 1, laborMinutes: 10, hourlyRateCents: -4_000 })).toBeNull()
  })
  it("arrondi au centime", () => {
    const r = computeCeramicPrice({ productCostCents: 0, laborMinutes: 1, hourlyRateCents: 3_333 })!
    expect(Number.isInteger(r.laborCents)).toBe(true)
    expect(r.laborCents).toBe(56)
  })
})

describe("L175 — frais de déplacement", () => {
  const base = { distanceKm: 20, costPerKmCents: 50, freeKm: 10, travelMinutes: 30, hourlyRateCents: 4_000 }
  it("aller-retour au-delà de la zone offerte + temps de trajet", () => {
    expect(computeTravelFee(base)).toEqual({ billedKm: 30, kmCents: 1_500, timeCents: 2_000, totalCents: 3_500 })
  })
  it("distance zéro : zéro frais ; zone offerte supérieure au trajet : pas de kilomètres facturés", () => {
    expect(computeTravelFee({ ...base, distanceKm: 0, travelMinutes: 0 })!.totalCents).toBe(0)
    expect(computeTravelFee({ ...base, freeKm: 100 })!.kmCents).toBe(0)
  })
  it("valeurs négatives refusées", () => {
    expect(computeTravelFee({ ...base, distanceKm: -1 })).toBeNull()
    expect(computeTravelFee({ ...base, costPerKmCents: -1 })).toBeNull()
    expect(computeTravelFee({ ...base, freeKm: -1 })).toBeNull()
    expect(computeTravelFee({ ...base, travelMinutes: -1 })).toBeNull()
  })
})

describe("L175 — saisie et affichage en centimes", () => {
  it("parseEuroInput", () => {
    expect(parseEuroInput("1 250,5")).toBe(125_050)
    expect(parseEuroInput("40")).toBe(4_000)
    expect(parseEuroInput("12.34")).toBe(1_234)
    expect(parseEuroInput("-3")).toBeNull()
    expect(parseEuroInput("abc")).toBeNull()
    expect(parseEuroInput("1,234")).toBeNull()
    expect(parseEuroInput("")).toBeNull()
  })
  it("formatEuroCents", () => {
    expect(formatEuroCents(6250)).toBe("62,50 €")
    expect(formatEuroCents(0)).toBe("0,00 €")
    expect(formatEuroCents(-5)).toBe("-0,05 €")
  })
})
