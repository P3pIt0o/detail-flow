import { describe, expect, it } from "vitest"
import { bookingEstimate, vehicleEstimate, type V2Vehicle } from "@/lib/booking/v2"
import { applyHeadlightDiscount, isHeadlightOption } from "@/lib/booking/line-discounts"

const services = [
  { id: 1, categoryId: 1, name: "Intérieur Excellence", slug: "interieur-excellence", description: null, image: null, basePriceCents: 11000, durationMin: 120 },
  { id: 2, categoryId: 3, name: "Canapé", slug: "textile-canape", description: null, image: null, basePriceCents: 8000, durationMin: 60 },
]
const priceMap = { "1-10": { priceCents: 16500, durationMin: 120 } }
const phares = { id: 7, name: "Rénovation des phares", slug: "renovation-phares", description: null, priceCents: 6000, durationMin: 30 }
const veh = (uid: string, extra: Partial<V2Vehicle> = {}): V2Vehicle => ({ uid, vehicleTypeId: 10, brand: "A", model: "B", optionIds: [7], extraServiceIds: [], ...extra })

describe("L159 — corrections de revue", () => {
  it("l'estimation écran applique -10 % phares avec une formule de lavage (égale au serveur)", () => {
    const ecran = vehicleEstimate(veh("a"), 1, services, [phares], priceMap, true)
    expect(ecran.priceCents).toBe(16500 + 6000 - 600)
    const serveur = [{ uid: "a:main", isWash: true, options: [{ optionId: 7, optionName: "x", priceCents: 6000, isHeadlight: true }] }]
    expect(applyHeadlightDiscount(serveur)).toBe(600)
    expect(serveur[0].options[0].priceCents).toBe(5400)
  })

  it("estimation : plein tarif sans formule de lavage ou sans le thème Cleanyzer", () => {
    expect(vehicleEstimate(veh("a"), 2, services, [phares], priceMap, true).priceCents).toBe(8000 + 6000)
    expect(vehicleEstimate(veh("a"), 1, services, [phares], priceMap).priceCents).toBe(16500 + 6000)
  })

  it("2 véhicules dont un seul avec formule de lavage : une seule remise", () => {
    const vs = [veh("a"), veh("b", { serviceId: 2 })]
    expect(bookingEstimate(vs, 1, services, [phares], priceMap, true).priceCents).toBe(16500 + 6000 - 600 + 8000 + 6000)
  })

  it("SUV = 165 € à l'écran (type 10 → 16500 centimes)", () => {
    expect(vehicleEstimate(veh("a", { optionIds: [] }), 1, services, [], priceMap).priceCents).toBe(16500)
  })

  it("l'option phares est repérée par le slug ou le nom", () => {
    expect(isHeadlightOption({ slug: "autre", name: "Rénovation des phares" })).toBe(true)
    expect(isHeadlightOption({ slug: "renovation-optiques", name: "x" })).toBe(true)
    expect(isHeadlightOption({ slug: "ozone", name: "Ozone" })).toBe(false)
  })
})
