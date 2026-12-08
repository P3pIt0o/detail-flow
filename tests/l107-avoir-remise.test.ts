import { describe, expect, it } from "vitest"
import { creditDiscountCents } from "@/lib/invoice/credit"

const original = { originalDiscountCents: 100, originalItemsCents: 300 }
const none = { itemsCents: 0, discountCents: 0 }

describe("L107 — remise au prorata sur un avoir", () => {
  it("avoir total : remise entière", () => {
    expect(creditDiscountCents(original, 300, none)).toBe(100)
  })
  it("avoir partiel : au prorata, arrondi au centime", () => {
    expect(creditDiscountCents(original, 100, none)).toBe(33)
  })
  it("trois avoirs partiels : le cumul rend exactement la remise d'origine", () => {
    const done = { itemsCents: 0, discountCents: 0 }
    const parts = [100, 100, 100].map((items) => {
      const d = creditDiscountCents(original, items, done)
      done.itemsCents += items
      done.discountCents += d
      return d
    })
    expect(parts).toEqual([33, 34, 33])
  })
  it("ancien avoir ayant déjà repris toute la remise : plus rien à déduire", () => {
    expect(creditDiscountCents(original, 100, { itemsCents: 100, discountCents: 100 })).toBe(0)
  })
  it("sans remise ou facture à zéro : 0", () => {
    expect(creditDiscountCents({ originalDiscountCents: 0, originalItemsCents: 300 }, 100, none)).toBe(0)
    expect(creditDiscountCents({ originalDiscountCents: 100, originalItemsCents: 0 }, 100, none)).toBe(0)
  })
})
