import { describe, expect, it, vi } from "vitest"

/** L152 — les heures annoncées dans le message tiennent compte de la durée de la prestation DU client. */
const m = vi.hoisted(() => ({ compute: vi.fn(), rows: [] as unknown[], timeOff: [] as unknown[], bookings: [] as unknown[] }))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: { execute: async () => ({ rows: m.rows }) } }))
vi.mock("@/lib/admin/queries", () => ({ getBookingsBetween: async () => m.bookings }))
vi.mock("@/lib/booking/queries", () => ({
  getSettings: async () => ({ vacationMode: false, minNoticeHours: 0, maxVehiclesPerDay: 4, bufferMin: 0 }),
  getBusinessHours: async () => [],
  getTimeOff: async () => m.timeOff,
  getServices: async () => [{ durationMin: 30 }],
}))
vi.mock("@/lib/team/staff", () => ({ getTeamContext: async () => null })) // L94 : mode équipe désactivé
vi.mock("@/lib/calendar-sync/store", () => ({ getExternalBusyForDate: async () => ({ fullDay: false, ranges: [{ start: 540, end: 1020 }] }) }))
vi.mock("@/lib/admin/agenda-slots", async (original) => ({ ...(await original<object>()), computeAgendaDays: m.compute, shortestDurationMin: () => 30 }))

import { freeSlotsFor, gapDayWord, loadGapAgenda } from "@/lib/flow/gaps/store"

const now = new Date("2026-12-07T10:00:00Z")

describe("L152 — créneaux du message", () => {
  it("prestation de 4 h : créneaux calculés sur 240 min, pas sur la plus courte du catalogue", async () => {
    m.rows = [{ name: "Rénovation", price: 20000, duration: 240 }]
    m.compute.mockReturnValue({ "2026-12-09": { slots: ["09:00"] } })
    expect(await freeSlotsFor(1, "Europe/Paris", "2026-12-09", now, 3, 10)).toEqual(["09:00"])
    expect(m.compute.mock.calls[0][0].durationMin).toBe(240)
  })

  it("le total du jour vient des horaires : ni agenda externe, ni congé partiel, ni délai de prévenance", async () => {
    const partial = { startDate: "2026-12-09", endDate: "2026-12-09", startTime: "09:00", endTime: "12:00" }
    const full = { startDate: "2026-12-10", endDate: "2026-12-10", startTime: null, endTime: null }
    m.timeOff = [partial, full]
    m.rows = [{ name: "Rénovation", price: 20000, duration: 240 }]
    m.compute.mockReset().mockReturnValue({})
    await freeSlotsFor(1, "Europe/Paris", "2026-12-09", now, 3, 10)
    const total = m.compute.mock.calls[1][0]
    expect(total.timeOff).toEqual([full])
    expect(total.external("2026-12-09")).toEqual({ fullDay: false, ranges: [] })
    expect(total.notice.date < "2026-12-09").toBe(true)
    expect(m.compute.mock.calls[0][0].external("2026-12-09").ranges).toHaveLength(1)
  })

  it("places du jour : capacité moins les véhicules déjà réservés", async () => {
    m.timeOff = []
    m.bookings = [{ date: "2026-12-09", status: "confirmed", vehicles: 3 }]
    m.compute.mockReset().mockReturnValue({ "2026-12-09": { slots: ["09:00", "10:00", "11:00"] } })
    expect((await loadGapAgenda(1, "Europe/Paris", now, "2026-12-09", "2026-12-09")).days[0].places).toBe(1)
    m.bookings = []
  })

  it("jour annoncé : « demain », sinon le jour daté", () => {
    expect(gapDayWord("2026-12-08", "2026-12-07", "Europe/Paris")).toBe("demain")
    expect(gapDayWord("2026-12-15", "2026-12-07", "Europe/Paris")).toBe("mardi 15 décembre")
  })

  it("prestation ou gabarit disparu : aucun créneau annoncé", async () => {
    m.rows = []
    expect(await freeSlotsFor(1, "Europe/Paris", "2026-12-09", now, 3, 10)).toEqual([])
  })
})
