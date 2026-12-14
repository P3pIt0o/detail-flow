"use server"

/**
 * ============================================================================
 *  ACTIONS SERVEUR — CHECKOUT CLIENT (paiement d'une réservation)
 * ============================================================================
 *  Le tenant est TOUJOURS résolu depuis la requête (jamais fourni par le
 *  client). Le montant est recalculé/relu en base côté serveur. Le client ne
 *  transmet que le bookingId, qui est borné au tenant courant.
 * ============================================================================
 */

import { headers } from "next/headers"
import { resolveRequestTenant } from "@/lib/tenant"
import { createBookingCheckout, bookingHasPaidPayment } from "@/lib/payments/queries"
import { getCompanyPaymentConfig } from "@/lib/payments/queries"
import { canUseFeature } from "@/lib/licensing/enforce"
import { withTenant } from "@/lib/tenant-link"
import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookings } from "@/lib/db/schema"
import { isPromoRateLimited } from "@/lib/booking/rate-limit"
import { resolveCheckoutType } from "@/lib/payments/mode"
import { sendGiftConfirmedEmails } from "@/lib/email/notifications"
import { safeSyncLeadFromBooking } from "@/lib/leads/server"
import { canOperateGiftCards } from "@/lib/gift-cards/checkout"
import { getCardByCode, getGiftCardSettings, hasAnyGiftCard } from "@/lib/gift-cards/queries"
import {
  GIFT_CARD_GENERIC_ERROR,
  GIFT_STRIPE_MIN_CENTS,
  computeCoverage,
  computeOnSiteCoverage,
  computeRemainingCents,
  isUsableCard,
  normalizeGiftCode,
} from "@/lib/gift-cards/logic"
import { checkoutReturnPath } from "@/lib/booking-link/tunnel"
import {
  bookingPaymentMode,
  giftOnlyInsufficient,
  isDepositSettled,
  isGiftCardOnly,
  readBookingDeposit,
} from "@/lib/booking/deposit"

async function absoluteUrl(path: string): Promise<string> {
  const h = await headers()
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000"
  const proto = h.get("x-forwarded-proto") ?? (host.includes("localhost") ? "http" : "https")
  return `${proto}://${host}${path}`
}

export type StartCheckoutResult =
  | { ok: true; clientSecret: string; connectedAccountId: string }
  | { ok: true; alreadyPaid: true }
  | { ok: true; giftCovered: true; giftCents: number; remainingCents: number; paymentType: "deposit" | "full_payment" }
  | { ok: false; error: string }

/**
 * Démarre (ou reprend) la session de paiement embarquée pour une réservation.
 * Renvoie le clientSecret Stripe + le compte connecté (nécessaire à Stripe.js
 * en mode Connect). Idempotent : si déjà payé, on le signale.
 */
export async function startBookingCheckout(
  bookingId: number,
  chosenType?: "deposit" | "full_payment",
  giftCardCode?: string,
  /** L108 : drapeau « tunnel » (retour sous /r/<slug>). Jamais une URL : le chemin est construit ici. */
  returnTo?: "tunnel",
): Promise<StartCheckoutResult> {
  const tenant = await resolveRequestTenant()
  if (!tenant) return { ok: false, error: "Tenant introuvable." }
  if (!Number.isInteger(bookingId) || bookingId <= 0) return { ok: false, error: "Réservation invalide." }
  // Choix client borné aux deux valeurs connues (le mode tenant fait autorité
  // côté serveur ; ce choix n'a d'effet qu'en mode "choice").
  const safeChosen = chosenType === "deposit" || chosenType === "full_payment" ? chosenType : undefined

  // Contrôle de licence (feature online_payments) — droit d'UTILISER le
  // paiement en ligne. LEGACY (licensePlan = NULL) => autorisé (inchangé).
  // Ne modifie aucune configuration Stripe : bloque uniquement le démarrage
  // d'un NOUVEAU paiement quand la licence explicite ne l'inclut pas.
  if (!(await canUseFeature(tenant.id, "online_payments"))) {
    return { ok: false, error: "Paiements indisponibles." }
  }

  const cfg = await getCompanyPaymentConfig(tenant.id)
  if (!cfg?.stripeAccountId) return { ok: false, error: "Paiements indisponibles." }

  // Le retour Stripe atterrit sur le domaine où le tenant est porté par
  // `?tenant=<slug>` (domaine racine). Sans ce paramètre, le middleware ne pose
  // pas `x-tenant-slug`, `resolveRequestTenant()` renvoie null et la page de
  // retour tombe en 404. On reconduit donc le slug résolu CÔTÉ SERVEUR (jamais
  // un companyId/slug fourni par le navigateur). Sur un vrai sous-domaine, le
  // paramètre est simplement redondant et sans effet. Le placeholder
  // {CHECKOUT_SESSION_ID} reste intact (withTenant n'encode que la valeur tenant).
  // L108 : en tunnel, retour sous `/r/<slug du tenant résolu>` ; toute autre valeur → retour standard.
  const returnUrl = await absoluteUrl(
    returnTo === "tunnel"
      ? checkoutReturnPath(returnTo, tenant.slug, bookingId)
      : withTenant(`/reservation/paiement/${bookingId}/retour?session_id={CHECKOUT_SESSION_ID}`, tenant.slug),
  )
  // L74 — carte cadeau : le code n'est tenté qu'après limitation anti-devinette.
  // D2 : décocher la vente ne bloque pas les cartes déjà vendues ou ajoutées à la main.
  let safeGiftCode: string | undefined
  if (typeof giftCardCode === "string" && giftCardCode.trim()) {
    if (await isPromoRateLimited(await headers())) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
    if (!normalizeGiftCode(giftCardCode)) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
    safeGiftCode = giftCardCode.trim().slice(0, 40)
  }
  const res = await createBookingCheckout({
    bookingId,
    companyId: tenant.id,
    returnUrl,
    chosenType: safeChosen,
    giftCardCode: safeGiftCode,
  })
  if (!res.ok) return { ok: false, error: res.error }
  if ("alreadyPaid" in res) return { ok: true, alreadyPaid: true }
  if ("giftCovered" in res) {
    // Aucun paiement Stripe : client ET pro prévenus ici (non bloquant), CRM synchronisé.
    await sendGiftConfirmedEmails(bookingId).catch(() => {})
    await syncLeadAfterGift(tenant.id, bookingId)
    return {
      ok: true,
      giftCovered: true,
      giftCents: res.giftCents,
      remainingCents: res.remainingCents,
      paymentType: res.paymentType,
    }
  }

  return { ok: true, clientSecret: res.clientSecret, connectedAccountId: cfg.stripeAccountId }
}

