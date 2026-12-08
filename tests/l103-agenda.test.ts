import { describe, expect, it } from "vitest"
import {
  addDaysIso,
  addMonthsIso,
  countPlanned,
  dayRevenueCents,
  dayTimeline,
  mondayOf,
  plannedLabel,
  slotHref,
  slotsLabel,
  timeChoices,
  zonedNow,
} from "@/lib/admin/agenda"
import { computeAgendaDays, shortestDurationMin, type AgendaSlotsInput } from "@/lib/admin/agenda-slots"
import { buildMyAvailabilityText } from "@/lib/admin/my-availability"
import { readFileSync } from "node:fs"
import path from "node:path"

// Lundi 30 novembre 2026 (dayOfWeek 1).
const MON = "2026-11-30"
const open = (dayOfWeek: number, openTime = "09:00", closeTime = "12:00", fixedStartTimes: string | null = null) => ({
  dayOfWeek,
  isOpen: true,
  openTime,
  closeTime,
  fixedStartTimes,
})

function input(over: Partial<AgendaSlotsInput> = {}): AgendaSlotsInput {
  return {
    dates: [MON],
    durationMin: 60,
    settings: { maxVehiclesPerDay: 4, bufferMin: 0, slotIntervalMin: 60, minNoticeHours: 0 },
    hours: [open(1)],
    timeOff: [],
    bookings: [],
    external: () => ({ fullDay: false, ranges: [] }),
    today: "2026-11-29",
    notice: { date: "2026-11-29", minutes: 600 },
    ...over,
  }
}

describe("L103 — dates de l'agenda (texte AAAA-MM-JJ, sans fuseau)", () => {
  it("jours, lundis, mois voisins", () => {
    expect(addDaysIso("2026-12-31", 1)).toBe("2027-01-01")
    expect(addDaysIso("2026-03-29", 1)).toBe("2026-03-30") // changement d'heure sans effet
    expect(mondayOf("2026-12-06")).toBe(MON) // dimanche → lundi précédent
    expect(mondayOf(MON)).toBe(MON)
    expect(addMonthsIso("2027-01-31", 1)).toBe("2027-02-28")
  })

  it("heure de l'entreprise, pas celle du serveur", () => {
    const now = new Date("2026-11-29T23:30:00Z")
    expect(zonedNow("Europe/Paris", now)).toEqual({ date: "2026-11-30", minutes: 30 })
    expect(zonedNow("fuseau/inconnu", now).date).toBe("2026-11-30") // repli Europe/Paris
  })

  it("libellés et lien du créneau", () => {
    expect(plannedLabel(1)).toBe("1 rendez-vous prévu")
    expect(plannedLabel(3)).toBe("3 rendez-vous prévus")
    expect(slotsLabel(1)).toBe("1 créneau libre")
    expect(slotsLabel(0)).toBe("0 créneau libre")
    expect(slotsLabel(4)).toBe("4 créneaux libres")
    expect(slotHref(MON, "09:00")).toBe("/admin/reservations/nouveau?date=2026-11-30&time=09:00")
  })

  it("totaux du jour : confirmés et terminés seulement, prix enregistrés", () => {
    const rows = [
      { status: "confirmed", totalCents: 5000 },
      { status: "completed", totalCents: 3000 },
      { status: "pending_deposit", totalCents: 9000 },
      { status: "cancelled", totalCents: 7000 },
    ]
    expect(dayRevenueCents(rows)).toBe(8000)
    expect(countPlanned(rows)).toBe(3) // annulé exclu
  })

  it("heures de Nouveau RDV : créneaux libres du jour seulement, plus l'heure déjà choisie", () => {
    expect(timeChoices(["09:00", "13:00", "14:00"], "13:00")).toEqual(["09:00", "13:00", "14:00"])
    expect(timeChoices(["09:00", "14:00"], "10:30")).toEqual(["09:00", "10:30", "14:00"])
    expect(timeChoices([], "")).toEqual([])
  })

  it("frise du jour : RDV et créneaux libres triés par heure", () => {
    const b = { startTime: "10:00", id: 1 }
    const t = dayTimeline([b], ["09:00", "13:00"])
    expect(t.map((e) => e.time)).toEqual(["09:00", "10:00", "13:00"])
    expect(t[1]).toEqual({ kind: "booking", time: "10:00", booking: b })
    expect(t[0]).toEqual({ kind: "free", time: "09:00" })
  })
})

