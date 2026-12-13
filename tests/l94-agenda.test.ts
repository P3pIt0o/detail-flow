import { describe, expect, it } from "vitest"
import { computeAgendaDays, type AgendaSlotsInput } from "@/lib/admin/agenda-slots"

/** L94 — créneaux « + heure » de l'agenda en mode équipe. */
const staff = (id: number) => ({ id, sortOrder: id, hours: [], timeOff: [], serviceIds: [] })
const DATE = "2030-01-07"

const input = (over: Partial<AgendaSlotsInput> = {}): AgendaSlotsInput => ({
  dates: [DATE],
  durationMin: 60,
  settings: { maxVehiclesPerDay: 10, bufferMin: 0, slotIntervalMin: 60, minNoticeHours: 0 },
  hours: [{ dayOfWeek: 1, isOpen: true, openTime: "09:00", closeTime: "12:00" }],
  timeOff: [],
  bookings: [{ date: DATE, startTime: "09:00", endTime: "10:00", status: "confirmed", vehicles: 1, staffId: 1 }],
  external: () => ({ fullDay: false, ranges: [] }),
  today: DATE,
  notice: { date: "2030-01-06", minutes: 0 },
  ...over,
})

describe("L94 — agenda en mode équipe", () => {
  it("sans équipe : le créneau pris disparaît (chemin historique)", () => {
    expect(computeAgendaDays(input())[DATE].slots).toEqual(["10:00", "11:00"])
  })

  it("vue « Tous » : le créneau reste tant qu'un collaborateur est libre", () => {
    expect(computeAgendaDays(input({ team: { staff: [staff(1), staff(2)] } }))[DATE].slots).toEqual(["09:00", "10:00", "11:00"])
  })

  it("filtre d'un collaborateur : ses créneaux à lui", () => {
    expect(computeAgendaDays(input({ team: { staff: [staff(1), staff(2)], only: 1 } }))[DATE].slots).toEqual(["10:00", "11:00"])
  })
})
