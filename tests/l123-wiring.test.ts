import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L123 — branchement des notifications : webhook de paiement (Stripe simulé),
 * annulation par le client, création sans paiement en ligne, demande spéciale.
 */

const h = vi.hoisted(() => ({
  event: null as unknown,
  processed: new Set<string>(),
  tenantAccount: "acct_A" as string | null,
  notify: vi.fn(async (_e: unknown) => {}),
  cancel: { ok: true, bookingId: 10 } as { ok: boolean; bookingId?: number; code?: string },
}))

vi.mock("@/lib/push/notify", () => ({ notifyPushEvent: h.notify }))
vi.mock("@/lib/payments/stripe-client", () => ({
  getStripe: () => ({ webhooks: { constructEvent: () => h.event } }),
}))
vi.mock("@/lib/payments/queries", () => ({
  hasProcessedEvent: vi.fn(async (id: string) => h.processed.has(id)),
  markEventProcessed: vi.fn(async (id: string) => void h.processed.add(id)),
  settlePaymentPaid: vi.fn(async () => {}),
  settlePaymentCancelled: vi.fn(async () => {}),
  getStripeAccountIdForCompany: vi.fn(async () => h.tenantAccount),
  syncConnectAccountFlagsByAccountId: vi.fn(async () => {}),
}))
vi.mock("@/lib/email/notifications", () => ({
  sendPaymentReceivedEmails: vi.fn(async () => {}),
  sendRefundConfirmationEmail: vi.fn(async () => {}),
  sendCustomerCancellationEmails: vi.fn(async () => {}),
}))
vi.mock("@/lib/payments/refunds", () => ({ applyStripeRefundEvent: vi.fn() }))
vi.mock("@/lib/payments/platform-fee-ledger", () => ({
  consumePlatformFeeReservation: vi.fn(async () => {}),
  releasePlatformFeeByExternalId: vi.fn(async () => {}),
}))
vi.mock("@/lib/payments/financials", () => ({
  syncStripePaymentFinancials: vi.fn(async () => {}),
  syncStripePaymentFinancialsByPaymentIntent: vi.fn(async () => ({ status: "ok" })),
}))
vi.mock("@/lib/db", () => ({ db: {} }))
vi.mock("@/lib/gift-cards/checkout", () => ({
  isGiftCardSession: () => false,
  processGiftCardCheckoutPaid: vi.fn(async () => {}),
  processGiftCardCheckoutExpired: vi.fn(async () => {}),
}))
vi.mock("@/lib/gift-cards/queries", () => ({
  applyGiftPurchaseRefund: vi.fn(async () => {}),
  consumeRedemptionBySession: vi.fn(async () => "none"),
  isBookingCancelled: vi.fn(async () => false),
  recordGiftCardIncident: vi.fn(async () => {}),
  releaseRedemptionBySession: vi.fn(async () => {}),
}))
vi.mock("@/lib/customer-subscriptions/payments", () => ({
  handleCustomerSubscriptionWebhook: vi.fn(async () => ({ handled: false })),
  isRetryableWebhookError: () => false,
}))
vi.mock("@/lib/customer-subscriptions/stripe", () => ({ createCustomerSubscriptionStripePort: () => ({}) }))
vi.mock("@/lib/customer-subscriptions/errors", () => ({ CustomerSubscriptionError: class extends Error {} }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/tenant", () => ({ resolveRequestTenant: vi.fn(async () => ({ id: 1 })) }))
vi.mock("@/lib/booking/cancel", () => ({ cancelBookingByToken: vi.fn(async () => h.cancel) }))

import { POST } from "@/app/api/payments/webhook/route"
import { cancelMyBookingAction } from "@/app/(site)/reservation/gerer/actions"
import { settlePaymentPaid } from "@/lib/payments/queries"

function paidEvent(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    type: "checkout.session.completed",
    account: "acct_A",
    data: { object: { id: "cs_1", payment_status: "paid", payment_intent: "pi_1", metadata: { companyId: "1", bookingId: "10" } } },
    ...over,
  }
}

function req() {
  return new Request("https://app.test/api/payments/webhook", {
    method: "POST",
    headers: { "stripe-signature": "sig" },
    body: "{}",
  }) as unknown as Parameters<typeof POST>[0]
}

beforeEach(() => {
  vi.clearAllMocks()
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test"
  h.processed = new Set()
  h.tenantAccount = "acct_A"
  h.notify.mockImplementation(async () => {})
})

describe("webhook de paiement", () => {
  it("paiement de réservation encaissé → une notification « booking_paid » après l'encaissement", async () => {
    h.event = paidEvent("evt_1")
    const res = await POST(req())
    expect(res.status).toBe(200)
    expect(h.notify).toHaveBeenCalledWith({ kind: "booking_paid", companyId: 1, bookingId: 10 })
    expect(vi.mocked(settlePaymentPaid).mock.invocationCallOrder[0]).toBeLessThan(h.notify.mock.invocationCallOrder[0])
  })

  it("webhook rejoué : ignoré avant tout envoi", async () => {
    h.event = paidEvent("evt_2")
    await POST(req())
    await POST(req())
    expect(h.notify).toHaveBeenCalledTimes(1)
  })

  it("compte connecté d'un autre tenant : ni paiement ni notification", async () => {
    h.event = paidEvent("evt_3", { account: "acct_B" })
    expect((await POST(req())).status).toBe(200)
    expect(settlePaymentPaid).not.toHaveBeenCalled()
    expect(h.notify).not.toHaveBeenCalled()
  })

  it("échec de notification : le paiement reste traité (200, événement marqué)", async () => {
    h.notify.mockRejectedValueOnce(new Error("boom"))
    h.event = paidEvent("evt_4")
    const res = await POST(req())
    expect(res.status).toBe(200)
    expect(h.processed.has("evt_4")).toBe(true)
  })

  it("paiement non abouti : aucune notification", async () => {
    h.event = paidEvent("evt_5", {
      data: { object: { id: "cs_1", payment_status: "unpaid", metadata: { companyId: "1", bookingId: "10" } } },
    })
    await POST(req())
    expect(h.notify).not.toHaveBeenCalled()
  })
})

describe("annulation par le client", () => {
  it("notifie l'entreprise du lien (tenant serveur), échec sans effet sur l'annulation", async () => {
    h.cancel = { ok: true, bookingId: 10 }
    h.notify.mockRejectedValueOnce(new Error("boom"))
    expect(await cancelMyBookingAction("tok")).toEqual({ ok: true })
    expect(h.notify).toHaveBeenCalledWith({ kind: "booking_cancelled", companyId: 1, bookingId: 10 })
  })

  it("annulation refusée : aucune notification", async () => {
    h.cancel = { ok: false, code: "already_cancelled" }
    await cancelMyBookingAction("tok")
    expect(h.notify).not.toHaveBeenCalled()
  })
})

describe("création et demande (code source)", () => {
  const read = (p: string) => readFileSync(p, "utf8")

  it("création : notification seulement sans paiement en ligne, avec le tenant serveur", () => {
    const src = read("app/(site)/reservation/actions.ts")
    const block = src.slice(src.indexOf("if (!requiresOnlinePayment) {"), src.indexOf("if (paymentsReady) {"))
    expect(block).toContain('notifyPushEvent({ kind: "booking_created", companyId, bookingId: result.id })')
    expect(src.match(/notifyPushEvent\(/g)).toHaveLength(1)
  })

  it("demande : notification dans la fonction gardée par notifiedAt", () => {
    const src = read("app/(site)/demande/actions.ts")
    const fn = src.slice(src.indexOf("async function notifyProfessionalOnce"), src.indexOf("export type AssociatePhotoState"))
    expect(fn).toContain("if (!claimed[0]) return")
    expect(fn).toContain('notifyPushEvent({ kind: "custom_request", companyId, requestId })')
    expect(src.match(/notifyPushEvent\(/g)).toHaveLength(1)
  })
})
