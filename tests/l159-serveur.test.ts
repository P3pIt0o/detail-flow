import { describe, expect, it, vi } from "vitest"
import { pickLiveReviews } from "@/components/custom-sites/cleanyzer/google-proof"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/tenant", () => ({ resolveRequestTenant: async () => ({ id: 1, customSiteKey: "cleanyzer" }) }))
vi.mock("@/lib/booking/queries", () => ({
  getCategories: async () => [],
  getServices: async () => [
    { id: 1, slug: "interieur-excellence", name: "Intérieur Excellence", basePriceCents: 11000, durationMin: 120 },
    { id: 2, slug: "exterieur-eco", name: "Extérieur Éco", basePriceCents: 3000, durationMin: 45 },
  ],
  getVehicleTypes: async () => [{ id: 10, name: "Citadine" }, { id: 12, name: "SUV" }],
  getOptions: async () => [],
  getServicePrices: async () => [
    { serviceId: 1, vehicleTypeId: 12, priceCents: 16500, durationMin: 150 },
    { serviceId: 1, vehicleTypeId: 10, priceCents: 11000, durationMin: 120 },
    { serviceId: 2, vehicleTypeId: 10, priceCents: 3000, durationMin: 45 },
  ],
}))

import { buildQuote } from "@/lib/booking/pricing"

const settings = { depositType: "none", depositValue: 0 } as never

describe("L159 — devis serveur", () => {
  it("SUV Intérieur Excellence : 165 € (16500 centimes) côté serveur", async () => {
    const q = await buildQuote([{ uid: "a:main", serviceId: 1, vehicleTypeId: 12, optionIds: [] }] as never, settings, null)
    expect(q.totalCents).toBe(16500)
  })

  it("2 véhicules / 2 formules différentes : total et durée cumulés", async () => {
    const q = await buildQuote(
      [
        { uid: "a:main", serviceId: 1, vehicleTypeId: 12, optionIds: [] },
        { uid: "b:main", serviceId: 2, vehicleTypeId: 10, optionIds: [] },
      ] as never,
      settings,
      null,
    )
    expect(q.lines).toHaveLength(2)
    expect(q.totalCents).toBe(16500 + 3000)
    expect(q.lines.reduce((s, l) => s + l.lineDurationMin, 0)).toBe(150 + 45)
    // Durée totale = base du créneau (fin = début + totalDurationMin dans createBookingAction).
    expect(q.totalDurationMin).toBe(150 + 45)
  })
})

describe("L159 — avis : vie privée", () => {
  it("n'affiche que le prénom ; pas de nombre inventé sans userRatingCount", () => {
    const p = pickLiveReviews({
      rating: 4.8,
      userRatingCount: null,
      googleMapsUri: null,
      reviews: [{ name: "r1", rating: 5, text: "Top", authorName: "Jean Dupont", relativePublishTime: null }],
    })
    expect(p?.reviews[0].author).toBe("Jean")
    expect(p?.reviewCount).toBeNull()
  })
})