/** CRM prospects après confirmation par carte : jamais bloquant. */
async function syncLeadAfterGift(companyId: number, bookingId: number): Promise<void> {
  try {
    if (!(await canUseFeature(companyId, "leads_crm"))) return
    const [b] = await db
      .select({ email: bookings.customerEmail, phone: bookings.customerPhone })
      .from(bookings)
      .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, companyId)))
      .limit(1)
    if (!b) return
    await safeSyncLeadFromBooking({
      companyId,
      bookingId,
      status: "confirmed",
      customerEmail: b.email,
      customerPhone: b.phone,
    })
  } catch (e) {
    console.log("[v0] gift-cards: synchro CRM échouée:", e instanceof Error ? e.message : e)
  }
}

/** Vrai si le champ « J'ai une carte cadeau » doit être proposé (D1, D2). */
export async function giftCardsEnabledForCheckout(): Promise<boolean> {
  const tenant = await resolveRequestTenant()
  if (!tenant) return false
  if (!(await canOperateGiftCards(tenant.id))) return false
  return (await getGiftCardSettings(tenant.id)).enabled || (await hasAnyGiftCard(tenant.id))
}

export type GiftCardPreview =
  | { ok: true; coveredCents: number; stripeCents: number; remainingCents: number }
  | { ok: false; error: string }

/**
 * Aperçu (sans réserver) de la couverture d'une carte pour CETTE réservation.
 * Message identique pour code inconnu / autre pro / expiré / désactivé.
 */
export async function previewGiftCard(
  bookingId: number,
  code: string,
  chosenType?: "deposit" | "full_payment",
): Promise<GiftCardPreview> {
  const tenant = await resolveRequestTenant()
  if (!tenant || !Number.isInteger(bookingId) || bookingId <= 0) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
  if (await isPromoRateLimited(await headers())) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
  if (!(await canOperateGiftCards(tenant.id))) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
  const card = await getCardByCode(tenant.id, code)
  if (!card || !isUsableCard(card, new Date())) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
  const cfg = await getCompanyPaymentConfig(tenant.id)
  if (!cfg?.canCollect) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
  const [b] = await db
    .select({ total: bookings.totalCents, deposit: bookings.depositCents, status: bookings.status })
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, tenant.id)))
    .limit(1)
  if (!b) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
  // L185 — virement ou « Pas d'acompte » : même règle que `createBookingCheckout`.
  const deposit = await readBookingDeposit(db, tenant.id, bookingId)
  if (isDepositSettled(deposit.status, b.status)) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
  const mode = await bookingPaymentMode(db, tenant.id, cfg.paymentMode)
  if (isGiftCardOnly({ mode, depositStatus: deposit.status, depositCents: b.deposit })) {
    const only = computeOnSiteCoverage({ balanceCents: card.balanceCents, totalCents: b.total })
    if (!only.ok) return { ok: false, error: only.error }
    const asked = Math.min(b.deposit, b.total)
    if (only.coveredCents < asked) return { ok: false, error: giftOnlyInsufficient(asked) }
    return {
      ok: true,
      coveredCents: only.coveredCents,
      stripeCents: 0,
      remainingCents: computeRemainingCents({ totalCents: b.total, onlineCents: 0, giftCents: only.coveredCents }),
    }
  }
  const safeChosen = chosenType === "deposit" || chosenType === "full_payment" ? chosenType : undefined
  const type = resolveCheckoutType(cfg.paymentMode, safeChosen)
  if (!type) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
  const due = type === "deposit" ? Math.min(b.deposit, b.total) : b.total
  // D4 — montant en ligne sous le minimum Stripe : la carte s'applique sur le total.
  const cov =
    due < GIFT_STRIPE_MIN_CENTS
      ? computeOnSiteCoverage({ balanceCents: card.balanceCents, totalCents: b.total })
      : computeCoverage({ balanceCents: card.balanceCents, amountDueCents: due })
  if (!cov.ok) return { ok: false, error: cov.error }
  return {
    ok: true,
    coveredCents: cov.coveredCents,
    stripeCents: cov.stripeCents,
    // Reste à payer sur place après la carte et le paiement en ligne.
    remainingCents: computeRemainingCents({
      totalCents: b.total,
      onlineCents: cov.stripeCents,
      giftCents: cov.coveredCents,
    }),
  }
}

/** Statut de paiement d'une réservation (borné au tenant). */
export async function isBookingPaid(bookingId: number): Promise<boolean> {
  const tenant = await resolveRequestTenant()
  if (!tenant) return false
  return bookingHasPaidPayment(bookingId, tenant.id)
}
