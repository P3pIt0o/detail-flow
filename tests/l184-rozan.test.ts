import { isValidElement, type ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { defaultPrices, mergePrices } from "@/lib/custom-sites/prices"
import { ROZAN_DEFAULT_PRICES, ROZAN_PRICE_LINES, getRozanBooking, rozanPriceLabel } from "@/components/custom-sites/rozan/prices"
import { formatRozanPrice } from "@/components/custom-sites/rozan/content"
import { RozanHome } from "@/components/custom-sites/rozan/home-page"
import { RozanDevis } from "@/components/custom-sites/rozan/rozan-devis"

const read = vi.hoisted(() => vi.fn())
vi.mock("@/lib/custom-sites/prices.server", () => ({ getPublicSitePrices: read }))
vi.mock("next/font/local", () => ({ default: () => ({ className: "", variable: "" }) }))

const row = (cle: string, priceCents: number | null, priceKind = "exact", note = "") => ({ cle, priceCents, priceKind, note })

function devisPrices(node: ReactNode): unknown {
  if (Array.isArray(node)) return node.map(devisPrices).find(Boolean)
  if (!isValidElement<{ children?: ReactNode; prices?: unknown }>(node)) return undefined
  return node.type === RozanDevis ? node.props.prices : devisPrices(node.props.children)
}

describe("L184 — prix Rozan", () => {
  it("sans ligne en base : les montants actuels", () => {
    expect(defaultPrices(ROZAN_PRICE_LINES)).toEqual(ROZAN_DEFAULT_PRICES)
    expect(ROZAN_PRICE_LINES.map((l) => l.def.priceCents)).toEqual([
      6000, 8000, 9500, 11000, 0, 3000, 5000, 2000, 2500, 1500, // voiture
      6000, 8000, 11000, 13000, 2000, 2000, 2500, // canapé
      5000, 6500, 8000, 2000, 2500, // matelas
      4000, 6000, 9000, 2000, 2500, // tapis
    ])
    expect(new Set(ROZAN_PRICE_LINES.map((l) => l.key)).size).toBe(ROZAN_PRICE_LINES.length)
    const voiture = getRozanBooking("nettoyage-voiture")
    expect(rozanPriceLabel(voiture.variants[0], true)).toBe(formatRozanPrice(6000))
    expect(rozanPriceLabel(voiture.formulas![0])).toBe("Inclus")
    expect(rozanPriceLabel(voiture.options[0])).toBe(`+ ${formatRozanPrice(2000)}`)
  })

  it("prix, note, « à partir de » et « sur devis » repris dans le formulaire", () => {
    const prices = mergePrices(ROZAN_PRICE_LINES, [
      row("rozan:nettoyage-canape:2p", 7000, "a_partir_de", "Tissu seulement."),
      row("rozan:nettoyage-canape:taches", null, "sur_devis"),
    ])
    const canape = getRozanBooking("nettoyage-canape", prices)
    expect(rozanPriceLabel(canape.variants[0], true)).toBe(`à partir de ${formatRozanPrice(7000)}`)
    expect(canape.variants[0].note).toBe("Tissu seulement.")
    expect(canape.options[0].amount).toBeNull()
    expect(rozanPriceLabel(canape.options[0])).toBe("Sur devis")
  })

  it("accueil : prix de l'entreprise en public, valeurs du code en aperçu", async () => {
    const prices = mergePrices(ROZAN_PRICE_LINES, [row("rozan:nettoyage-canape:2p", 7000)])
    read.mockResolvedValue(prices)
    expect(devisPrices(await RozanHome({}))).toBeUndefined()
    expect(read).not.toHaveBeenCalled()
    expect(devisPrices(await RozanHome({ data: {} as never }))).toBe(prices)
    expect(read).toHaveBeenCalledWith("rozan")
  })
})
