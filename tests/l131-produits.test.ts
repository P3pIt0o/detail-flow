import { describe, it, expect } from "vitest"
import {
  consumeJobs,
  costPerJobCents,
  isLow,
  learnUsagePerJob,
  parseTracking,
  pureMlPerJob,
  remainingJobs,
} from "@/lib/flow/products"

const base = { containerMl: 5000, isConcentrate: true, dilutionParts: 10, usagePerJobMl: 1100, stockMl: 5000, alertJobs: 10 }

describe("L131 — calculs produits", () => {
  it("concentré : prestations restantes = stock × (1+N) / quantité", () => {
    // 5000 ml × 11 / 1100 = 50
    expect(remainingJobs(base)).toBe(50)
    expect(pureMlPerJob(base)).toBe(100)
  })

  it("prêt à l'emploi : la dilution est ignorée", () => {
    const t = { ...base, isConcentrate: false, dilutionParts: 10, usagePerJobMl: 250 }
    expect(remainingJobs(t)).toBe(20)
    expect(pureMlPerJob(t)).toBe(250)
  })

  it.each([5, 10, 20, 50, 100])("dilution 1:%i", (n) => {
    const t = { ...base, dilutionParts: n, usagePerJobMl: 1000, stockMl: 1000 }
    expect(remainingJobs(t)).toBe(1 + n)
    expect(consumeJobs(t, 1)).toBeCloseTo(1000 - 1000 / (1 + n), 6)
  })

  it("1:100 : un décompte retire moins d'un ml sans être perdu par l'arrondi", () => {
    const t = { ...base, dilutionParts: 100, usagePerJobMl: 50, stockMl: 1000 }
    let stock = t.stockMl
    for (let i = 0; i < 10; i++) stock = consumeJobs({ ...t, stockMl: stock }, 1)
    expect(stock).toBeCloseTo(1000 - (10 * 50) / 101, 6)
  })

  it("stock jamais négatif", () => {
    expect(consumeJobs({ ...base, stockMl: 50 }, 3)).toBe(0)
    expect(remainingJobs({ ...base, stockMl: 0 })).toBe(0)
  })

  it("coût par prestation en centimes entiers", () => {
    // 2499 c × 100 ml / 5000 ml = 49,98 → 50
    const c = costPerJobCents(2499, base)
    expect(c).toBe(50)
    expect(Number.isInteger(c)).toBe(true)
    expect(costPerJobCents(0, base)).toBe(0)
    expect(costPerJobCents(1000, { ...base, containerMl: 0 })).toBeNull()
  })

  it("alerte quand il reste moins de N prestations (9 oui, 10 non)", () => {
    const at = (jobs: number) => ({ ...base, isConcentrate: false, usagePerJobMl: 100, stockMl: jobs * 100 })
    expect(isLow(at(9))).toBe(true)
    expect(isLow(at(10))).toBe(false)
  })

  it("apprentissage au rachat : moins de 5 prestations → inchangé", () => {
    expect(learnUsagePerJob({ ...base, jobsSincePurchase: 4, stockMl: 1000 })).toBe(1100)
  })

  it("apprentissage : bidon fini plus tôt → quantité réajustée", () => {
    // 20 prestations × 100 ml pur = 2000 consommés, 1000 restants estimés → ×1,5 exactement
    expect(learnUsagePerJob({ ...base, jobsSincePurchase: 20, stockMl: 1000 })).toBe(1650)
    // 40 prestations = 4000 consommés, 500 restants → ×1,125
    expect(learnUsagePerJob({ ...base, jobsSincePurchase: 40, stockMl: 500 })).toBe(1238)
  })

  it("apprentissage borné à ×1,5", () => {
    expect(learnUsagePerJob({ ...base, jobsSincePurchase: 5, stockMl: 4500 })).toBe(1650)
  })

  it("saisies invalides refusées", () => {
    expect(parseTracking({ containerMl: 0, isConcentrate: false, usagePerJobMl: 100 }).ok).toBe(false)
    expect(parseTracking({ containerMl: 5000, isConcentrate: true, dilutionParts: 0, usagePerJobMl: 100 }).ok).toBe(false)
    expect(parseTracking({ containerMl: 5000, isConcentrate: false, usagePerJobMl: -1 }).ok).toBe(false)
    expect(parseTracking({ containerMl: Number.NaN, isConcentrate: false, usagePerJobMl: 100 }).ok).toBe(false)
    expect(parseTracking({ containerMl: 5000, isConcentrate: false, usagePerJobMl: 100, alertJobs: -3 }).ok).toBe(false)
    const ok = parseTracking({ containerMl: 5000, isConcentrate: true, dilutionParts: 10, usagePerJobMl: 500, serviceIds: [3, 3, "x", 4] })
    expect(ok).toEqual({
      ok: true,
      value: { containerMl: 5000, isConcentrate: true, dilutionParts: 10, usagePerJobMl: 500, alertJobs: 10, serviceIds: [3, 4] },
    })
  })
})
