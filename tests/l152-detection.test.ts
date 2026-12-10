import { describe, expect, it } from "vitest"
import { canAutoLaunch, DEFAULT_GAP_WINDOW, isGapDay, isGapExpired, maxRecipients, pickGapDays, type GapDay } from "@/lib/flow/gaps/rules"

/** L152 — détection des jours creux (fonctions pures). */
const day = (date: string, free: number, total = 10): GapDay => ({ date, free, total })
const base = { today: "2026-12-07", alreadyProposed: new Set<string>(), usedThisWeek: 0, perWeek: 2 }

describe("L152 — jour creux", () => {
  it("à moitié libre ou plus : proposé ; plein, trop rempli ou fermé : non", () => {
    expect(isGapDay(day("2026-12-08", 5))).toBe(true)
    expect(isGapDay(day("2026-12-08", 10))).toBe(true)
    expect(isGapDay(day("2026-12-08", 4))).toBe(false)
    expect(isGapDay(day("2026-12-08", 0))).toBe(false)
    expect(isGapDay(day("2026-12-08", 0, 0))).toBe(false)
  })

  it("jamais aujourd'hui (au plus tard la veille) ni un jour passé", () => {
    const r = pickGapDays({ ...base, days: [day("2026-12-06", 10), day("2026-12-07", 10), day("2026-12-08", 10)] })
    expect(r.map((d) => d.date)).toEqual(["2026-12-08"])
  })

  it("jour fermé (aucun créneau au total) ignoré et non compté dans les 7 jours ouverts", () => {
    const days = [day("2026-12-08", 0, 0), ...["09", "10", "11", "12", "14", "15", "16"].map((n) => day(`2026-12-${n}`, 2))]
    expect(pickGapDays({ ...base, perWeek: 5, days })).toEqual([])
    const withGapAt8th = [...days, day("2026-12-17", 10)]
    // le 17 est le 8e jour ouvert : hors des 7 prochains jours ouvrés
    expect(pickGapDays({ ...base, perWeek: 5, days: withGapAt8th })).toEqual([])
  })

  it("pas deux fois le même jour (même refusé)", () => {
    const r = pickGapDays({ ...base, alreadyProposed: new Set(["2026-12-08"]), days: [day("2026-12-08", 9), day("2026-12-09", 9)] })
    expect(r.map((d) => d.date)).toEqual(["2026-12-09"])
  })

  it("plafond par semaine : 2 offres au plus, moins si déjà utilisées", () => {
    const days = [day("2026-12-08", 9), day("2026-12-09", 9), day("2026-12-10", 9)]
    expect(pickGapDays({ ...base, days })).toHaveLength(2)
    expect(pickGapDays({ ...base, usedThisWeek: 1, days })).toHaveLength(1)
    expect(pickGapDays({ ...base, usedThisWeek: 2, days })).toHaveLength(0)
    expect(pickGapDays({ ...base, usedThisWeek: 5, days })).toHaveLength(0)
  })

  it("au plus 2 clients par créneau libre", () => {
    expect(maxRecipients(3)).toBe(6)
    expect(maxRecipients(0)).toBe(0)
  })

  it("offre périmée dès le jour visé", () => {
    expect(isGapExpired("2026-12-08", "2026-12-07")).toBe(false)
    expect(isGapExpired("2026-12-08", "2026-12-08")).toBe(true)
    expect(isGapExpired("n'importe quoi", "2026-12-07")).toBe(true)
  })
})

describe("L152 — envoi automatique", () => {
  const ok = { mode: "auto" as const, withinHours: true, hour: 10, daysUntil: 1, window: DEFAULT_GAP_WINDOW }
  it("rien sans le réglage « Flow s'en occupe »", () => {
    expect(canAutoLaunch(ok)).toBe(true)
    expect(canAutoLaunch({ ...ok, mode: "ask" })).toBe(false)
    expect(canAutoLaunch({ ...ok, mode: "off" })).toBe(false)
  })
  it("seulement entre 9 h et 19 h, dans le délai, jamais le jour même", () => {
    expect(canAutoLaunch({ ...ok, withinHours: false })).toBe(false)
    expect(canAutoLaunch({ ...ok, hour: 8 })).toBe(false)
    expect(canAutoLaunch({ ...ok, daysUntil: 0 })).toBe(false)
    expect(canAutoLaunch({ ...ok, daysUntil: 3 })).toBe(false)
    expect(canAutoLaunch({ ...ok, daysUntil: 2 })).toBe(true)
  })
  it("créneau appris « le matin » : rien ne part après midi", () => {
    const morning = { ...ok, window: { ...DEFAULT_GAP_WINDOW, toHour: 12 } }
    expect(canAutoLaunch({ ...morning, hour: 11 })).toBe(true)
    expect(canAutoLaunch({ ...morning, hour: 12 })).toBe(false)
    expect(canAutoLaunch({ ...morning, hour: 15 })).toBe(false)
  })
})
