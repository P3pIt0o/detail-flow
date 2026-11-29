import { describe, it, expect, beforeEach, vi } from "vitest"

const h = vi.hoisted(() => ({
  tenant: { id: 1 } as { id: number } | null,
  limited: false,
  points: [] as { lat: number; lng: number; time: string }[],
  slots: ["09:00", "10:00", "11:00", "14:00", "15:00", "16:00"],
  coords: { lat: 48.85, lng: 2.3 } as { lat: number; lng: number } | null,
  pointsFor: [] as number[],
}))

vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("@/lib/tenant", () => ({
  resolvePublicRequestTenant: async () => h.tenant,
  resolveRequestTenant: async () => h.tenant,
  tenantAcceptsBookings: () => true,
}))
vi.mock("@/lib/booking/rate-limit", () => ({
  isBookingRateLimited: async () => false,
  isPromoRateLimited: async () => false,
  isSearchRateLimited: async () => h.limited,
  BOOKING_RATE_LIMITED_MESSAGE: "",
}))
vi.mock("@/lib/flow/store", () => ({
  sameDayPoints: async (companyId: number) => {
    h.pointsFor.push(companyId)
    return h.points
  },
}))
vi.mock("@/lib/booking/availability", () => ({
  getAvailability: async (date: string) => ({ date, available: true, slots: h.slots }),
  createAvailabilityContext: () => ({ load: async () => [] }),
  timeToMinutes: () => 0,
  minutesToTime: () => "",
}))
vi.mock("@/lib/booking/travel", () => ({ computeTravel: async () => null, geocodeAddress: async () => h.coords }))

import { getAdvisedSlotsAction } from "@/app/(site)/reservation/actions"

const near = { lat: 48.85, lng: 2.33, time: "13:00" } // ≈ 2,2 km

beforeEach(() => {
  h.tenant = { id: 1 }
  h.limited = false
  h.points = [near]
  h.coords = { lat: 48.85, lng: 2.3 }
  h.pointsFor = []
})

describe("L131 — getAdvisedSlotsAction (public)", () => {
  it("ne renvoie que des heures déjà proposées ce jour-là, 3 au plus", async () => {
    const r = await getAdvisedSlotsAction("1 rue de Paris 75001 Paris", "2026-12-05", 60, 1)
    expect(r).toEqual(["14:00", "11:00", "15:00"])
    for (const s of r) expect(typeof s).toBe("string")
    expect(h.pointsFor).toEqual([1])
  })

  it("limite anti-abus atteinte : rien, et aucune lecture des rendez-vous", async () => {
    h.limited = true
    expect(await getAdvisedSlotsAction("1 rue de Paris 75001 Paris", "2026-12-05", 60, 1)).toEqual([])
    expect(h.pointsFor).toEqual([])
  })

  it("adresse non géocodable, rendez-vous trop loin ou aucun : rien", async () => {
    h.coords = null
    expect(await getAdvisedSlotsAction("adresse inconnue", "2026-12-05", 60, 1)).toEqual([])
    h.coords = { lat: 48.85, lng: 2.3 }
    h.points = [{ lat: 48.85, lng: 2.4, time: "13:00" }]
    expect(await getAdvisedSlotsAction("1 rue de Paris 75001 Paris", "2026-12-05", 60, 1)).toEqual([])
    h.points = []
    expect(await getAdvisedSlotsAction("1 rue de Paris 75001 Paris", "2026-12-05", 60, 1)).toEqual([])
  })

  it("tenant résolu côté serveur uniquement ; sans tenant, rien", async () => {
    h.tenant = { id: 2 }
    await getAdvisedSlotsAction("1 rue de Paris 75001 Paris", "2026-12-05", 60, 1)
    expect(h.pointsFor).toEqual([2])
    h.tenant = null
    expect(await getAdvisedSlotsAction("1 rue de Paris 75001 Paris", "2026-12-05", 60, 1)).toEqual([])
  })

  it("saisies invalides refusées", async () => {
    expect(await getAdvisedSlotsAction("ab", "2026-12-05", 60, 1)).toEqual([])
    expect(await getAdvisedSlotsAction("1 rue de Paris", "05/12/2026", 60, 1)).toEqual([])
    expect(await getAdvisedSlotsAction("1 rue de Paris", "2026-12-05", 0, 1)).toEqual([])
    expect(await getAdvisedSlotsAction("x".repeat(301), "2026-12-05", 60, 1)).toEqual([])
    expect(h.pointsFor).toEqual([])
  })
})
