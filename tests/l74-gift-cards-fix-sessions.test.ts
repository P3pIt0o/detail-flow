import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { shouldExpireAllPendingSessions } from "@/lib/gift-cards/logic"

/**
 * L74 — expiration des sessions Stripe au démarrage d'un paiement.
 * - revue sécurité @0eeae3f : sans code de carte, jamais d'expiration des sessions
 *   plein tarif (un anonyme ne coupe pas le paiement d'un autre client).
 * - revue sécurité @6e1bf76c : un FAUX code au bon format ne doit pas non plus
 *   expirer quoi que ce soit. La carte est lue (bornée au tenant) AVANT toute
 *   expiration ; seule une carte existante, active et non expirée l'autorise.
 */
const NOW = new Date("2026-12-01T10:00:00Z")
const FUTURE = new Date("2027-12-01T10:00:00Z")
const PAST = new Date("2026-11-01T10:00:00Z")

describe("L74 — expiration des sessions Stripe au démarrage d'un paiement", () => {
  it("carte existante, active, non expirée : toutes les sessions ouvertes sont expirées (B1)", () => {
    expect(shouldExpireAllPendingSessions({ status: "active", expiresAt: FUTURE }, NOW)).toBe(true)
  })

  it("carte active dont le solde est déjà réservé sur cette réservation (rechargement) : expiration autorisée", () => {
    // Le solde n'est pas regardé ici : holdGiftCard le contrôle ensuite, sous verrou.
    expect(shouldExpireAllPendingSessions({ status: "active", expiresAt: FUTURE }, NOW)).toBe(true)
  })

  it("faux code (carte introuvable), carte désactivée ou expirée : aucune session expirée", () => {
    expect(shouldExpireAllPendingSessions(null, NOW)).toBe(false)
    expect(shouldExpireAllPendingSessions(undefined, NOW)).toBe(false)
    expect(shouldExpireAllPendingSessions({ status: "disabled", expiresAt: FUTURE }, NOW)).toBe(false)
    expect(shouldExpireAllPendingSessions({ status: "active", expiresAt: PAST }, NOW)).toBe(false)
  })

  it("createBookingCheckout lit la carte AVANT d'expirer une session, et refuse un faux code sans rien expirer", () => {
    const src = readFileSync(join(process.cwd(), "lib/payments/queries.ts"), "utf8")
    expect(src).not.toMatch(/hasAnyGiftCard/)
    const fn = src.slice(src.indexOf("export async function createBookingCheckout"))
    const lookup = fn.indexOf("getCardByCode(companyId, input.giftCardCode)")
    const refuse = fn.indexOf("return { ok: false, error: GIFT_CARD_GENERIC_ERROR }")
    const expire = fn.indexOf("await expireHeldGiftSessions(")
    expect(lookup).toBeGreaterThan(-1)
    expect(refuse).toBeGreaterThan(lookup)
    expect(expire).toBeGreaterThan(refuse)
    expect(fn).toMatch(/shouldExpireAllPendingSessions\(card, /)
  })
})
