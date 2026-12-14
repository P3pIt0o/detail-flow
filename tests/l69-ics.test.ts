import { describe, expect, it } from "vitest"
import { buildClientIcs, clientUid, type ClientIcsInput } from "@/lib/booking/ics"
import { bookingUid } from "@/lib/calendar-sync/ics-feed"

const base: ClientIcsInput = {
  reference: "DF-ABC123",
  date: "2026-06-10",
  startTime: "09:00",
  endTime: "11:30",
  address: "12 rue des Lilas, 75011 Paris",
  durationLabel: "2 h 30",
  serviceNames: ["Lavage complet", "Polish"],
  companyName: "Éclat; Auto, Pro",
  tz: "Europe/Paris",
}
const NOW = new Date("2026-06-01T08:00:00Z")
const build = (o: Partial<ClientIcsInput> = {}) => buildClientIcs({ ...base, ...o }, NOW)!

describe("L69 — .ics client", () => {
  it("C1 : structure, UID stable distinct du flux detailer, échappement, lignes ≤ 75 octets", () => {
    const ics = build()
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true)
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true)
    expect(ics).toContain(`UID:${clientUid("DF-ABC123")}`)
    expect(ics).not.toContain(bookingUid(1).slice(0, 11)) // df-booking-
    expect(ics).toContain("DTSTART:20260610T070000Z") // 09:00 Paris, UTC+2
    expect(ics).toContain("DTEND:20260610T093000Z")
    expect(ics).toContain("Éclat\\; Auto\\, Pro")
    const enc = new TextEncoder()
    for (const l of ics.split("\r\n")) expect(enc.encode(l).length).toBeLessThanOrEqual(75)
    expect(build({ address: "a".repeat(300) })).toContain("\r\n ")
  })

  it("C2 : heure d'été et d'hiver, adresse vide, horaire invalide", () => {
    // 29/03/2026 : bascule heure d'été (le matin encore UTC+1, l'après-midi UTC+2)
    expect(build({ date: "2026-03-29", startTime: "10:00", endTime: "11:00" })).toContain("DTSTART:20260329T080000Z")
    expect(build({ date: "2026-03-28", startTime: "10:00", endTime: "11:00" })).toContain("DTSTART:20260328T090000Z")
    // 25/10/2026 : retour à l'heure d'hiver
    expect(build({ date: "2026-10-25", startTime: "10:00", endTime: "11:00" })).toContain("DTSTART:20261025T090000Z")
    expect(build({ date: "2026-10-24", startTime: "10:00", endTime: "11:00" })).toContain("DTSTART:20261024T080000Z")
    expect(build({ address: "  " })).not.toContain("LOCATION")
    expect(buildClientIcs({ ...base, date: "n'importe quoi" })).toBeNull()
    expect(buildClientIcs({ ...base, startTime: "12:00", endTime: "11:00" })).toBeNull()
  })

  it("C4 : aucune donnée privée", () => {
    const ics = build()
    expect(ics).toContain("Référence : DF-ABC123")
    expect(ics).toContain("Durée : 2 h 30")
    expect(ics).not.toMatch(/€|TEL|@(?!detailflow\.fr)|manage|token/i)
  })
})