describe("L103 — créneaux libres (mêmes règles que la réservation en ligne)", () => {
  it("horaires du jour, pas global", () => {
    expect(computeAgendaDays(input())[MON]).toEqual({ slots: ["09:00", "10:00", "11:00"] })
  })

  it("jour fermé", () => {
    expect(computeAgendaDays(input({ hours: [] }))[MON]).toEqual({ slots: [], reason: "closed" })
  })

  it("heures de début fixes (L75)", () => {
    const r = computeAgendaDays(input({ hours: [open(1, "08:00", "18:00", "08:00,13:00,17:30")] }))
    expect(r[MON].slots).toEqual(["08:00", "13:00"]) // 17:30 + 60 min dépasse la fermeture
  })

  it("congé journée entière et plage horaire", () => {
    const full = input({ timeOff: [{ startDate: "2026-11-28", endDate: "2026-12-01", startTime: null, endTime: null }] })
    expect(computeAgendaDays(full)[MON]).toEqual({ slots: [], reason: "time_off" })
    const range = input({ timeOff: [{ startDate: MON, endDate: MON, startTime: "10:00", endTime: "11:00" }] })
    expect(computeAgendaDays(range)[MON].slots).toEqual(["09:00", "11:00"])
  })

  it("blocages de la synchro calendrier (L82)", () => {
    const ranges = input({ external: () => ({ fullDay: false, ranges: [{ start: 9 * 60, end: 10 * 60 }] }) })
    expect(computeAgendaDays(ranges)[MON].slots).toEqual(["10:00", "11:00"])
    const full = input({ external: () => ({ fullDay: true, ranges: [] }) })
    expect(computeAgendaDays(full)[MON]).toEqual({ slots: [], reason: "time_off" })
  })

  it("RDV existants (statuts bloquants) avec tampon ; annulés ignorés", () => {
    const r = computeAgendaDays(
      input({
        settings: { maxVehiclesPerDay: 4, bufferMin: 30, slotIntervalMin: 60, minNoticeHours: 0 },
        bookings: [
          { date: MON, startTime: "10:00", endTime: "10:30", status: "confirmed", vehicles: 1 },
          { date: MON, startTime: "09:00", endTime: "12:00", status: "cancelled", vehicles: 1 },
        ],
      }),
    )
    // 09:00 et 10:00 touchent le RDV (tampon 30 min) ; 11:00 commence pile à 10:30 + 30.
    expect(r[MON].slots).toEqual(["11:00"])
  })

  it("capacité journalière : véhicules déjà prévus", () => {
    const bookings = [{ date: MON, startTime: "11:00", endTime: "12:00", status: "pending_deposit", vehicles: 2 }]
    const r = computeAgendaDays(input({ settings: { maxVehiclesPerDay: 2, bufferMin: 0, slotIntervalMin: 60, minNoticeHours: 0 }, bookings }))
    expect(r[MON]).toEqual({ slots: [], reason: "full" })
  })

  it("délai de prévenance et jours passés", () => {
    expect(computeAgendaDays(input({ notice: { date: MON, minutes: 10 * 60 + 15 } }))[MON].slots).toEqual(["11:00"])
    expect(computeAgendaDays(input({ notice: { date: "2026-12-01", minutes: 0 } }))[MON]).toEqual({ slots: [], reason: "full" })
    expect(computeAgendaDays(input({ today: "2026-12-01" }))[MON]).toEqual({ slots: [], reason: "past" })
  })

  it("aucune prestation active : aucun créneau", () => {
    expect(computeAgendaDays(input({ durationMin: 0 }))[MON]).toEqual({ slots: [], reason: "no_duration" })
    expect(shortestDurationMin([])).toBe(0)
    expect(shortestDurationMin([{ durationMin: 0 }, { durationMin: 90 }, { durationMin: 45 }])).toBe(45)
  })

  it("statuts bloquants identiques à ceux du moteur serveur", async () => {
    const { AGENDA_BLOCKING_STATUSES } = await import("@/lib/admin/agenda-slots")
    const src = readFileSync(path.join(process.cwd(), "lib/booking/queries.ts"), "utf8")
    const m = /export const BLOCKING_STATUSES = (\[[^\]]*\])/.exec(src)
    expect(JSON.parse(m![1])).toEqual([...AGENDA_BLOCKING_STATUSES])
  })
})

describe("L103 — « Mes disponibilités » (texte à copier, rien n'est réservé)", () => {
  it("3 prochains jours avec créneaux, sur 14 jours", () => {
    const days = {
      "2026-11-30": { slots: ["09:00", "09:30", "10:00", "14:30"] },
      "2026-12-01": { slots: [] },
      "2026-12-02": { slots: ["13:00"] },
      "2026-12-03": { slots: ["08:00"] },
      "2026-12-04": { slots: ["08:00"] },
    }
    expect(buildMyAvailabilityText(days, MON, 60)).toBe(
      [
        "Voici mes prochaines disponibilités :",
        "- lundi 30 novembre : 9 h ou 10 h",
        "- mercredi 2 décembre : 13 h",
        "- jeudi 3 décembre : 8 h",
      ].join("\n"),
    )
  })

  it("1er du mois, minutes, et aucune disponibilité", () => {
    expect(buildMyAvailabilityText({ "2026-12-01": { slots: ["14:30"] } }, MON, 60)).toBe(
      "Voici mes prochaines disponibilités :\n- mardi 1er décembre : 14 h 30",
    )
    expect(buildMyAvailabilityText({}, MON, 60)).toBeNull()
    // Au-delà de 14 jours : ignoré.
    expect(buildMyAvailabilityText({ "2026-12-14": { slots: ["09:00"] } }, MON, 60)).toBeNull()
  })
})
