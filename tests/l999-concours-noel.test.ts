import { describe, expect, it } from "vitest"
import {
  CONCOURS_FIN,
  CONCOURS_OUVERTURE,
  bandeauConcoursVisible,
  concoursOuvert,
  concoursPublie,
} from "@/lib/marketing/concours-noel"

describe("L999 concours de Noël : publication automatique", () => {
  it("la page n'est pas publiée avant le 14 décembre 17 h 30 (Paris)", () => {
    expect(concoursPublie(Date.parse("2026-12-14T17:29:59+01:00"))).toBe(false)
    expect(concoursPublie(Date.parse("2026-12-08T12:00:00+01:00"))).toBe(false)
  })

  it("la page est publiée dès le 14 décembre 17 h 30 et le reste ensuite", () => {
    expect(concoursPublie(CONCOURS_OUVERTURE)).toBe(true)
    expect(concoursPublie(Date.parse("2027-01-15T10:00:00+01:00"))).toBe(true)
  })

  it("les participations sont ouvertes du 14 décembre 17 h 30 au 24 décembre 18 h inclus", () => {
    expect(concoursOuvert(CONCOURS_OUVERTURE - 1)).toBe(false)
    expect(concoursOuvert(CONCOURS_OUVERTURE)).toBe(true)
    expect(concoursOuvert(CONCOURS_FIN)).toBe(true)
    expect(concoursOuvert(CONCOURS_FIN + 1000)).toBe(false)
  })

  it("le bandeau s'arrête le 25 décembre 0 h (gagnant révélé le 24 à 19 h)", () => {
    expect(bandeauConcoursVisible(Date.parse("2026-12-24T20:00:00+01:00"))).toBe(true)
    expect(bandeauConcoursVisible(Date.parse("2026-12-25T00:00:00+01:00"))).toBe(false)
  })
})
