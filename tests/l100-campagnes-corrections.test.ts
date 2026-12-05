/** L100 — correctifs de relecture (logique pure et mise en page). */
import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { chosenAdText, zoneLabel } from "@/lib/campaigns/model"
import { layoutVisual } from "@/lib/campaigns/visuals"

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
/** Mesure factice : chaque caractère vaut la moitié de la taille de police. */
const measure = (text: string, font: string) => text.length * (Number(/(\d+)px/.exec(font)![1]) / 2)
const content = { title: "Lavage Premium", price: "79 €", zone: "10 km autour d'Annecy", accent: "#112233" }

describe("L100 — texte de la publicité après changement d'offre ou de zone", () => {
  it("le texte choisi n'est gardé que pour la même prestation et la même zone", () => {
    const saved = { basis: "a", text: "Mon texte dès 79 €" }
    expect(chosenAdText(saved, "a", "Modèle")).toBe("Mon texte dès 79 €")
    expect(chosenAdText(saved, "b", "Modèle")).toBe("Modèle")
    expect(chosenAdText(null, "a", "Modèle")).toBe("Modèle")
  })
})

describe("L100 — mise en page des visuels", () => {
  it("4:5 : prix et zone sur une ligne, comme l'aperçu ; 9:16 : sur deux lignes", () => {
    expect(layoutVisual(measure, 1080, 1350, content).lines.map((l) => l.text)).toEqual([
      "Lavage Premium",
      "dès 79 € · 10 km autour d'Annecy",
    ])
    expect(layoutVisual(measure, 1080, 1920, content).lines.map((l) => l.text)).toEqual([
      "Lavage Premium",
      "dès 79 €",
      "10 km autour d'Annecy",
    ])
  })

  it("texte long : renvoyé à la ligne, jamais plus large que le visuel, contenu dans le bandeau", () => {
    for (const [width, height] of [
      [1080, 1350],
      [1080, 1920],
    ]) {
      const zone = "Annecy, Seynod, Cran-Gevrier, ".repeat(10)
      const l = layoutVisual(measure, width, height, { ...content, zone, title: "x".repeat(90) })
      expect(l.lines.length).toBeGreaterThan(3)
      for (const line of l.lines) {
        expect(measure(line.text, line.font)).toBeLessThanOrEqual(l.maxWidth)
        expect(line.y).toBeGreaterThanOrEqual(height - l.band)
        expect(line.y + Number(/(\d+)px/.exec(line.font)![1])).toBeLessThanOrEqual(height)
      }
      expect(l.lines.at(-1)!.text.endsWith("…")).toBe(true)
    }
  })
})

describe("L100 — conseil conforme à l'aperçu validé", () => {
  it("la carte conseil ne contient ni champ ni ligne de période ; la correction est dans l'historique", () => {
    const page = read("app/admin/(dashboard)/campagnes/[id]/page.tsx")
    const card = page.slice(page.indexOf("Conseil de la semaine</h2>"), page.indexOf("{weeks.length > 1"))
    expect(card).not.toContain("CampaignSpendForm")
    expect(card).not.toContain("D&apos;après la semaine")
    const history = page.slice(page.indexOf("{weeks.length > 1"))
    expect(history).toContain("week={w.week}")
  })
})

describe("L100 — élision de la commune", () => {
  it("« du Mans », « des Ulis »", () => {
    expect(zoneLabel({ mode: "radius", radiusKm: 5, center: "Le Mans" })).toBe("5 km autour du Mans")
    expect(zoneLabel({ mode: "radius", radiusKm: 5, center: "Les Ulis" })).toBe("5 km autour des Ulis")
  })
})
