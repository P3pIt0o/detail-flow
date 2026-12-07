import { describe, expect, it } from "vitest"
import { measuredSavingCents } from "@/lib/flow/conso"

/** L153 — économie de produits MESURÉE : consommation réelle avant et après l'alerte, sinon rien. */
const buy = (date: string, ml = 5000) => ({ date, ml, priceCents: 4000 })
const jobs = (date: string, n: number) => ({ date, jobs: n })
const purchases = [buy("2026-10-01"), buy("2026-10-11"), buy("2026-11-01"), buy("2026-11-21")]
// Avant : 5000 ml pour 10 prestations (500). Après : 5000 ml pour 20 prestations (250).
const usages = [jobs("2026-10-05", 10), jobs("2026-11-10", 20)]

describe("L153 — économie mesurée", () => {
  it("baisse réelle × prestations après l'alerte × prix du dernier achat, en centimes", () => {
    // 250 ml × 20 = 5000 ml, au prix d'un bidon de 5000 ml.
    expect(measuredSavingCents(purchases, usages, "2026-10-20")).toBe(4000)
  })
  it("moins de 2 achats d'un côté : rien", () => {
    expect(measuredSavingCents(purchases.slice(1), usages, "2026-10-20")).toBeNull()
    expect(measuredSavingCents(purchases.slice(0, 3), usages, "2026-10-20")).toBeNull()
  })
  it("moins de 5 prestations ou aucune baisse : rien", () => {
    expect(measuredSavingCents(purchases, [jobs("2026-10-05", 10), jobs("2026-11-10", 4)], "2026-10-20")).toBeNull()
    expect(measuredSavingCents(purchases, [jobs("2026-10-05", 20), jobs("2026-11-10", 20)], "2026-10-20")).toBeNull()
  })
})
