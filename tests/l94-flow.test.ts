import { beforeEach, describe, expect, it, vi } from "vitest"

/** L94 — les heures libres que Flow annonce tiennent compte de l'équipe (absences, occupation, compétences). */
const m = vi.hoisted(() => ({
  team: null as unknown,
  bookings: [] as unknown[],
  scope: undefined as unknown,
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: { execute: async () => ({ rows: [{ name: "Lavage", price: 5000, duration: 60 }] }) } }))
vi.mock("@/lib/admin/queries", () => ({
  getBookingsBetween: async (_a: string, _b: string, _c: number, scope: unknown) => ((m.scope = scope), m.bookings),
}))
vi.mock("@/lib/booking/queries", () => ({
  getSettings: async () => ({ vacationMode: false, minNoticeHours: 0, maxVehiclesPerDay: 9, bufferMin: 0, slotIntervalMin: 60 }),
  getBusinessHours: async () => [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, isOpen: true, openTime: "09:00", closeTime: "11:00" })),
  getTimeOff: async () => [],
  getServices: async () => [{ durationMin: 60 }],
}))
vi.mock("@/lib/calendar-sync/store", () => ({ getExternalBusyForDate: async () => ({ fullDay: false, ranges: [] }) }))
vi.mock("@/lib/team/staff", () => ({ getTeamContext: async () => m.team }))

import { nextSlots } from "@/lib/flow/engine/rhythm"
import { freeSlotsFor, loadGapAgenda } from "@/lib/flow/gaps/store"

const DATE = "2026-12-09"
const now = new Date("2026-12-07T10:00:00Z")
const staff = (id: number, over: Record<string, unknown> = {}) => ({ id, sortOrder: id, hours: [], timeOff: [], serviceIds: [], ...over })
const leave = { startDate: DATE, endDate: DATE, startTime: null, endTime: null }
const rdv = (staffId: number) => ({ date: DATE, startTime: "09:00", endTime: "10:00", status: "confirmed", vehicles: 1, staffId })
const slots = () => freeSlotsFor(1, "Europe/Paris", DATE, now, 3, 10)

beforeEach(() => Object.assign(m, { team: null, bookings: [], scope: undefined }))

describe("L94 — créneaux libres de Flow en mode équipe", () => {
  it("sans équipe : un rendez-vous prend l'heure, aucune attribution lue", async () => {
    m.bookings = [rdv(1)]
    expect(await slots()).toEqual(["10:00"])
    expect(m.scope).toBeUndefined()
  })

  it("seul collaborateur absent : aucune heure annoncée, jour non creux", async () => {
    m.team = [staff(1, { timeOff: [leave] })]
    expect(await slots()).toEqual([])
    expect((await loadGapAgenda(1, "Europe/Paris", now, DATE, DATE)).days[0]).toMatchObject({ free: 0, total: 0 })
  })

  it("deux collaborateurs, l'un pris : l'heure reste libre", async () => {
    m.team = [staff(1), staff(2)]
    m.bookings = [rdv(1)]
    expect(await slots()).toEqual(["09:00", "10:00"])
    expect(m.scope).toEqual({ staffId: null })
  })

  it("prestation hors compétence : aucune heure annoncée", async () => {
    m.team = [staff(1, { serviceIds: [4] })]
    expect(await slots()).toEqual([])
    m.team = [staff(1, { serviceIds: [3] })]
    expect(await slots()).toEqual(["09:00", "10:00"])
  })

  it("relance d'entretien : la prestation du client compte pour la compétence", async () => {
    const next = () => nextSlots(1, "Europe/Paris", now, 3, 10)
    m.team = [staff(1, { serviceIds: [4] })]
    expect(await next()).toBeNull()
    m.team = [staff(1, { serviceIds: [3] })]
    expect(await next()).toMatchObject({ date: "2026-12-08", times: ["09:00", "10:00"] })
  })
})
