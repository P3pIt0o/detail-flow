import { describe, expect, it } from "vitest"
import { buildClientVehicles, vehicleKeyOf, weeksAgoLabel, type PastItemRow } from "@/lib/admin/last-service"
import { buildDayAgenda, dayAgendaCity, isValidIsoDate } from "@/lib/admin/day-agenda"
import { buildMapsDirectionsUrl } from "@/lib/notifications/maps"
import { toTelHref } from "@/lib/phone"

const row = (o: Partial<PastItemRow>): PastItemRow => ({
  bookingId: 1, date: "2026-11-01", status: "completed", customerEmail: "m@x.fr", customerPhone: "06 12 34 56 78",
  serviceId: 10, serviceName: "Lavage", vehicleTypeId: 3, brand: "Audi", model: "A3", plate: "AB-123-CD", ...o,
})
const client = { email: "m@x.fr", phone: "0612345678" }
const active = new Set([10, 11])

describe("dernière prestation", () => {
  it("la visite terminée la plus récente", () => {
    const v = buildClientVehicles(client, [row({ bookingId: 1, date: "2026-09-01", serviceId: 10 }), row({ bookingId: 2, date: "2026-11-20", serviceId: 11, serviceName: "Polish" })], active, "2026-12-09")
    expect(v).toHaveLength(1)
    expect(v[0].last).toMatchObject({ serviceId: 11, label: "il y a 2 semaines" })
  })
  it("annulée ou à venir ignorée", () => {
    const v = buildClientVehicles(client, [row({ bookingId: 3, date: "2026-12-01", status: "cancelled", serviceId: 11 }), row({ bookingId: 2, date: "2026-12-20", status: "confirmed", serviceId: 11 })], active, "2026-12-09")
    expect(v[0]?.last ?? null).toBeNull()
  })
  it("prestation désactivée : rien n'est affiché (pas d'ancienne prestation de repli)", () => {
    const v = buildClientVehicles(client, [row({ bookingId: 1, date: "2026-08-01", serviceId: 10 }), row({ bookingId: 2, date: "2026-11-01", serviceId: 99 })], active, "2026-12-09")
    expect(v[0].last).toBeNull()
  })
  it("autre client ou autre e-mail : jamais mélangé", () => {
    expect(buildClientVehicles(client, [row({ customerEmail: "autre@x.fr" })], active, "2026-12-09")).toEqual([])
    expect(buildClientVehicles({ email: null, phone: null }, [row({})], active, "2026-12-09")).toEqual([])
  })
  it("0, 1 et N semaines", () => {
    expect(weeksAgoLabel(0)).toBe("cette semaine")
    expect(weeksAgoLabel(6)).toBe("cette semaine")
    expect(weeksAgoLabel(7)).toBe("il y a 1 semaine")
    expect(weeksAgoLabel(35)).toBe("il y a 5 semaines")
    expect(weeksAgoLabel(-3)).toBe("cette semaine")
  })
  it("clé véhicule : plaque normalisée, sinon marque + modèle", () => {
    expect(vehicleKeyOf({ plate: "ab 123 cd" })).toBe(vehicleKeyOf({ plate: "AB-123-CD" }))
    expect(vehicleKeyOf({ brand: "Audi", model: "A3" })).not.toBe(vehicleKeyOf({ brand: "Audi", model: "A4" }))
    expect(vehicleKeyOf({})).toBeNull()
  })
})

describe("RDV déjà prévus ce jour-là", () => {
  it("journée vide", () => expect(buildDayAgenda([])).toEqual([]))
  it("annulés exclus, tri par heure, plusieurs véhicules", () => {
    const l = buildDayAgenda([
      { startTime: "14:00", endTime: "15:00", status: "confirmed", vehicleLabel: "BMW Série 1", address: "3 rue X, 01630 Challex", customerName: " Léa P. " },
      { startTime: "09:00", endTime: "10:00", status: "cancelled", vehicleLabel: "Fiat", address: null },
      { startTime: "09:00", endTime: "11:00", status: "completed", vehicleLabel: "Audi A3, Kia Rio", address: null },
    ])
    expect(l.map((x) => x.startTime)).toEqual(["09:00", "14:00"])
    expect(l[0].vehicles).toBe("Audi A3, Kia Rio")
    expect(l[1].city).toBe("Challex")
    expect(l[1].customerName).toBe("Léa P.")
    expect(l[0].customerName).toBeNull()
  })
  it("adresse sans commune : omise", () => {
    expect(dayAgendaCity("3 rue X")).toBeNull()
    expect(dayAgendaCity("01630")).toBeNull()
    expect(dayAgendaCity(null)).toBeNull()
  })
  it("date invalide refusée", () => {
    expect(isValidIsoDate("2026-02-30")).toBe(false)
    expect(isValidIsoDate("demain")).toBe(false)
    expect(isValidIsoDate("2026-12-14")).toBe(true)
  })
})

describe("liens de contact", () => {
  it("tel avec espaces, absent", () => {
    expect(toTelHref("06 12 34 56 78")).toMatch(/^tel:\+?33/)
    expect(toTelHref("")).toBeNull()
    expect(toTelHref(null)).toBeNull()
  })
  it("itinéraire : adresse complète seulement", () => {
    expect(buildMapsDirectionsUrl("12 rue des Lilas, 01630 Challex")).toContain("destination=")
    expect(buildMapsDirectionsUrl("Challex")).toBeNull()
    expect(buildMapsDirectionsUrl(null)).toBeNull()
  })
})
