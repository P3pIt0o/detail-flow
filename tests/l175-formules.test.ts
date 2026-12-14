import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { formulasToKeep, readFormulaRow } from "@/lib/formation/calculators"
import { parseAnswer } from "@/lib/formation/progress"

/** L175 — relecture @a023551a : une formule incomplète n'empêche plus de garder les autres. */
const complete = { nom: "Essentiel", contenu: "Intérieur", prix: "49,90", duree: "90" }
const vide = { nom: "", contenu: "", prix: "", duree: "" }
const gardee = { nom: "Essentiel", contenu: "Intérieur", prixCents: 4990, dureeMin: 90 }

describe("L175 — formule incomplète", () => {
  it("durée oubliée ou « 2h » : les formules complètes sont gardées", () => {
    for (const duree of ["", "2h"]) {
      const list = formulasToKeep([complete, { ...complete, nom: "Complet", duree }], [])
      expect(list).toEqual([gardee])
      expect(parseAnswer("formules", list)).not.toBeNull()
    }
  })

  it("dit quel champ manque ou est invalide", () => {
    const duree = "Indique la durée en minutes (ex. 120) pour garder cette formule."
    const prix = "Indique le prix en euros (ex. 49,90) pour garder cette formule."
    expect(readFormulaRow({ ...complete, duree: "" }).problemes).toEqual([duree])
    expect(readFormulaRow({ ...complete, duree: "2h" }).problemes).toEqual([duree])
    expect(readFormulaRow({ ...complete, nom: " ", prix: "" }).problemes).toEqual(["Indique le nom pour garder cette formule.", prix])
    expect(readFormulaRow({ ...complete, prix: "cher" }).problemes).toEqual([prix])
  })

  it("une valeur refusée par le serveur est signalée ici, sans bloquer les autres", () => {
    for (const faux of [{ duree: "1500" }, { duree: "1,5" }, { duree: "0" }, { prix: "30000000" }]) {
      expect(readFormulaRow({ ...complete, ...faux }).formula).toBeNull()
      expect(formulasToKeep([complete, { ...complete, ...faux }], [])).toEqual([gardee])
    }
  })

  it("ligne vide : ignorée, sans message ; rien de complet : rien à garder", () => {
    expect(readFormulaRow(vide)).toEqual({ formula: null, problemes: [] })
    expect(formulasToKeep([complete, vide], [])).toEqual([gardee])
    expect(formulasToKeep([{ ...complete, duree: "" }], [])).toBeNull()
    expect(formulasToKeep([vide], [])).toBeNull()
  })

  it("formule déjà gardée dont un champ est vide ou invalide : reste dans sa dernière version", () => {
    const autre = { nom: "Complet", contenu: "", prix: "120", duree: "180" }
    for (const faux of [{ prix: "" }, { duree: "2h" }, { nom: "" }]) {
      expect(formulasToKeep([{ ...complete, ...faux }, autre], [gardee, null])).toEqual([
        gardee,
        { nom: "Complet", contenu: "", prixCents: 12000, dureeMin: 180 },
      ])
    }
  })

  it("formule déjà gardée puis entièrement vidée : retirée", () => {
    expect(formulasToKeep([vide, complete], [gardee, null])).toEqual([gardee])
  })

  it("l'écran des formules affiche le message sous la formule concernée", () => {
    const src = readFileSync("components/formation/answer-form.tsx", "utf8")
    expect(src).toContain("formulasToKeep(rows, kept.current)")
    expect(src).toContain("readFormulaRow(r)")
  })
})
