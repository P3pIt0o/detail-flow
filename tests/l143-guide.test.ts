import { describe, expect, it } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import raw from "@/lib/flow/packs/detailing/guide.json"
import { getFlowGuide } from "@/lib/flow/packs"
import { credibilityLine, findType, guideSlugForTheme, pricingTips, searchTypes, slugOf } from "@/lib/flow/guide"
import { GuideView } from "@/components/flow/guide-view"
import { PracticesView } from "@/components/flow/practices-view"
import { getFlowPractices } from "@/lib/flow/packs"

const pack = getFlowGuide()
const data = pack.data!
const T = pack.texts.credibility
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&quot;/g, '"')
const view = (q = "", type = "", g: typeof pack = pack) =>
  html(createElement(GuideView, { guide: g, q, type, tenant: null }))

describe("L143 — guide du detailer", () => {
  it("le pack detailing porte le fichier tel quel (13 types)", () => {
    expect(data.types_de_nettoyage).toHaveLength(13)
    expect(data).toEqual(raw)
  })

  it("la liste affiche les 13 types", () => {
    const out = view()
    for (const t of data.types_de_nettoyage) expect(out).toContain(t.type)
  })

  it("recherche par mot", () => {
    expect(searchTypes(data, "moquette").map((t) => t.type)).toContain("Sièges en tissu et moquettes")
    expect(searchTypes(data, "odeur").map((t) => t.type)).toContain("Odeurs")
    expect(searchTypes(data, "JANTES").map((t) => t.type)).toContain("Jantes et pneus")
    expect(searchTypes(data, "").length).toBe(13)
    expect(searchTypes(data, "zzzzqq")).toEqual([])
    expect(view("zzzzqq")).toContain("Aucun résultat")
  })

  it("slug → bonne fiche, slug inconnu → liste", () => {
    const t = findType(data, "poils-d-animaux")!
    expect(t.type).toBe("Poils d'animaux")
    const fiche = view("", "poils-d-animaux")
    expect(fiche).toContain("brosse spéciale poils sur visseuse")
    expect(fiche).toContain("Combien le facturer ?")
    expect(fiche).toContain("Facturer les poils en option ou sur devis.")
    expect(findType(data, "n-importe-quoi")).toBeUndefined()
    const list = view("", "n-importe-quoi")
    expect(list).toContain("Cuir")
    expect(list).toContain("Vitres")
  })

  it("« Combien le facturer ? » seulement pour les conseils tarifaires, sans montant", () => {
    expect(pricingTips(findType(data, "poils-d-animaux")!)).toHaveLength(1)
    expect(pricingTips(findType(data, "sieges-en-tissu-et-moquettes")!)).toHaveLength(2)
    // vapeur « vendue en option » : rubrique prix, sans aucun montant
    expect(pricingTips(findType(data, "odeurs")!)).toEqual(["La vapeur est l'outil le plus cité contre les odeurs ; souvent vendue en option."])
    expect(view("", "odeurs")).toContain("Combien le facturer ?")
    expect(view("", "vitres")).not.toContain("Combien le facturer")
  })

  it("crédibilité = valeur du fichier, arrondie en dessous", () => {
    expect(credibilityLine(12075, T)).toBe("Ce guide s'appuie sur plus de 12 000 échanges réels entre detailers professionnels.")
    expect(credibilityLine(31999, T)).toContain("plus de 31 000 échanges")
    expect(credibilityLine(500, T)).toBeNull()
    expect(view()).toContain("plus de 12 000 échanges réels entre detailers professionnels.")
    const changed = { ...pack, data: { ...data, messages_analyses: 20500 } }
    expect(view("", "", changed)).not.toContain("12 000")
    expect(view("", "", changed)).toContain("plus de 20 000 échanges")
    expect(view()).not.toContain("30 000")
  })

  it("pack vide → « arrive bientôt »", () => {
    expect(view("", "", { ...pack, data: null })).toContain("Le guide arrive bientôt")
  })

  it("aucune dilution chiffrée, aucun emoji, aucune mention d'IA", () => {
    const all = [view(), ...data.types_de_nettoyage.map((t) => view("", slugOf(t.type)))].join("\n")
    expect(all).not.toMatch(/\d\s*:\s*\d/)
    expect(all).not.toMatch(/\d\s*(ml|%)/i)
    expect(all).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(all).not.toMatch(/\b(IA|intelligence artificielle|entraîn)/i)
  })

  it("lien depuis un conseil de Bonnes pratiques vers la bonne fiche", () => {
    expect(guideSlugForTheme(pack, "poils")).toBe("poils-d-animaux")
    expect(guideSlugForTheme(pack, "jantes")).toBe("jantes-et-pneus")
    expect(guideSlugForTheme(pack, "inconnu")).toBeNull()
    const practices = getFlowPractices()
    const out = html(createElement(PracticesView, { data: practices, theme: "interieur", tenant: "acme", guide: pack }))
    expect(out).toContain("Voir le guide")
    expect(out).toMatch(/href="\/admin\/flow\/guide\?type=poils-d-animaux&amp;tenant=acme"/)
    const without = html(createElement(PracticesView, { data: practices, theme: "interieur", tenant: null }))
    expect(without).not.toContain("Voir le guide")
  })

  it("tous les thèmes liés pointent vers un type existant", () => {
    const themes = new Set(getFlowPractices().tips.map((t) => t.theme))
    for (const th of themes) {
      const s = guideSlugForTheme(pack, th)
      if (s) expect(findType(data, s)).toBeDefined()
    }
  })
})
