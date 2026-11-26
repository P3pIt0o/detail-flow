import "server-only"
import { eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { companies } from "@/lib/db/schema"
import { getCompanyPaymentConfig, getStripeAccountIdForCompany } from "@/lib/payments/queries"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getPaymentProvider } from "@/lib/payments/providers"
import { getDefaultPlatformFeeBps } from "@/lib/payments/config"
import {
  attachExternalPaymentId,
  consumePlatformFeeReservation,
  releasePlatformFeeReservation,
  reservePlatformFee,
  type PlatformFeeReservation,
} from "@/lib/payments/platform-fee-ledger"
import { buildGiftCheckoutIdempotencyKey, buildGiftPurchaseAttemptKey } from "@/lib/payments/platform-fee-ledger-logic"
import {
  GIFT_PURCHASE_KIND,
  GIFT_STRIPE_MIN_CENTS,
  cleanText,
  isValidEmail,
  validatePurchaseAmount,
} from "./logic"
import {
  attachPurchaseSession,
  cancelPurchaseBySession,
  createPendingPurchase,
  fulfillGiftCardPurchase,
  getGiftCardSettings,
} from "./queries"
import { sendGiftCardEmails } from "./email"

/** L74 — Achat d'une carte cadeau : Stripe Connect du pro, commission = règle existante. */

/**
 * D1 — vente, ajout manuel et utilisation exigent les MÊMES conditions : droit
 * « paiements en ligne » et compte Stripe prêt à encaisser.
 */
export async function canOperateGiftCards(companyId: number): Promise<boolean> {
  if (!(await canUseFeature(companyId, "online_payments"))) return false
  const cfg = await getCompanyPaymentConfig(companyId)
  return Boolean(cfg?.canCollect && cfg.stripeAccountId)
}

/** Vrai si le pro vend des cartes ET peut encaisser (affichage du bouton public). */
export async function isGiftCardSaleAvailable(companyId: number): Promise<boolean> {
  const settings = await getGiftCardSettings(companyId)
  if (!settings.enabled) return false
  return canOperateGiftCards(companyId)
}

export type StartGiftPurchaseInput = {
  companyId: number
  amountCents: unknown
  buyerName: unknown
  buyerEmail: unknown
  recipientName: unknown
  recipientEmail: unknown
  message: unknown
  returnUrl: string
}

export type StartGiftPurchaseResult =
  | { ok: true; clientSecret: string; connectedAccountId: string }
  | { ok: false; error: string }

export async function startGiftCardPurchase(input: StartGiftPurchaseInput): Promise<StartGiftPurchaseResult> {
  const { companyId } = input
  // Droit : cartes activées par le pro + D1 (paiements en ligne et Stripe prêt).
  const settings = await getGiftCardSettings(companyId)
  if (!settings.enabled) return { ok: false, error: "Les cartes cadeaux ne sont pas disponibles." }
  const cfg = await getCompanyPaymentConfig(companyId)
  if (!cfg || !cfg.canCollect || !cfg.stripeAccountId || !(await canUseFeature(companyId, "online_payments"))) {
    return { ok: false, error: "Les cartes cadeaux ne sont pas disponibles." }
  }

  // Montant relu/validé côté serveur contre les réglages du pro.
  const amount = validatePurchaseAmount(settings, input.amountCents)
  if (!amount.ok) return { ok: false, error: amount.error }
  if (amount.amountCents < GIFT_STRIPE_MIN_CENTS) return { ok: false, error: "Montant invalide." }

  const buyerName = cleanText(input.buyerName, 120)
  const recipientName = cleanText(input.recipientName, 120)
  const message = cleanText(input.message, 500) || null
  const buyerEmail = typeof input.buyerEmail === "string" ? input.buyerEmail.trim() : ""
  const recipientRaw = typeof input.recipientEmail === "string" ? input.recipientEmail.trim() : ""
  if (!buyerName) return { ok: false, error: "Indiquez votre nom." }
  if (!recipientName) return { ok: false, error: "Indiquez le nom du bénéficiaire." }
  if (!isValidEmail(buyerEmail)) return { ok: false, error: "Votre adresse e-mail n'est pas valide." }
  if (recipientRaw && !isValidEmail(recipientRaw)) return { ok: false, error: "L'e-mail du bénéficiaire n'est pas valide." }

  const provider = getPaymentProvider("stripe")
  if (!provider) return { ok: false, error: "Fournisseur de paiement indisponible." }

  const [co] = await db.select({ currency: companies.currency, name: companies.name }).from(companies).where(eq(companies.id, companyId)).limit(1)
  if (!co) return { ok: false, error: "Les cartes cadeaux ne sont pas disponibles." }
  const currency = co.currency || "EUR"

  const purchaseId = await createPendingPurchase({
    companyId,
    amountCents: amount.amountCents,
    currency,
    buyerName,
    buyerEmail,
    recipientName,
    recipientEmail: recipientRaw || null,
    message,
  })
  if (purchaseId == null) {
    return { ok: false, error: "Trop de paiements sont en cours. Merci de réessayer dans quelques minutes." }
  }

  // Commission : même registre plafonné que les réservations, clé propre à l'achat.
  let reservation: PlatformFeeReservation
  try {
    reservation = await reservePlatformFee({
      companyId,
      attemptKey: buildGiftPurchaseAttemptKey({ companyId, purchaseId }),
      type: "full_payment",
      grossAmountCents: amount.amountCents,
      fallbackFeeBps: await getDefaultPlatformFeeBps(),
    })
  } catch (e) {
    console.log("[v0] gift-cards: réservation commission impossible:", (e as Error).message)
    await failPurchase(companyId, purchaseId)
    return { ok: false, error: "Les paiements en ligne sont momentanément indisponibles." }
  }

  let created: { externalId: string; clientSecret: string }
  try {
    created = await provider.createPayment({
      connectedAccountId: cfg.stripeAccountId,
      amountCents: amount.amountCents,
      currency,
      applicationFeeCents: reservation.feeCents,
      description: `Carte cadeau — ${co.name}`,
      metadata: {
        kind: GIFT_PURCHASE_KIND,
        purchaseId: String(purchaseId),
        companyId: String(companyId),
        type: "full_payment",
      },
      returnUrl: input.returnUrl,
      expiresInMinutes: 30,
      idempotencyKey: buildGiftCheckoutIdempotencyKey(reservation.reservationId),
    })
  } catch (e) {
    if (reservation.created) {
      await releasePlatformFeeReservation({
        reservationId: reservation.reservationId,
        companyId,
        reason: "stripe_create_failed",
      }).catch(() => {})
    }
    await failPurchase(companyId, purchaseId)
    console.log("[v0] gift-cards: échec création Stripe:", (e as Error).message)
    return { ok: false, error: "Impossible de préparer le paiement. Veuillez réessayer." }
  }

  try {
    await attachExternalPaymentId({ reservationId: reservation.reservationId, companyId, externalPaymentId: created.externalId })
    if (!(await attachPurchaseSession(companyId, purchaseId, created.externalId))) throw new Error("purchase_not_pending")
  } catch (e) {
    console.log("[v0] gift-cards: rattachement session refusé:", (e as Error).message)
    // La session n'est pas transmise : commission rendue, achat annulé.
    await releasePlatformFeeReservation({
      reservationId: reservation.reservationId,
      companyId,
      reason: "attach_failed",
    }).catch(() => {})
    await failPurchase(companyId, purchaseId)
    return { ok: false, error: "Impossible de préparer le paiement. Veuillez réessayer." }
  }

  return { ok: true, clientSecret: created.clientSecret, connectedAccountId: cfg.stripeAccountId }
}

