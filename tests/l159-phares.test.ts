import { describe, expect, it, vi } from "vitest"

const tenant = vi.hoisted(() => ({ key: "cleanyzer" as string | null }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/tenant", () => ({ resolveRequestTenant: async () => ({ id: 1, customSiteKey: tenant.key }) }))
vi.mock("@/lib/booking/queries", () => ({
  getServices: async () => [
    { id: 1, slug: "interieur-eco", name: "Intérieur — Formule Éco", basePriceCents: 5000, durationMin: 60 },
    { id: 2, slug: "canape-2-3-places", name: "Canapé", basePriceCents: 8000, durationMin: 60 },
  ],
  getVehicleTypes: async () => [{ id: 10, name: "Citadine" }],
  getOptions: async () => [
    { id: 100, slug: "renovation-optiques", name: "Phares", priceCents: 6500, durationMin: 30 },
    { id: 101, slug: "ozone", name: "Ozone", priceCents: 4900, durationMin: 0 },
  ],
  getServicePrices: async () => [{ serviceId: 1, vehicleTypeId: 10, priceCents: 5000, durationMin: 60 }],
}))

import { buildQuote } from "@/lib/booking/pricing"
import { applyHeadlightDiscount, headlightDiscountCents, isHeadlightOption, isWashService } from "@/lib/booking/line-discounts"

const settings = { depositType: "none", depositValue: 0 } as never
const sel = (uid: string, serviceId: number, optionIds: number[]) => ({ uid, serviceId, vehicleTypeId: 10, optionIds })

describe("L159 — phares -10 % avec une formule de lavage", () => {
  it("arrondi au centime", () => {
    expect(headlightDiscountCents(6500)).toBe(650)
    expect(headlightDiscountCents(6505)).toBe(651)
    expect(headlightDiscountCents(1)).toBe(0)
  })

  it("repère l'option et la formule de lavage", () => {
    expect(isHeadlightOption({ slug: "renovation-optiques" })).toBe(true)
    expect(isHeadlightOption({ slug: "ozone", name: "Phares" })).toBe(false)
    expect(isWashService({ slug: "exterieur-eco" })).toBe(true)
    expect(isWashService({ slug: "canape-2-3-places" })).toBe(false)
  })

  it("avec formule de lavage : -10 % dans le total serveur", async () => {
    tenant.key = "cleanyzer"
    const q = await buildQuote([sel("a:main", 1, [100])] as never, settings, null)
    expect(q.totalCents).toBe(5000 + 6500 - 650)
    expect(q.lines[0].options[0].priceCents).toBe(5850)
    expect(q.lines[0].options[0].optionName).toContain("−10 %")
  })

  it("sans formule de lavage : plein tarif", async () => {
    tenant.key = "cleanyzer"
    const q = await buildQuote([sel("a:main", 2, [100])] as never, settings, null)
    expect(q.totalCents).toBe(8000 + 6500)
  })

  it("2 véhicules dont un seul avec formule", () => {
    const mk = (uid: string, isWash: boolean) => ({ uid, isWash, options: [{ optionId: 100, optionName: "Phares", priceCents: 6500, isHeadlight: true }] })
    const lines = [mk("a:main", true), mk("b:main", false)]
    expect(applyHeadlightDiscount(lines)).toBe(650)
    expect(lines[1].options[0].priceCents).toBe(6500)
  })

  it("formule en prestation ajoutée du même véhicule : remise appliquée", () => {
    const lines = [
      { uid: "a:main", isWash: false, options: [{ optionId: 100, optionName: "Phares", priceCents: 6500, isHeadlight: true }] },
      { uid: "a:x1", isWash: true, options: [] },
    ]
    expect(applyHeadlightDiscount(lines)).toBe(650)
  })

  it("autre tenant : aucune remise", async () => {
    tenant.key = "spirit-acs"
    const q = await buildQuote([sel("a:main", 1, [100])] as never, settings, null)
    expect(q.totalCents).toBe(5000 + 6500)
    tenant.key = null
    const q2 = await buildQuote([sel("a:main", 1, [100])] as never, settings, null)
    expect(q2.totalCents).toBe(5000 + 6500)
  })
})
