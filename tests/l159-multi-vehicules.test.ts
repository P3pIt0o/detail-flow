import { describe, expect, it } from "vitest"
import {
  bookingEstimate,
  fromVehicleSelections,
  isV2VehicleComplete,
  selectStepOneService,
  toSelectionsPayload,
  toVehicleSelections,
  vehicleMainService,
  withVehicleService,
  type V2Vehicle,
} from "@/lib/booking/v2"

const services = [
  { id: 1, categoryId: 1, name: "Intérieur Éco", slug: "interieur-eco", description: null, image: null, basePriceCents: 5000, durationMin: 90 },
  { id: 2, categoryId: 2, name: "Extérieur Éco", slug: "exterieur-eco", description: null, image: null, basePriceCents: 3000, durationMin: 60 },
]
const priceMap = {
  "1-10": { priceCents: 5000, durationMin: 90 },
  "2-11": { priceCents: 4000, durationMin: 60 },
}
const veh = (uid: string, typeId: number, extra: Partial<V2Vehicle> = {}): V2Vehicle => ({ uid, vehicleTypeId: typeId, brand: "A", model: "B", optionIds: [], extraServiceIds: [], ...extra })

describe("L159 — une formule différente par véhicule", () => {
  it("2 véhicules / 2 formules : sélections serveur, total et durée justes", () => {
    const vs = [veh("a", 10), veh("b", 11, { serviceId: 2 })]
    const payload = toSelectionsPayload(vs, 1)
    expect(payload.map((p) => [p.uid, p.serviceId, p.vehicleTypeId])).toEqual([["a:main", 1, 10], ["b:main", 2, 11]])
    expect(bookingEstimate(vs, 1, services, [], priceMap)).toEqual({ priceCents: 9000, durationMin: 150 })
  })

  it("sans formule propre : comportement historique (même formule pour tous)", () => {
    const vs = [veh("a", 10), veh("b", 10)]
    expect(toSelectionsPayload(vs, 1).map((p) => p.serviceId)).toEqual([1, 1])
    expect(bookingEstimate(vs, 1, services, [], priceMap).priceCents).toBe(10000)
    expect(toSelectionsPayload(vs, null)).toEqual([])
    expect(vehicleMainService(vs[0], 1)).toBe(1)
  })

  it("changer la formule d'un véhicule ne crée pas de doublon avec ses prestations ajoutées", () => {
    const v = withVehicleService(veh("a", 10, { extraServiceIds: [2] }), 2)
    expect(v.extraServiceIds).toEqual([])
    expect(v.serviceId).toBe(2)
  })

  it("retour à l'étape 1 : toucher Éco redonne Éco au véhicule 1 sans changer le véhicule 2", () => {
    // Éco à l'étape 1, puis le véhicule 1 passé sur la formule 2 à l'étape 2.
    const vs = [veh("a", 10, { serviceId: 2 }), veh("b", 11, { serviceId: 2 })]
    const next = selectStepOneService(vs, 1, 1)
    expect(next.serviceId).toBe(1)
    expect(toSelectionsPayload(next.vehicles, next.serviceId).map((p) => p.serviceId)).toEqual([1, 2])
  })

  it("retour à l'étape 1 : les véhicules sur la formule commune ne bougent pas avec le véhicule 1", () => {
    const next = selectStepOneService([veh("a", 10), veh("b", 11)], 1, 2)
    expect(toSelectionsPayload(next.vehicles, next.serviceId).map((p) => p.serviceId)).toEqual([2, 1])
  })

  it("premier choix à l'étape 1 : formule commune ; la formule n'est jamais aussi « ajoutée »", () => {
    const next = selectStepOneService([veh("a", 10, { extraServiceIds: [2] })], null, 2)
    expect(next.serviceId).toBe(2)
    expect(next.vehicles[0].serviceId).toBeUndefined()
    expect(next.vehicles[0].extraServiceIds).toEqual([])
  })

  it("brouillon : la formule propre est restaurée, sinon rien n'est ajouté", () => {
    const vs = [veh("a", 10), veh("b", 11, { serviceId: 2 })]
    const back = fromVehicleSelections(toVehicleSelections(vs, 1))
    expect(back.serviceId).toBe(1)
    expect(back.vehicles[0].serviceId).toBeUndefined()
    expect(back.vehicles[1].serviceId).toBe(2)
    expect(isV2VehicleComplete(back.vehicles[1], 1)).toBe(true)
  })
})
