import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/app/(site)/reservation/actions", () => ({ getAvailabilityAction: vi.fn(), findFirstAvailableDateAction: vi.fn() }))

import { dedupeVehicles, vehiclesWithVisits, type KnownVehicle, type VehicleIdentity } from "@/lib/admin/client-crm"
import { bookableFromLine } from "@/components/booking/step-datetime"

/** L160 — corrections après relecture. */
const car = (over: Partial<KnownVehicle>): KnownVehicle => ({ type: null, brand: null, model: null, plate: null, lastDate: null, ...over })
const visit = (bookingId: number, day: string, vehicle: VehicleIdentity, status = "completed", note = "") => ({
  vehicle,
  status,
  visit: { bookingId, day, note, photos: [] as string[] },
})

describe("L160 — regroupement des véhicules", () => {
  it("type et espaces ignorés quand la marque ou le modèle est connu", () => {
    const out = dedupeVehicles([car({ brand: "Range Rover", model: "SV", type: "SUV" }), car({ brand: "Rangerover", model: "sv", type: "4x4" })])
    expect(out).toHaveLength(1)
  })
  it("sans marque ni modèle, le type distingue", () => {
    expect(dedupeVehicles([car({ type: "SUV" }), car({ type: "Citadine" })])).toHaveLength(2)
  })
  it("une entrée sans plaque rejoint le seul véhicule immatriculé de même marque et modèle", () => {
    const plated = car({ brand: "Range Rover", model: "SV", plate: "AB-123-CD", lastDate: "2026-09-03" })
    const bare = car({ brand: "range rover", model: "SV", lastDate: "2026-11-12" })
    for (const list of [[plated, bare], [bare, plated]]) {
      const out = dedupeVehicles(list)
      expect(out).toHaveLength(1)
      expect(out[0]).toMatchObject({ plate: "AB-123-CD", lastDate: "2026-11-12" })
    }
  })
  it("deux plaques de même modèle : l'entrée sans plaque reste à part", () => {
    const m = { brand: "VW", model: "Golf" }
    expect(dedupeVehicles([car({ ...m, plate: "AA-111-AA" }), car({ ...m, plate: "BB-222-BB" }), car(m)])).toHaveLength(3)
  })
  it("marque et modèle ne sont jamais mélangés entre deux saisies", () => {
    const out = dedupeVehicles([car({ brand: "Range Rover SV" }), car({ brand: "Range Rover", model: "SV" })])
    expect(`${out[0].brand ?? ""} ${out[0].model ?? ""}`.trim()).toBe("Range Rover SV")
  })
})

describe("L160 — historique par véhicule", () => {
  const plated: VehicleIdentity = { type: "SUV", brand: "Range Rover", model: "SV", plate: "AB-123-CD" }
  const bare: VehicleIdentity = { type: "4x4", brand: "Rangerover", model: "SV", plate: null }
  const other: VehicleIdentity = { type: null, brand: "Renault", model: "Clio", plate: null }
  const sources = [
    visit(1, "2026-03-01", plated),
    visit(2, "2026-11-12", bare),
    visit(2, "2026-11-12", bare),
    visit(3, "2026-12-01", plated, "cancelled", "annulée"),
    visit(4, "2026-12-02", plated, "confirmed"),
    visit(5, "2026-06-01", plated, "confirmed", "rayure"),
    visit(6, "2026-05-01", other),
  ]
  const out = vehiclesWithVisits(sources.map((s) => car(s.vehicle)), sources)
  const ids = (brand: string) => out.find((v) => v.brand === brand)?.visits.map((v) => v.bookingId)

  it("visites rattachées au bon véhicule, récente d'abord, une fois chacune", () => {
    expect(out).toHaveLength(2)
    expect(ids("Range Rover")).toEqual([2, 5, 1])
    expect(ids("Renault")).toEqual([6])
  })
})

describe("L160 — ancien parcours : « Réservable à partir du »", () => {
  it("jour trop proche : première date disponible annoncée", async () => {
    expect(await bookableFromLine(true, async () => "2026-12-11")).toBe("Réservable à partir du vendredi 11 décembre")
  })
  it("rien hors préavis, sans date trouvée, ou si la recherche est refusée", async () => {
    const find = vi.fn(async () => "2026-12-11")
    expect(await bookableFromLine(undefined, find)).toBeNull()
    expect(find).not.toHaveBeenCalled()
    expect(await bookableFromLine(true, async () => null)).toBeNull()
    expect(await bookableFromLine(true, async () => ({ rateLimited: true }))).toBeNull()
    expect(await bookableFromLine(true, async () => Promise.reject(new Error("réseau")))).toBeNull()
  })
})
