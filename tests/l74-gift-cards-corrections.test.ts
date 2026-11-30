import { describe, it, expect, vi } from "vitest"

vi.mock("server-only", () => ({}))

import {
  computeOnSiteCoverage,
  computeRemainingCents,
  invoiceGiftSettlementCents,
} from "@/lib/gift-cards/logic"
import { buildCheckoutAttemptKey } from "@/lib/payments/platform-fee-ledger-logic"
import { isGiftPurchaseRateLimited } from "@/lib/booking/rate-limit"
import { buildAdminNavGroups } from "@/lib/admin/nav"
import { paymentReceivedClientEmail, proNotificationEmail, type BookingEmailData } from "@/lib/email/templates"
import { formatPrice } from "@/lib/format"

const booking: BookingEmailData = {
  reference: "DF-1042",
  customerName: "Léa",
  date: "2026-12-02",
  startTime: "09:00",
  endTime: "11:00",
  totalDurationMin: 120,
  address: "Atelier",
  items: [{ serviceName: "Lavage", vehicleTypeName: "Citadine", priceCents: 18000 }],
  servicesCents: 18000,
  optionsCents: 0,
  travelFeeCents: 0,
  totalCents: 18000,
  depositCents: 6000,
  businessName: "Atelier Démo",
}

describe("L74 — reste à payer avec carte cadeau (B1, B3)", () => {
  it("total 180, carte 50, Stripe 10 : reste 120, jamais négatif", () => {
    expect(computeRemainingCents({ totalCents: 18000, onlineCents: 1000, giftCents: 5000 })).toBe(12000)
    expect(computeRemainingCents({ totalCents: 5000, onlineCents: 5000, giftCents: 5000 })).toBe(0)
  })

  it("facture : la part carte couverte par l'acompte déjà déduit n'est pas comptée deux fois", () => {
    expect(invoiceGiftSettlementCents({ giftCents: 5000, depositCents: 6000, totalCents: 18000 })).toBe(0)
    expect(invoiceGiftSettlementCents({ giftCents: 10000, depositCents: 6000, totalCents: 18000 })).toBe(4000)
    expect(invoiceGiftSettlementCents({ giftCents: 18000, depositCents: 0, totalCents: 18000 })).toBe(18000)
  })

  it("e-mails client et pro : part carte et reste affichés ; rien sans carte", () => {
    const gift = { giftCents: 5000, onlineCents: 1000, remainingCents: 12000 }
    for (const html of [
      proNotificationEmail({ ...booking, gift }).html,
      paymentReceivedClientEmail({ ...booking, gift }, { amountCents: 1000, isDeposit: false, remainingCents: 12000 }).html,
    ]) {
      expect(html).toContain("Réglé par carte cadeau")
      expect(html).toContain("Reste à payer sur place")
      expect(html).toContain(formatPrice(12000))
    }
    expect(proNotificationEmail(booking).html).not.toContain("carte cadeau")
  })
})

describe("L74 — acompte nul (D4)", () => {
  it("la carte s'applique sur le total, sans Stripe ni minimum", () => {
    expect(computeOnSiteCoverage({ balanceCents: 5000, totalCents: 8000 })).toEqual({
      ok: true,
      coveredCents: 5000,
      stripeCents: 0,
      fullyCovered: true,
    })
    expect(computeOnSiteCoverage({ balanceCents: 0, totalCents: 8000 }).ok).toBe(false)
  })
})

describe("L74 — session expirée jamais resservie (M3)", () => {
  const base = { companyId: 1, bookingId: 2, type: "deposit", grossAmountCents: 1000, now: new Date(0) }

  it("un nouveau hold change la clé ; sans carte, la clé historique est inchangée", () => {
    expect(buildCheckoutAttemptKey({ ...base, giftRedemptionId: 7 })).not.toBe(
      buildCheckoutAttemptKey({ ...base, giftRedemptionId: 8 }),
    )
    expect(buildCheckoutAttemptKey(base)).toBe("checkout:1:2:deposit:1000:0")
  })
})

describe("L74 — limite d'achat (M4)", () => {
  const production = { NODE_ENV: "production", VERCEL_ENV: "production" }
  const headers = new Headers()

  it("panne ou règle absente : refus en production, passage ailleurs", async () => {
    const broken = async () => {
      throw new Error("down")
    }
    const missing = async () => ({ rateLimited: false, error: "not-found" })
    for (const check of [broken, missing]) {
      expect(await isGiftPurchaseRateLimited(headers, { check, env: production })).toBe(true)
      expect(await isGiftPurchaseRateLimited(headers, { check, env: {} })).toBe(false)
    }
    expect(await isGiftPurchaseRateLimited(headers, { check: async () => ({ rateLimited: false }), env: production })).toBe(
      false,
    )
  })

  it("la règle Firewall à créer à la main est documentée avec son identifiant exact (mise en production)", async () => {
    const { readFileSync } = await import("node:fs")
    const { GIFT_PURCHASE_RATE_LIMIT_ID } = await import("@/lib/booking/rate-limit")
    const envDoc = readFileSync(`${process.cwd()}/.env.example`, "utf8")
    expect(envDoc).toContain(`« ${GIFT_PURCHASE_RATE_LIMIT_ID} »`)
    expect(envDoc).toMatch(/vente en ligne est refusée en Production/)
  })
})

describe("L74 — menu admin (M9)", () => {
  it("« Cartes cadeaux » dans le groupe Gestion", () => {
    const groups = buildAdminNavGroups({ intent: null, customSiteKey: null })
    const gestion = groups.find((g) => g.id === "gestion")
    expect(gestion?.items.map((i) => i.href)).toContain("/admin/cartes-cadeaux")
  })
})
