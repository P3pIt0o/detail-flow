import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { shouldExpireAllPendingSessions } from "@/lib/gift-cards/logic"

/**
 * L74 — revue sécurité @0eeae3f (MAJEUR) : un appel public SANS code de carte ne
 * doit jamais expirer chez Stripe les sessions plein tarif d'une réservation
 * (sinon un anonyme coupe le paiement en cours d'un autre client en bouclant
 * sur les bookingId). Seules les sessions liées à un hold de carte sont expirées.
 */
describe("L74 — expiration des sessions Stripe au démarrage d'un paiement", () => {
  it("avec un code de carte : toutes les sessions ouvertes sont expirées (B1)", () => {
    expect(shouldExpireAllPendingSessions("CADEAU-ABCD-EFGH")).toBe(true)
  })

  it("sans code (vide, null, absent, espaces) : jamais toutes les sessions", () => {
    expect(shouldExpireAllPendingSessions(undefined)).toBe(false)
    expect(shouldExpireAllPendingSessions(null)).toBe(false)
    expect(shouldExpireAllPendingSessions("")).toBe(false)
    expect(shouldExpireAllPendingSessions("   ")).toBe(false)
  })

  it("createBookingCheckout ne dépend plus de l'existence d'une carte chez le pro", () => {
    const src = readFileSync(join(process.cwd(), "lib/payments/queries.ts"), "utf8")
    expect(src).not.toMatch(/hasAnyGiftCard/)
    expect(src).toMatch(/expireHeldGiftSessions\([^)]*shouldExpireAllPendingSessions\(input\.giftCardCode\)/)
  })
})
