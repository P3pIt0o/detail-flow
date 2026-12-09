import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/booking/queries", () => ({
  getServices: async () => [
    { id: 1, slug: "interieur-eco", name: "Intérieur — Formule Éco", basePriceCents: 5000, durationMin: 60 },
    { id: 2, slug: "canape-2-3-places", name: "Canapé", basePriceCents: 8000, durationMin: 60 },
  ],
  getCategories: async () => [],
  getVehicleTypes: async () => [{ id: 10, name: "Citadine" }],
  getOptions: async () => [
    { id: 100, slug: "renovation-optiques", name: "Phares", priceCents: 6500, durationMin: 30 },
    { id: 101, slug: "ozone", name: "Ozone", priceCents: 4900, durationMin: 0 },
  ],
  getServicePrices: async () => [{ serviceId: 1, vehicleTypeId: 10, priceCents: 5000, durationMin: 60 }],
}))

import { buildQuote } from "@/lib/booking/pricing"
import { applyHeadlightDiscount, headlightDiscountCents, isHeadlightOption, isWashService } from "@/lib/booking/line-discounts"

import { bookingEstimate, toSelectionsPayload } from "@/lib/booking/v2"

const CLZ = { customSiteKey: "cleanyzer" }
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
    expect(isHeadlightOption({ slug: "ozone", name: "Ozone" })).toBe(false)
    expect(isWashService({ slug: "exterieur-eco" })).toBe(true)
    expect(isWashService({ slug: "canape-2-3-places" })).toBe(false)
  })

  it("avec formule de lavage : -10 % dans le total serveur", async () => {
    const q = await buildQuote([sel("a:main", 1, [100])] as never, settings, null, null, CLZ)
    expect(q.totalCents).toBe(5000 + 6500 - 650)
    expect(q.lines[0].options[0].priceCents).toBe(5850)
    expect(q.lines[0].options[0].optionName).toContain("−10 %")
  })

  it("sans formule de lavage : plein tarif", async () => {
    const q = await buildQuote([sel("a:main", 2, [100])] as never, settings, null, null, CLZ)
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
    const q = await buildQuote([sel("a:main", 1, [100])] as never, settings, null, null, { customSiteKey: "spirit-acs" })
    expect(q.totalCents).toBe(5000 + 6500)
    const q2 = await buildQuote([sel("a:main", 1, [100])] as never, settings, null, null, { customSiteKey: null })
    expect(q2.totalCents).toBe(5000 + 6500)
  })

  it("tenant non fourni avec l'option phares : la réservation échoue (pas d'autre montant que l'écran)", async () => {
    await expect(buildQuote([sel("a:main", 1, [100])] as never, settings, null)).rejects.toThrow(/entreprise non fournie/)
    await expect(buildQuote([sel("a:main", 1, [100])] as never, settings, null, null, null)).rejects.toThrow()
    // Sans option phares, aucun tenant n'est requis.
    const q = await buildQuote([sel("a:main", 1, [101])] as never, settings, null)
    expect(q.totalCents).toBe(5000 + 4900)
  })

  it("tous les appelants de buildQuote (public, admin nouveau, admin modification) passent le tenant", () => {
    for (const f of ["app/(site)/reservation/actions.ts", "app/admin/(dashboard)/reservations/[id]/actions.ts", "app/admin/(dashboard)/reservations/nouveau/actions.ts"]) {
      const calls = readFileSync(f, "utf8").match(/await buildQuote\([^\n]*\)|=> buildQuote\([^\n]*\)/g) ?? []
      expect(calls.length, f).toBeGreaterThan(0)
      for (const c of calls) expect(c, `${f} : ${c}`).toMatch(/, null, tenant\)/)
    }
  })

  it("la migration vérifie les options attendues et n'utilise aucun ILIKE", () => {
    const sql = readFileSync("scripts/cleanyzer-retours-tom-migration.sql", "utf8")
    expect(sql).not.toMatch(/ILIKE/i)
    expect(sql).toMatch(/option phares absente ou en double/)
    expect(sql).toMatch(/row_number\(\)/)
  })

  it("écran et serveur donnent le même total (1 et 2 véhicules)", async () => {
    const services = [
      { id: 1, categoryId: 1, slug: "interieur-eco", name: "Intérieur Éco", description: null, image: null, basePriceCents: 5000, durationMin: 60 },
      { id: 2, categoryId: 3, slug: "canape-2-3-places", name: "Canapé", description: null, image: null, basePriceCents: 8000, durationMin: 60 },
    ]
    const options = [{ id: 100, slug: "renovation-optiques", name: "Phares", priceCents: 6500, durationMin: 30 }] as never
    const priceMap = { "1-10": { priceCents: 5000, durationMin: 60 }, "2-10": { priceCents: 8000, durationMin: 60 } }
    const v = (uid: string, serviceId: number) => ({ uid, vehicleTypeId: 10, brand: "A", model: "B", optionIds: [100], extraServiceIds: [], serviceId })
    const vs = [v("a", 1), v("b", 2)]
    const screen = bookingEstimate(vs, 1, services as never, options, priceMap, true)
    const q = await buildQuote(toSelectionsPayload(vs, 1) as never, settings, null, null, CLZ)
    expect(screen.priceCents).toBe(q.totalCents)
    expect(q.totalCents).toBe(5000 + 6500 - 650 + 8000 + 6500)
  })
})

describe("L159 — remise phares : portée écran = portée serveur (widget compris)", () => {
  it("la page décide sur la clé de site seule, pas sur le mode embed", () => {
    const page = readFileSync("app/(site)/reservation/page.tsx", "utf8")
    expect(page).toContain("headlightDiscount={hasLineDiscounts(requestTenant?.customSiteKey)}")
    const wizard = readFileSync("components/booking-v2/booking-v2.tsx", "utf8")
    expect(wizard).toContain("priceMap, !!props.headlightDiscount)")
  })
})
