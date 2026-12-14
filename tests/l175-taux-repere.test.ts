import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// Le calcul (formule de la fiche) n'ajoute les cotisations qu'au revenu : les textes
// ne doivent donc pas présenter le résultat comme un prix minimal garanti.
const lire = (chemin: string) => readFileSync(chemin, "utf8")
const etapes = lire("content/formation/etapes-demarrer.json")
const calculateur = lire("components/formation/calculators.tsx")

describe("L175 — le taux horaire est un repère, pas un plancher garanti", () => {
  it("aucun texte ne le dit « minimal », « plancher » ou seuil de perte", () => {
    for (const source of [etapes, calculateur, lire("content/formation/parcours.json")]) {
      expect(source).not.toMatch(/plancher|taux horaire minimal|tu perds de l'argent|cotisations comprises/i)
    }
  })

  it("l'étape et le calculateur disent que les cotisations sur les charges ne sont pas comptées", () => {
    for (const source of [etapes, calculateur]) {
      expect(source).toContain("pas sur la part qui paie tes charges")
    }
  })
})