async function failPurchase(companyId: number, purchaseId: number): Promise<void> {
  await db
    .execute(sql`UPDATE gift_card_purchases SET status = 'cancelled' WHERE id = ${purchaseId} AND "companyId" = ${companyId} AND status = 'pending'`)
    .catch(() => {})
}

/* -------------------------------------------------------------------------- */
/*  Webhook                                                                   */
/* -------------------------------------------------------------------------- */

type GiftSession = {
  id: string
  payment_status?: string
  payment_intent?: string | null
  amount_total?: number | null
  metadata?: Record<string, string> | null
}

export function isGiftCardSession(session: { metadata?: Record<string, string> | null }): boolean {
  return session.metadata?.kind === GIFT_PURCHASE_KIND
}

/**
 * checkout.session.completed / async_payment_succeeded d'un ACHAT de carte.
 * La carte n'est créée qu'après `payment_status = paid`, que si `event.account`
 * correspond au compte Stripe du tenant, et une seule fois (rejeu → "already").
 */
export async function processGiftCardCheckoutPaid(
  session: GiftSession,
  eventAccount: string | null,
): Promise<{ outcome: string }> {
  const companyId = Number.parseInt(session.metadata?.companyId ?? "", 10)
  const purchaseId = Number.parseInt(session.metadata?.purchaseId ?? "", 10)
  if (session.payment_status !== "paid" || !Number.isInteger(companyId) || !Number.isInteger(purchaseId)) {
    return { outcome: "ignored" }
  }
  const tenantAccountId = await getStripeAccountIdForCompany(companyId)
  // Égalité exigée : un événement sans compte n'est PAS accepté pour un achat de carte.
  if (!tenantAccountId || eventAccount !== tenantAccountId) {
    console.log("[v0] webhook gift: event.account ne correspond pas au tenant", { companyId })
    return { outcome: "account_mismatch" }
  }
  const res = await fulfillGiftCardPurchase({
    companyId,
    purchaseId,
    externalId: session.id,
    paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : null,
    amountTotalCents: typeof session.amount_total === "number" ? session.amount_total : null,
  })
  if (res.outcome === "unknown" || res.outcome === "amount_mismatch") {
    // Paiement reçu mais aucune carte créée : on lève l'erreur (500 → Stripe
    // réessaie et l'incident reste visible) au lieu d'un 200 silencieux.
    console.error("[ALERTE] webhook gift: paiement encaissé sans carte créée", { outcome: res.outcome, companyId, purchaseId })
    throw new Error("gift_card_purchase_not_applied:" + res.outcome)
  }
  if (res.outcome === "ignored") {
    console.log("[v0] webhook gift: achat non appliqué", { outcome: res.outcome, companyId, purchaseId })
    return { outcome: res.outcome }
  }
  // Commission déjà réservée avant Stripe : on la fige (idempotent).
  await consumePlatformFeeReservation({ externalPaymentId: session.id, companyId })
  // E-mails : état durable par destinataire → jamais renvoyés. Un envoi échoué lève
  // (500 → Stripe rejoue l'événement, la carte n'est pas recréée) pour être retenté.
  if (!(await sendGiftCardEmails(companyId, purchaseId))) throw new Error("gift_card_email_not_sent")
  return { outcome: res.outcome }
}

/** checkout.session.expired d'un achat : achat annulé (aucune carte). */
export async function processGiftCardCheckoutExpired(session: GiftSession, eventAccount: string | null): Promise<void> {
  const companyId = Number.parseInt(session.metadata?.companyId ?? "", 10)
  if (!Number.isInteger(companyId)) return
  const tenantAccountId = await getStripeAccountIdForCompany(companyId)
  if (!tenantAccountId || eventAccount !== tenantAccountId) return
  await cancelPurchaseBySession(companyId, session.id)
}
