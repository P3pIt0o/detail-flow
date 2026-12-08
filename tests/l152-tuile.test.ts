import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const src = readFileSync("components/flow/daily-brief.tsx", "utf8")

describe("L152 — tuile « +N € » (écran 3 de la maquette)", () => {
  it("bloc encadré : montant en grand, libellé secondaire dessous", () => {
    expect(src).toMatch(
      /rounded-xl border[^"]*">\s*<p className="text-2xl font-bold text-foreground">\+\{euros\(summary\.weekRevenueCents\)\}<\/p>\s*<p className="text-sm text-muted-foreground">rapportés cette semaine par les offres de jours creux<\/p>/,
    )
  })

  it("jamais « +0 € » : la tuile n'existe qu'avec une réservation cette semaine", () => {
    expect(src).toMatch(/summary\.weekRevenueCents > 0 \? \(/)
    expect(src).toContain("Aucune réservation cette semaine via les offres de jours creux")
  })
})

describe("L152 — compte rendu (écran 3 de la maquette)", () => {
  it("affiché avant les réglages dès qu'une offre est partie", () => {
    expect(src).toMatch(/const report = summary\.sent > 0 \? \(/)
    const report = src.indexOf("{report}")
    expect(report).toBeGreaterThan(-1)
    expect(report).toBeLessThan(src.indexOf("<span>Flow s&apos;en occupe</span>"))
  })

  it("« Appris de vos N dernières offres » seulement quand une conclusion existe", () => {
    expect(src).toMatch(/summary\.learned \? <p[^>]*>Appris de vos \{summary\.sent\} dernières offres<\/p> : null/)
  })
})
