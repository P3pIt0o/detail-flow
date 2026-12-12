import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

/** L160 — jour fermé par le préavis : « Trop proche », « Complet » seulement s'il est vraiment plein. */
const h = vi.hoisted(() => ({
  minNoticeHours: 48,
  bookings: [] as { startTime: string; endTime: string }[],
  days: [] as Record<string, unknown>[],
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/booking/queries", () => ({
  getSettings: async () => ({ maxVehiclesPerDay: 4, bufferMin: 0, slotIntervalMin: 60, minNoticeHours: h.minNoticeHours }),
  getBusinessHours: async () =>
    [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, isOpen: true, openTime: "09:00", closeTime: "12:00", fixedStartTimes: null })),
  getTimeOff: async () => [],
  getActiveBookingsForDate: async () => h.bookings,
  countVehiclesForDate: async () => 0,
}))
vi.mock("@/lib/calendar-sync/store", () => ({ getExternalBusyForDate: async () => ({ fullDay: false, ranges: [] }) }))
vi.mock("@/lib/tenant", () => ({ requireCompanyId: async () => 1 }))
vi.mock("@/lib/admin/admin-company", () => ({ requireAdminCompanyId: async () => 1 }))
vi.mock("@/lib/team/staff", () => ({ getTeamContext: async () => null, loadStaffBusy: async () => [] })) // L94 : mode équipe désactivé
vi.mock("@/lib/db", () => ({ db: { select: () => ({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) }) } }))
vi.mock("swr", () => ({ default: (key: unknown[] | null) => ({ data: key?.[0] === "bv2-availability" ? h.days : undefined }) }))
vi.mock("@/app/(site)/reservation/actions", () => ({
  computeTravelAction: vi.fn(), findFirstAvailableDateAction: vi.fn(), getAdvisedSlotsAction: vi.fn(), getAvailabilityRangeAction: vi.fn(),
}))

import { getAvailability } from "@/lib/booking/availability"
import { getDashboardWeek } from "@/lib/admin/queries"
import { StepDateTime } from "@/components/booking-v2/step-datetime"

beforeEach(() => {
  // Mercredi 9 décembre 2026, 8 h (heure locale).
  vi.useFakeTimers({ now: new Date(2026, 11, 9, 8, 0, 0) })
  h.bookings = []
  h.minNoticeHours = 48
})
afterEach(() => vi.useRealTimers())

describe("L160 — préavis minimum", () => {
  it("jour entièrement avant le préavis : trop proche", async () => {
    expect(await getAvailability("2026-12-10", 60, 1, undefined, 1)).toMatchObject({ available: false, reason: "notice", tooSoon: true })
  })
  it("semaine du tableau de bord : un jour vide sous préavis n'est pas « Complet »", async () => {
    const week = await getDashboardWeek(1)
    expect(week.map((d) => d.state)).toEqual(["past", "past", "open", "open", "open", "open", "open"])
  })
  it("préavis à 0 h : jour fini = « full », jamais « trop proche »", async () => {
    h.minNoticeHours = 0
    vi.setSystemTime(new Date(2026, 11, 9, 13, 0, 0))
    const r = await getAvailability("2026-12-09", 60, 1, undefined, 1)
    expect(r).toMatchObject({ available: false, reason: "full" })
    expect(r.tooSoon).toBeUndefined()
  })
  it("jour réellement plein : « full » sans « trop proche »", async () => {
    h.bookings = [{ startTime: "09:00", endTime: "12:00" }]
    for (const d of ["2026-12-10", "2026-12-20"]) {
      const r = await getAvailability(d, 60, 1, undefined, 1)
      expect(r).toMatchObject({ available: false, reason: "full" })
      expect(r.tooSoon).toBeUndefined()
    }
  })
  it("le préavis s'applique quel que soit le jour de la semaine", async () => {
    // Samedi à 49 h d'un préavis de 96 h : « Sat » est classé après « Wed » en texte.
    h.minNoticeHours = 96
    expect((await getAvailability("2026-12-12", 60, 1, undefined, 1)).available).toBe(false)
    expect((await getAvailability("2026-12-14", 60, 1, undefined, 1)).available).toBe(true)
  })
})

describe("L160 — libellé en ligne", () => {
  it("« Trop proche » et « Réservable à partir du »", () => {
    vi.setSystemTime(new Date(2026, 11, 9, 8, 0, 0))
    h.days = [
      { date: "2026-12-09", available: false, reason: "notice", tooSoon: true, slots: [] },
      { date: "2026-12-10", available: false, reason: "full", slots: [] },
      { date: "2026-12-11", available: true, slots: ["09:00"] },
    ]
    const html = renderToStaticMarkup(
      createElement(StepDateTime, {
        date: null, startTime: null, durationMin: 60, vehicleCount: 1, onSelectSlot: () => {},
        location: { mobile: false, workshop: true, workshopAddress: "" } as never,
        locationType: "workshop", onLocationType: () => {}, address: "", onAddress: () => {}, travel: null, onTravel: () => {},
        roundTrip: false, freeDistanceKm: 0, part: "slots",
      }),
    ).replace(/&#x27;/g, "'")
    expect(html).toContain("Trop proche")
    expect(html).toContain("Complet")
    expect(html).toContain("Réservable à partir du vendredi 11 décembre")
  })
})
