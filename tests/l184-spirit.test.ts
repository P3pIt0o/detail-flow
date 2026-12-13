// L184 : les tarifs du site Spirit ACS suivent les prix enregistrés.
import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { mergePrices, type SitePrice } from "@/lib/custom-sites/prices"
import { SPIRIT_DEFAULT_PRICES, SPIRIT_PRICE_LINES } from "@/components/custom-sites/spirit-acs/prices"
import * as seo from "@/components/custom-sites/spirit-acs/seo-content"
import * as flow from "@/components/custom-sites/spirit-acs/configurator/flow-data"

const withPrices = (changes: Record<string, Partial<SitePrice>>) => {
  const prices = { ...SPIRIT_DEFAULT_PRICES }
  for (const [id, change] of Object.entries(changes)) {
    const key = `spirit-acs:${id}`
    expect(prices[key], key).toBeDefined()
    prices[key] = { ...prices[key], ...change }
  }
  return prices
}
const allQuote = withPrices(
  Object.fromEntries(
    SPIRIT_PRICE_LINES.filter((l) => !l.noQuote).map((l) => [
      l.key.replace("spirit-acs:", ""),
      { priceKind: "sur_devis" as const, priceCents: null },
    ]),
  ),
)
const text = (value: unknown) => JSON.stringify(value)
const nettoyage = (prices = SPIRIT_DEFAULT_PRICES) => flow.buildFamilies(prices).find((f) => f.key === "nettoyage")!
const estimate = (prices: typeof SPIRIT_DEFAULT_PRICES) =>
  flow.computeEstimate({
    family: nettoyage(prices),
    vehType: "Citadine",
    formulas: {},
    inspection: false,
    cleaningLevel: "indispensable",
    cleaningZone: "interieur",
    entretienFrequency: null,
    textileItems: [],
    options: ["tres-sale"],
    prices,
  })

describe("L184 Spirit ACS : tarifs", () => {
  it("sans ligne enregistrée, rien ne change", () => {
    const prices = mergePrices(SPIRIT_PRICE_LINES, [])
    expect(seo.buildSpiritServices(prices)).toEqual(seo.SPIRIT_SERVICES)
    expect(seo.buildSpiritFaq(prices)).toEqual(seo.SPIRIT_FAQ)
    expect(flow.buildFamilies(prices)).toEqual(flow.FAMILIES)
    expect(flow.MAIN_FAMILIES.map((f) => f.priceLabel)).toEqual(["dès 90 €", "dès 299 €", "Sur devis", "dès 80 €", "dès 50 €", "dès 50 €"])
    expect(seo.SPIRIT_ZONE_TEXTILE_NOTE).toContain("0,70 €/km")
    expect(estimate(prices)).toMatchObject({ totalCents: 12000, partial: false })
    expect(nettoyage().options.find((o) => o.id === "tres-sale")?.price).toBe("+30 €")
  })

  it("un prix modifié suit dans les pages, les textes et le configurateur", () => {
    const prices = withPrices({
      "int-indispensable-citadine": { priceCents: 9550 },
      "canape-2": { priceCents: 8700, note: "Tissu uniquement." },
      km: { priceCents: 90 },
    })
    const textile = seo.getSpiritService("nettoyage-textile", prices)!
    expect(textile.formules![0]).toMatchObject({ priceCents: 8700, note: "Tissu uniquement." })
    expect(text(textile.faq)).toContain("87 €")
    expect(text([textile, seo.buildSpiritFaq(prices), seo.spiritZoneTextileNote(prices)])).not.toContain("0,70 €")
    expect(flow.cleaningPriceLabel("interieur", "indispensable", "Citadine", prices)).toBe("95,50 €")
    expect(flow.buildMainFamilies(prices)[0].priceLabel).toBe("dès 95,50 €")
    expect(estimate(prices).totalCents).toBe(12550)
    expect(text(flow.buildFamilies(prices))).toContain("0,90 €/km")
  })

  it("« à partir de » sur une grille rend l'estimation partielle", () => {
    const prices = withPrices({ "int-indispensable-citadine": { priceKind: "a_partir_de" } })
    expect(flow.cleaningPriceLabel("interieur", "indispensable", "Citadine", prices)).toBe("dès 90 €")
    expect(estimate(prices)).toMatchObject({ partial: true })
  })

  it("tout sur devis : aucun montant chiffré hors frais kilométriques", () => {
    const published = text([
      seo.buildSpiritServices(allQuote),
      seo.buildSpiritFaq(allQuote),
      flow.buildFamilies(allQuote),
      flow.buildMainFamilies(allQuote),
    ]).replaceAll("0,70 €", "")
    expect(published).not.toMatch(/\d ?€/)
    expect(published).not.toContain("null")
    expect(flow.cleaningPriceLabel("les-deux", "comme-neuf", null, allQuote)).toBe("Sur devis")
    expect(estimate(allQuote)).toMatchObject({ quoteOnly: true })
  })

  it("aucun montant écrit en dur dans les textes", () => {
    for (const file of ["seo-content.ts", "configurator/flow-data.ts", "configurator/spirit-configurator.tsx"]) {
      const code = readFileSync(`components/custom-sites/spirit-acs/${file}`, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")
      expect(code, file).not.toMatch(/\d ?€/)
    }
  })
})
