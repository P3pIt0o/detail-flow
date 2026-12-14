import { readFileSync } from "node:fs"
import path from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { defaultPrices, type SitePrice, type SitePrices } from "@/lib/custom-sites/prices"
import { CLZ_PRICE_LINES, buildClzContent } from "@/components/custom-sites/cleanyzer/prices"
import { EXTERIEUR_OPTIONS, INTERIEUR_OPTIONS, TEXTILE_ITEMS } from "@/components/custom-sites/cleanyzer/content"
import { buildClzFaq } from "@/components/custom-sites/cleanyzer/faq-content"
import { buildClzSeo } from "@/components/custom-sites/cleanyzer/seo-content"
import { buildClzJourney } from "@/components/custom-sites/cleanyzer/journey"

const p = (euros: number | null, priceKind: SitePrice["priceKind"] = euros == null ? "sur_devis" : "exact", note = ""): SitePrice => ({
  priceCents: euros == null ? null : euros * 100,
  priceKind,
  note,
})
const withPrices = (over: Record<string, SitePrice>): SitePrices => ({ ...defaultPrices(CLZ_PRICE_LINES), ...over })
const allText = (prices?: SitePrices) => {
  const seo = buildClzSeo(prices)
  return JSON.stringify([seo.servicePages, seo.zonePage, seo.priceRange, buildClzFaq(prices), buildClzJourney(prices).zones])
}

describe("L184 — prix Cleanyzer", () => {
  it("lignes : identifiants uniques, préfixés ; une par montant", () => {
    const keys = CLZ_PRICE_LINES.map((l) => l.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys.every((k) => k.startsWith("cleanyzer:"))).toBe(true)
    expect(keys).toContain("cleanyzer:option-duo-ozone-vapeur-barre")
    expect(keys).toContain("cleanyzer:option-revernissage-max")
  })

  it("sans ligne en base : libellés d'options et de textile identiques au barème", () => {
    const c = buildClzContent()
    const shown = (o: { price: number | null; priceLabel?: string }) => o.priceLabel ?? `${o.price} €`
    expect(c.interieurOptions.map(shown)).toEqual(INTERIEUR_OPTIONS.map(shown))
    expect(c.exterieurOptions.map(shown)).toEqual(EXTERIEUR_OPTIONS.map(shown))
    expect(c.textile.map((t) => [t.priceLabel, t.hint])).toEqual(TEXTILE_ITEMS.map((t) => [t.priceLabel, t.hint]))
    expect(c.supplements.map((s) => s.priceLabel)).toEqual(["+15 € / place", "+10 € / place"])
  })

  it("sans ligne en base : phrases inchangées", () => {
    const seo = buildClzSeo()
    expect(seo.priceRange).toBe("30 € – 165 €")
    expect(seo.servicePages[0].answer.a).toBe(
      "La formule Premium coûte 80 € (citadine), 95 € (berline) et 120 € (suv). L'Excellence, avec shampoing des sièges et des tapis, coûte 115 € (citadine), 135 € (berline) et 165 € (suv). La formule Éco démarre à 50 € après une première intervention. Le déplacement est inclus dans un rayon de 20 km.",
    )
    expect(buildClzFaq()[0].a).toBe(
      "La formule Éco démarre à 50 € pour une citadine (60 € berline, 75 € SUV). La formule Premium débute à 80 € et l'Excellence à 115 €. La formule Diamond est entièrement sur mesure.",
    )
    expect(seo.zonePage.faq[0].a).toContain("facturé 1 € par kilomètre supplémentaire parcouru. Par exemple, 5 km de plus à l'aller représentent 10 € aller-retour.")
  })

  it("un prix modifié apparaît dans les tarifs, la FAQ, le parcours et les métadonnées", () => {
    const prices = withPrices({
      "cleanyzer:int-eco-citadine": p(42),
      "cleanyzer:option-renovation-optiques": p(70, "a_partir_de"),
      "cleanyzer:deplacement-km": p(2),
    })
    const seo = buildClzSeo(prices)
    expect(seo.content.interieur[0].labels!.citadine).toBe("42 €")
    expect(seo.servicePages[0].metaDescription).toContain("Dès 42 €")
    expect(seo.priceRange).toBe("30 € – 165 €")
    expect(buildClzFaq(prices)[0].a).toContain("démarre à 42 € pour une citadine")
    expect(buildClzFaq(prices)[2].a).toContain("représentent 20 € aller-retour")
    expect(seo.servicePages[3].answer.a).toContain("coûte à partir de 70 €")
    expect(buildClzJourney(prices).zones.optics.options[0].price).toBe("à partir de 70 €")
  })

  it("note et « sur devis », y compris tout sur devis", () => {
    const noted = buildClzContent(withPrices({ "cleanyzer:option-ozone": p(49, "exact", "Ma note") }))
    expect(noted.interieurOptions[0].note).toBe("Ma note")

    const prices = withPrices(Object.fromEntries(CLZ_PRICE_LINES.filter((l) => !l.noQuote).map((l) => [l.key, p(null)])))
    const seo = buildClzSeo(prices)
    expect(seo.priceRange).toBe("")
    expect(seo.prices.interieurMin).toBeNull()
    const text = allText(prices)
    expect(text).toContain("sur devis")
    expect(text).not.toMatch(/null|undefined|NaN/)
    expect(text).not.toMatch(/à sur devis|coûte sur devis|partir de sur devis|Dès sur devis/i)
    // Seuls le kilomètre et son exemple restent chiffrés.
    expect([...new Set(text.match(/\d+ €/g))].sort()).toEqual(["1 €", "10 €"])
  })

  it("aucun montant écrit en dur dans les gabarits", () => {
    const dir = path.join(process.cwd(), "components/custom-sites/cleanyzer")
    for (const f of ["faq-content.ts", "seo-content.ts", "local-page.tsx", "prestations.tsx"]) {
      const src = readFileSync(path.join(dir, f), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")
      expect(src, f).not.toMatch(/\d €/)
    }
  })

  it("le film et la visite affichent le prix fourni par le contexte", async () => {
    const { ClzPriceProvider } = await import("@/components/custom-sites/cleanyzer/price-context")
    const { PrestationsFilm } = await import("@/components/custom-sites/cleanyzer/prestations-film")
    const html = renderToStaticMarkup(
      createElement(
        ClzPriceProvider,
        { value: withPrices({ "cleanyzer:ext-eco-citadine": p(33) }) },
        createElement(PrestationsFilm),
      ),
    )
    expect(html).toContain("33 €")
  })
})
