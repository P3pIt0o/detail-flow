import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { canIssueCredit, creditDiscountCents, creditNoteDiscountCents } from "@/lib/invoice/credit"
import { draftBlockedMessage } from "@/lib/invoice/legal-mentions"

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
  it("après cet ancien avoir, l'avoir du solde reste émissible (plafond non dépassé)", () => {
    // 3 × 100 €, remise 100 € ; ancien avoir : 2 lignes moins toute la remise = 100 € crédités.
    const discount = creditDiscountCents({ originalDiscountCents: 10000, originalItemsCents: 30000 }, 10000, {
      itemsCents: 20000,
      discountCents: 10000,
    })
    expect(canIssueCredit(20000, 10000, 10000 - discount)).toEqual({ ok: true })
  })
  it("sans remise ou facture à zéro : 0", () => {
    expect(creditDiscountCents({ originalDiscountCents: 0, originalItemsCents: 300 }, 100, none)).toBe(0)
    expect(creditDiscountCents({ originalDiscountCents: 100, originalItemsCents: 0 }, 100, none)).toBe(0)
  })
})

const ligne = (kind: string, unitPriceCents: number, quantity = 1) => ({ kind, quantity, unitPriceCents })
const base = (originalDiscountCents: number, originalLines: ReturnType<typeof ligne>[]) => ({
  originalDiscountCents,
  originalLines,
  issuedLines: [],
  issuedDiscountCents: 0,
})

describe("L107 — remise d'un avoir et déplacement", () => {
  const facture = base(3000, [ligne("service", 10000), ligne("travel", 2000)])
  it("le déplacement n'est pas remisé : 70 € rendus pour la prestation, 20 € pour le trajet", () => {
    expect(creditNoteDiscountCents(facture, [ligne("service", 10000)])).toBe(3000)
    expect(creditNoteDiscountCents(facture, [ligne("travel", 2000)])).toBe(0)
  })
  it("remise manuelle supérieure aux prestations : elle porte aussi sur le déplacement", () => {
    const manuelle = base(11000, [ligne("service", 10000), ligne("travel", 2000)])
    expect(creditNoteDiscountCents(manuelle, manuelle.originalLines)).toBe(11000)
  })
  it("3 lignes de 100 €, remise 100 €, une ligne gardée : 33,33 € de remise", () => {
    const trois = base(10000, [ligne("service", 10000, 3)])
    expect(creditNoteDiscountCents(trois, [ligne("service", 10000)])).toBe(3333)
  })
  it("brouillon incomplet : le message dit où le trouver, aussi depuis la fin de visite", () => {
    expect(draftBlockedMessage(["l'adresse du client"])).toBe(
      "Impossible d'émettre la facture : complétez l'adresse du client sur la facture en brouillon (menu Factures), puis enregistrez. Un règlement déjà reçu se saisit ensuite sur la facture émise.",
    )
  })
  it("écran de l'avoir : même calcul que le serveur, remise en lecture seule", () => {
    const ecran = readFileSync("components/admin/invoice-editor.tsx", "utf8")
    expect(ecran).toContain("creditNoteDiscountCents(readiness.creditBasis, lines)")
    expect(ecran).toContain("readOnly={isCredit}\n                  className={`w-24")
    expect(ecran).toContain("disabled={issuing || !readiness.creditBasis}")
  })
})
