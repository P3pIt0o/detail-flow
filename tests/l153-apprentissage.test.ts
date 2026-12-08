import { describe, expect, it } from "vitest"
import { learnSlot, learnedSentence, slotOpen } from "@/lib/flow/engine/learning"
import { summarizeGaps, windowFrom } from "@/lib/flow/gaps/learning"

/** L153 — apprentissage commun : l'heure d'envoi qui a le mieux marché, sinon rien. */
const TZ = "Europe/Paris"
const row = (hourUtc: number, ok: boolean, day = 1) => ({ sentAt: new Date(Date.UTC(2026, 10, day, hourUtc)), ok })
const evening = [...Array.from({ length: 5 }, (_, i) => row(17, i < 3, i + 1)), ...Array.from({ length: 5 }, (_, i) => row(9, false, i + 1))]

describe("L153 — heure apprise", () => {
  it("sans assez d'envois ou sans résultat : rien ne change", () => {
    expect(learnSlot(evening.slice(0, 9), TZ)).toBeNull()
    expect(learnSlot(evening.map((r) => ({ ...r, ok: false })), TZ)).toBeNull()
    expect(slotOpen(null, 9)).toBe(true)
    expect(learnedSentence(null, true)).toBeNull()
  })

  it("de meilleurs résultats en fin de journée : l'envoi suivant est déplacé et le journal l'écrit", () => {
    const slot = learnSlot(evening, TZ)
    expect(slot).toBe("evening")
    expect(slotOpen(slot, 10)).toBe(false)
    expect(slotOpen(slot, 17)).toBe(true)
    expect(learnedSentence(slot, true)).toBe("Prochaine fois, j'écris en fin de journée : les messages envoyés en fin de journée ont le plus de résultats.")
    // « Me demande avant » : on constate, sans rien promettre.
    expect(learnedSentence(slot, false)).toBe("Les messages envoyés en fin de journée ont le plus de résultats.")
  })

  it("jours creux (premier utilisateur) : la veille au soir, l'envoi est déplacé", () => {
    const rows = Array.from({ length: 12 }, (_, i) => {
      const good = i < 6
      return {
        sentAt: new Date(Date.UTC(2026, 10, 10, good ? 17 : 9)),
        date: good ? "2026-11-11" : "2026-11-13",
        bookedAt: good && i < 4 ? new Date(Date.UTC(2026, 10, 10, 19)) : null,
        totalCents: good && i < 4 ? 8000 : null,
      }
    })
    expect(windowFrom(summarizeGaps(rows, TZ))).toEqual({ leadDays: 1, fromHour: 17, toHour: 19 })
  })
})
