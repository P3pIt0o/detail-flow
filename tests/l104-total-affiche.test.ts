import { describe, expect, it } from "vitest"
import { createAdminBooking, type AdminBookingDeps } from "@/lib/booking/admin-booking"

const line = { vehicleTypeId: 3, serviceId: 10, optionIds: [], brand: "Audi", model: "A3" }
const base = { client: { id: 7 }, lines: [line], date: "2026-12-14", startTime: "10:00", address: "12 rue des Lilas, 01630 Challex" }

/** Géocodage et RDV du jour modifiables entre l'aperçu et la création. */
function makeDeps(state: { feeCents: number; active: { startTime: string; endTime: string; customerName: string }[] }) {
  const saved: unknown[] = []
  const deps: AdminBookingDeps = {
    findClient: async () => ({ id: 7, name: "Marc", phone: "0612345678", email: null, address: null }),
    findBookingClient: async () => null,
    findDuplicateClient: async () => null,
    canAddClient: async () => true,
    listGabarits: async () => [{ id: 3, name: "Citadine" }],
    location: async () => ({ mobile: true, workshop: false, workshopAddress: null }),
    travel: async (_c, address) => ({ ok: true, address, lat: null, lng: null, distanceKm: 5, billedDistanceKm: 5, feeCents: state.feeCents }),
    quote: async (_c, sel) =>
      ({
        lines: sel.map((s) => ({
          uid: s.uid, serviceId: s.serviceId, serviceName: "Lavage", vehicleTypeId: s.vehicleTypeId, vehicleTypeName: "Citadine",
          priceCents: 8000, durationMin: 60, options: [], lineTotalCents: 8000, lineDurationMin: 60,
        })),
        servicesCents: 8000, optionsCents: 0, subtotalCents: 8000, totalDurationMin: 60,
      }) as never,
    schedule: async () => ({
      hours: [{ dayOfWeek: 1, isOpen: true, openTime: "08:00", closeTime: "18:00" }],
      timeOff: [], active: state.active, bookedCount: 0, bufferMin: 0, maxPerDay: 4,
    }),
    save: async (_c, d) => {
      saved.push(d)
      return { id: 99, reference: "DF-20261214-1234" }
    },
    sendConfirmation: async () => {},
  }
  return { deps, saved }
}

describe("le montant enregistré est celui affiché", () => {
  it("total différent de l'aperçu : rien n'est créé, le nouveau total est renvoyé", async () => {
    const { deps, saved } = makeDeps({ feeCents: 500, active: [] })
    const r = await createAdminBooking(deps, 1, { ...base, expectedTotalCents: 8000 })
    expect(r).toMatchObject({ ok: false, preview: { totalCents: 8500 } })
    expect(saved).toHaveLength(0)
    expect((await createAdminBooking(deps, 1, { ...base, expectedTotalCents: 8500 })).ok).toBe(true)
  })
  it("total affiché absent : refus", async () => {
    const { deps, saved } = makeDeps({ feeCents: 500, active: [] })
    expect((await createAdminBooking(deps, 1, base)).ok).toBe(false)
    expect(saved).toHaveLength(0)
  })
  it("avertissement apparu après la confirmation : à confirmer de nouveau", async () => {
    const state = { feeCents: 500, active: [] as { startTime: string; endTime: string; customerName: string }[] }
    const { deps, saved } = makeDeps(state)
    const night = { ...base, startTime: "17:30", expectedTotalCents: 8500 }
    const first = await createAdminBooking(deps, 1, night)
    if (first.ok) throw new Error("avertissement attendu")
    state.active = [{ startTime: "17:00", endTime: "18:00", customerName: "Zoé" }]
    const confirmed = { ...night, confirmWarnings: true, confirmedWarnings: first.warnings }
    const second = await createAdminBooking(deps, 1, confirmed)
    expect(second.ok).toBe(false)
    expect(saved).toHaveLength(0)
    if (second.ok) throw new Error("refus attendu")
    expect((await createAdminBooking(deps, 1, { ...confirmed, confirmedWarnings: second.warnings })).ok).toBe(true)
  })
})
