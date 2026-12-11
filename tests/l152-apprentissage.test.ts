import { describe, expect, it } from "vitest"
import { gapJournal, slotOf, summarizeGaps, windowFrom, type GapOutcomeRow } from "@/lib/flow/gaps/learning"
import { DEFAULT_GAP_WINDOW } from "@/lib/flow/gaps/rules"

/** L152 — compte rendu et apprentissage : rien d'inventé. */
const TZ = "Europe/Paris"
// Envoi la veille à 18 h (Paris) ou deux jours avant à 10 h.
const eve = (date: string, booked = false): GapOutcomeRow => ({
  sentAt: new Date(`${date}T00:00:00Z`.replace("T00", "T17")),
  date: addDay(date, 1),
  bookedAt: booked ? new Date() : null,
  totalCents: booked ? 7900 : null,
})
const early = (date: string, booked = false): GapOutcomeRow => ({
  sentAt: new Date(`${date}T09:00:00Z`),
  date: addDay(date, 2),
  bookedAt: booked ? new Date() : null,
  totalCents: booked ? 7900 : null,
})
function addDay(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

describe("L152 — tuile « +N € »", () => {
  it("seulement les vraies réservations, au prix payé après réduction", () => {
    const s = summarizeGaps([eve("2026-11-02", true), eve("2026-11-03"), early("2026-11-04", true)], TZ)
    expect(s.sent).toBe(3)
    expect(s.booked).toBe(2)
    expect(s.revenueCents).toBe(15800)
  })
  it("« cette semaine » : seules les réservations des 7 derniers jours comptent", () => {
    const now = new Date("2026-12-10T12:00:00Z")
    const recent = { ...eve("2026-12-05", true), bookedAt: new Date("2026-12-08T10:00:00Z") }
    const old = { ...eve("2026-11-02", true), bookedAt: new Date("2026-11-03T10:00:00Z") }
    const s = summarizeGaps([recent, old], TZ, now)
    expect(s.weekRevenueCents).toBe(7900)
    expect(s.revenueCents).toBe(15800)
  })
  it("aucune offre : zéro, jamais un chiffre inventé", () => {
    const s = summarizeGaps([], TZ)
    expect(s).toMatchObject({ sent: 0, booked: 0, revenueCents: 0, learned: false })
  })
})

describe("L152 — apprentissage", () => {
  it("sous 10 offres ou sans réservation : « Flow apprend encore », aucune conclusion", () => {
    const few = Array.from({ length: 9 }, (_, i) => eve(`2026-11-${String(i + 1).padStart(2, "0")}`, i === 0))
    expect(summarizeGaps(few, TZ)).toMatchObject({ learned: false, bestLead: null, bestSlot: null })
    expect(summarizeGaps(few, TZ).sentence).toMatch(/apprend encore/)
    const noBooking = Array.from({ length: 12 }, (_, i) => eve(`2026-11-${String(i + 1).padStart(2, "0")}`))
    expect(summarizeGaps(noBooking, TZ).learned).toBe(false)
  })

  it("calcule le meilleur délai et la meilleure heure sur de vraies données", () => {
    // 6 offres la veille à 18 h : 3 réservées ; 6 offres deux jours avant à 10 h : 0 réservée.
    const rows = [
      ...Array.from({ length: 6 }, (_, i) => eve(`2026-11-${String(i + 1).padStart(2, "0")}`, i < 3)),
      ...Array.from({ length: 6 }, (_, i) => early(`2026-11-${String(i + 10).padStart(2, "0")}`)),
    ]
    const s = summarizeGaps(rows, TZ)
    expect(s.bestLead).toBe("eve")
    expect(s.bestSlot).toBe("evening")
    expect(s.sentence).toContain("la veille")
    expect(s.sentence).toContain("en fin de journée")
    expect(windowFrom(s)).toEqual({ leadDays: 1, fromHour: 17, toHour: 19 })
    expect(windowFrom({ bestLead: null, bestSlot: "morning" })).toMatchObject({ fromHour: 9, toHour: 12 })
    expect(windowFrom({ bestLead: null, bestSlot: "afternoon" })).toMatchObject({ fromHour: 14, toHour: 17 })
  })

  it("« plus tôt » gagnant : aucune promesse sans effet dans la phrase", () => {
    const rows = [
      ...Array.from({ length: 6 }, (_, i) => early(`2026-11-${String(i + 1).padStart(2, "0")}`, i < 3)),
      ...Array.from({ length: 6 }, (_, i) => eve(`2026-11-${String(i + 10).padStart(2, "0")}`)),
    ]
    const s = summarizeGaps(rows, TZ)
    expect(s.bestLead).toBe("early")
    expect(s.sentence).not.toContain("plus tôt")
    expect(s.sentence).not.toContain("la veille")
  })

  it("un seul groupe (toutes les offres au même moment) : aucune conclusion", () => {
    const rows = Array.from({ length: 12 }, (_, i) => eve(`2026-11-${String(i + 1).padStart(2, "0")}`, i === 0))
    expect(summarizeGaps(rows, TZ)).toMatchObject({ learned: false, bestLead: null, bestSlot: null })
  })

  it("la phrase parle du moment d'envoi mesuré, pas du moment de réservation", () => {
    const rows = [
      ...Array.from({ length: 6 }, (_, i) => eve(`2026-11-${String(i + 1).padStart(2, "0")}`, i < 3)),
      ...Array.from({ length: 6 }, (_, i) => early(`2026-11-${String(i + 10).padStart(2, "0")}`)),
    ]
    expect(summarizeGaps(rows, TZ).sentence).toBe(
      "Prochaine fois, j'écris la veille en fin de journée : les offres envoyées la veille et celles envoyées en fin de journée sont les plus réservées.",
    )
    // « Me demande avant » : aucune promesse d'envoi, seulement le constat.
    expect(summarizeGaps(rows, TZ, new Date(), false).sentence).toBe(
      "Les offres envoyées la veille et celles envoyées en fin de journée sont les plus réservées.",
    )
  })

  it("égalité : pas de conclusion, valeurs par défaut", () => {
    const rows = [...Array.from({ length: 5 }, (_, i) => eve(`2026-11-0${i + 1}`, i === 0)), ...Array.from({ length: 5 }, (_, i) => early(`2026-11-1${i}`, i === 0))]
    const s = summarizeGaps(rows, TZ)
    expect(s.bestLead).toBeNull()
    expect(windowFrom({ bestLead: null, bestSlot: null })).toEqual(DEFAULT_GAP_WINDOW)
  })

  it("tranches horaires", () => {
    expect([slotOf(9), slotOf(12), slotOf(16), slotOf(17)]).toEqual(["morning", "afternoon", "afternoon", "evening"])
  })
})

describe("L152 — journal", () => {
  it("« envoyée à N clients, X ont réservé » par jour visé, sans inventer", () => {
    const rows = [eve("2026-11-02", true), eve("2026-11-02"), eve("2026-11-02", true), eve("2026-11-05")]
    const lines = gapJournal(rows, (d) => d)
    expect(lines).toHaveLength(2)
    expect(lines.find((l) => l.date === "2026-11-03")?.text).toBe("Offre du 2026-11-03 : envoyée à 3 clients, 2 ont réservé.")
    expect(lines.find((l) => l.date === "2026-11-06")?.text).toContain("envoyée à 1 client, aucune réservation")
  })

  it("ajoute « Marc a réservé <jour> à <heure> » (prénom seul) pour les réservations réelles", () => {
    const rows = [{ ...eve("2026-11-02", true), customerName: "Marc Dupont", bookingDate: "2026-11-03", bookingTime: "11:00" }, eve("2026-11-02")]
    const lines = gapJournal(rows, (d) => d)
    expect(lines[0].text).toBe("Marc a réservé le 2026-11-03 à 11:00.")
    expect(lines.filter((l) => l.text.includes("a réservé le 2026"))).toHaveLength(1)
  })

  it("sous l'offre : quand elle est partie, à l'heure du detailer", () => {
    const rows = [eve("2026-11-02")]
    const detail = (now: string) => gapJournal(rows, (d) => d, new Date(now), TZ)[0].detail
    expect(detail("2026-11-02T20:00:00Z")).toBe("Aujourd'hui à 18:00")
    expect(detail("2026-11-03T09:00:00Z")).toBe("Hier à 18:00")
    expect(detail("2026-11-09T09:00:00Z")).toBe("Le 2026-11-02 à 18:00")
  })

  it("sous la réservation : prestation, prix payé et ancienneté", () => {
    const now = new Date("2026-11-03T12:00:00Z")
    const row = { ...eve("2026-11-02", true), bookedAt: new Date("2026-11-03T10:00:00Z"), customerName: "Marc", bookingDate: "2026-11-03", bookingTime: "11:00", serviceName: "Lavage complet" }
    expect(gapJournal([row], (d) => d, now)[0].detail?.replace(/\s/g, " ")).toBe("Lavage complet, 79 € · il y a 2 h")
    expect(gapJournal([{ ...row, bookedAt: new Date("2026-11-01T10:00:00Z") }], (d) => d, now)[0].detail).toContain("il y a 2 j")
  })
})
