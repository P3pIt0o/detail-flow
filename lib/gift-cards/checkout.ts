import "server-only"
import { sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { getCompanyPaymentConfig, getStripeAccountIdForCompany } from "@/lib/payments/queries"
import { canUseFeature } from "@/lib/licensing/enforce"
import { usesLegacyBookingWizard } from "@/lib/company/publication-shared"
import { getPaymentProvider } from "@/lib/payments/providers"
import {
  GIFT_PURCHASE_KIND,
  GIFT_STRIPE_MIN_CENTS,
  buildGiftPurchaseIdempotencyKey,
  cleanText,
  isValidEmail,
  validatePurchaseAmount,
} from "./logic"
import {
  applyGiftPurchaseRefund,
  attachPurchaseSession,
  cancelPurchaseBySession,
  createPendingPurchase,
  findCompanyIdByStripeAccount,
  fulfillGiftCardPurchase,
  getGiftCardSettings,
  isPurchaseFullyRefunded,
  recordGiftCardIncident,
} from "./queries"
import { sendGiftCardEmails } from "./email"

/**
 * L74 — Achat d'une carte cadeau : Stripe Connect du pro. AUCUNE commission
 * DetailFlow sur la vente d'une carte, quelle que soit l'offre (décision de
 * Clément) : ni `application_fee`, ni écriture au registre de commission.
 */

/**
 * D1 — vente, ajout manuel et utilisation exigent les MÊMES conditions : droit
 * « paiements en ligne » et compte Stripe prêt à encaisser.
 */
export async function canOperateGiftCards(companyId: number): Promise<boolean> {
  if (!(await canUseFeature(companyId, "online_payments"))) return false
  const cfg = await getCompanyPaymentConfig(companyId)
  if (!cfg?.canCollect || !cfg.stripeAccountId) return false
  // Tunnels historiques (Spirit ACS, Rozan), masqués du menu : refusés aussi côté serveur.
  const res = await db.execute(sql`SELECT "customSiteKey" FROM companies WHERE id = ${companyId}`)
  return !usesLegacyBookingWizard((res.rows[0] as { customSiteKey?: string | null } | undefined)?.customSiteKey)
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
  if (!cfg || !cfg.canCollect || !cfg.stripeAccountId || !(await canOperateGiftCards(companyId))) {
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

  const coRes = await db.execute(sql`SELECT currency, name FROM companies WHERE id = ${companyId} LIMIT 1`)
  const co = coRes.rows[0] as { currency: string | null; name: string } | undefined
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

  let created: { externalId: string; clientSecret: string }
  try {
    created = await provider.createPayment({
      connectedAccountId: cfg.stripeAccountId,
      amountCents: amount.amountCents,
      currency,
      // Aucune commission sur la vente d'une carte cadeau.
      applicationFeeCents: 0,
      description: `Carte cadeau — ${co.name}`,
      metadata: {
        kind: GIFT_PURCHASE_KIND,
        purchaseId: String(purchaseId),
        companyId: String(companyId),
        type: "full_payment",
      },
      returnUrl: input.returnUrl,
      expiresInMinutes: 30,
      idempotencyKey: buildGiftPurchaseIdempotencyKey({ companyId, purchaseId }),
    })
  } catch (e) {
    await failPurchase(companyId, purchaseId)
    console.log("[v0] gift-cards: échec création Stripe:", (e as Error).message)
    return { ok: false, error: "Impossible de préparer le paiement. Veuillez réessayer." }
  }

  try {
    if (!(await attachPurchaseSession(companyId, purchaseId, created.externalId))) throw new Error("purchase_not_pending")
  } catch (e) {
    console.log("[v0] gift-cards: rattachement session refusé:", (e as Error).message)
    // La session n'est pas transmise (elle expirera) : achat annulé.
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
  payment_intent?: string | { id?: string | null } | null
  amount_total?: number | null
  currency?: string | null
  metadata?: Record<string, string> | null
}

/**
 * Achat PAYÉ mais aucune carte créée : incident durable (unique par session),
 * rattaché au pro propriétaire du compte Stripe de l'événement SIGNÉ, jamais au
 * `companyId` des métadonnées. Compte inconnu : alerte dans les journaux seulement.
 */
async function recordPurchaseNotApplied(session: GiftSession, eventAccount: string | null, outcome: string): Promise<void> {
  console.error("[ALERTE] webhook gift: paiement encaissé sans carte créée", { outcome, session: session.id })
  const ownerId = await findCompanyIdByStripeAccount(eventAccount)
  if (ownerId == null) return
  await recordGiftCardIncident({
    companyId: ownerId,
    bookingId: null,
    externalId: session.id,
    kind: "purchase_not_applied",
    amountCents: typeof session.amount_total === "number" ? session.amount_total : null,
  })
}

/**
 * Remboursements faits AVANT la création de la carte (l'achat en attente n'avait
 * pas encore d'identifiant de paiement) : relus chez Stripe sur le compte du pro
 * et appliqués, chacun une seule fois par identifiant. Échec de lecture → erreur
 * (Stripe rejoue l'événement ; la carte n'est pas recréée).
 */
async function applyRefundsReceivedBeforeCard(accountId: string, paymentIntentId: string | null): Promise<void> {
  if (!paymentIntentId) return
  const provider = getPaymentProvider("stripe")
  if (!provider?.listSucceededRefunds) throw new Error("gift_card_refund_check_unavailable")
  const refunds = await provider.listSucceededRefunds(paymentIntentId, accountId)
  for (const r of refunds) {
    await applyGiftPurchaseRefund({
      connectedAccountId: accountId,
      paymentIntentId,
      refundId: r.externalRefundId,
      amountCents: r.amountCents,
    })
  }
}

/** Identifiant du paiement Stripe, que `payment_intent` soit une chaîne ou un objet développé. */
function readPaymentIntentId(pi: GiftSession["payment_intent"]): string | null {
  if (typeof pi === "string" && pi.length > 0) return pi
  if (pi && typeof pi === "object" && typeof pi.id === "string" && pi.id.length > 0) return pi.id
  return null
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
  // Non payé : rien n'a été encaissé, aucun incident.
  if (session.payment_status !== "paid") return { outcome: "ignored" }
  const companyId = Number.parseInt(session.metadata?.companyId ?? "", 10)
  const purchaseId = Number.parseInt(session.metadata?.purchaseId ?? "", 10)
  if (!Number.isInteger(companyId) || !Number.isInteger(purchaseId)) {
    await recordPurchaseNotApplied(session, eventAccount, "ignored")
    return { outcome: "ignored" }
  }
  const tenantAccountId = await getStripeAccountIdForCompany(companyId)
  // Égalité exigée : un événement sans compte n'est PAS accepté pour un achat de carte.
  if (!tenantAccountId || eventAccount !== tenantAccountId) {
    await recordPurchaseNotApplied(session, eventAccount, "account_mismatch")
    return { outcome: "account_mismatch" }
  }
  const paymentIntentId = readPaymentIntentId(session.payment_intent)
  if (!paymentIntentId) {
    // Payé sans identifiant de paiement : un remboursement ne pourrait jamais être
    // rapproché de la carte. Aucune carte, incident durable, erreur (Stripe réessaie).
    await recordPurchaseNotApplied(session, eventAccount, "missing_payment_intent")
    throw new Error("gift_card_purchase_not_applied:missing_payment_intent")
  }
  const res = await fulfillGiftCardPurchase({
    companyId,
    purchaseId,
    externalId: session.id,
    paymentIntentId,
    amountTotalCents: typeof session.amount_total === "number" ? session.amount_total : null,
    currency: typeof session.currency === "string" ? session.currency : null,
  })
  if (res.outcome === "unknown" || res.outcome === "amount_mismatch") {
    // Paiement reçu mais aucune carte créée : incident durable, puis erreur
    // (500 → Stripe réessaie) au lieu d'un 200 silencieux.
    await recordPurchaseNotApplied(session, eventAccount, res.outcome)
    throw new Error("gift_card_purchase_not_applied:" + res.outcome)
  }
  if (res.outcome === "ignored") {
    await recordPurchaseNotApplied(session, eventAccount, res.outcome)
    return { outcome: res.outcome }
  }
  // Remboursements arrivés avant la carte : appliqués AVANT tout e-mail. Une carte
  // remboursée en totalité n'est plus envoyée (l'envoi exige un achat « payé »).
  await applyRefundsReceivedBeforeCard(tenantAccountId, paymentIntentId)
  if (await isPurchaseFullyRefunded(companyId, purchaseId)) return { outcome: res.outcome }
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
