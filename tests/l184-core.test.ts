import { describe, expect, it } from "vitest"
import { MAX_PRICE_CENTS, defaultPrices, mergePrices, minCents, parseEuros, priceText, validatePrice, type PriceLine } from "@/lib/custom-sites/prices"

const lines: PriceLine[] = [
  { key: "x:a", page: "P", label: "A", def: { priceCents: 5000, priceKind: "exact", note: "" } },
  { key: "x:km", page: "P", label: "Km", noQuote: true, def: { priceCents: 100, priceKind: "exact", note: "" } },
]

describe("L184 — socle des prix", () => {
  it("sans ligne en base : valeurs du code", () => {
    expect(mergePrices(lines, [])).toEqual(defaultPrices(lines))
  })

  it("applique la ligne enregistrée et ignore les clés inconnues ou les valeurs invalides", () => {
    const merged = mergePrices(lines, [
      { cle: "x:a", priceCents: 6500, priceKind: "a_partir_de", note: "n" },
      { cle: "y:a", priceCents: 1, priceKind: "exact", note: "" },
      { cle: "x:km", priceCents: null, priceKind: "sur_devis", note: "" },
    ])
    expect(merged["x:a"]).toEqual({ priceCents: 6500, priceKind: "a_partir_de", note: "n" })
    expect(merged["x:km"].priceCents).toBe(100)
    expect(merged["y:a"]).toBeUndefined()
  })

  it("texte affiché et minimum (« sur devis » ignoré)", () => {
    expect(priceText({ priceCents: 1250, priceKind: "a_partir_de", note: "" })).toBe("à partir de 12,50 €")
    expect(priceText({ priceCents: null, priceKind: "sur_devis", note: "" })).toBe("Sur devis")
    const p = mergePrices(lines, [{ cle: "x:a", priceCents: null, priceKind: "sur_devis", note: "" }])
    expect(minCents(p, ["x:a", "x:km"])).toBe(100)
    expect(minCents(p, ["x:a"])).toBeNull()
  })

  it("refuse les montants négatifs, non entiers, > 100 000 € et les notes trop longues", () => {
    const [a, km] = lines
    for (const cents of [-1, 10.5, MAX_PRICE_CENTS + 1, null, Number.NaN]) {
      expect(validatePrice(a, { priceCents: cents, priceKind: "exact", note: "" }).ok).toBe(false)
    }
    expect(validatePrice(a, { priceCents: MAX_PRICE_CENTS, priceKind: "exact", note: "" }).ok).toBe(true)
    expect(validatePrice(a, { priceCents: 1, priceKind: "exact", note: "x".repeat(161) }).ok).toBe(false)
    expect(validatePrice(a, { priceCents: 1, priceKind: "gratuit" as never, note: "" }).ok).toBe(false)
    expect(validatePrice(km, { priceCents: null, priceKind: "sur_devis", note: "" }).ok).toBe(false)
  })

  it("lit un montant saisi en euros", () => {
    expect(parseEuros("12,50")).toBe(1250)
    expect(parseEuros(" 80 € ")).toBe(8000)
    expect(parseEuros("1 200")).toBe(120000)
    expect(parseEuros("-3")).toBeNull()
    expect(parseEuros("1,234")).toBeNull()
    expect(parseEuros("")).toBeNull()
  })
})
