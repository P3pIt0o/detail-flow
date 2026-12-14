import "server-only"
import { db } from "@/lib/db"
import { payments, paymentEvents, companies, bookings } from "@/lib/db/schema"
import { and, desc, eq, notInArray, sql } from "drizzle-orm"
import { getPaymentProvider } from "./providers"
import { getDefaultPlatformFeeBps } from "./config"
import { type PaymentType } from "./types"
import { resolveCommercialCommission } from "@/lib/billing/commercial-rules"
import {
  attachExternalPaymentId,
  releasePlatformFeeByExternalId,
  releasePlatformFeeReservation,
  reservePlatformFee,
  type PlatformFeeReservation,
} from "./platform-fee-ledger"
import { buildCheckoutIdempotencyKey } from "./platform-fee-ledger-logic"
import { normalizePaymentMode, resolveCheckoutType, type PaymentMode } from "./mode"
import { canUseFeature } from "@/lib/licensing/enforce"
import { safeSyncLeadFromBooking } from "@/lib/leads/server"
import {
  GIFT_ONLY_CODE_REQUIRED,
  bookingPaymentMode,
  giftOnlyInsufficient,
  isDepositSettled,
  isGiftCardOnly,
  readBookingDeposit,
  writeDepositReceived,
} from "@/lib/booking/deposit"
import {
  attachRedemptionSession,
  bookingHasGiftRedemption,
  confirmBookingWithGiftCard,
  getBookingGiftState,
  getBookingGiftSummary,
  getCardByCode,
  holdGiftCard,
  listHeldRedemptionSessions,
  releaseHeldRedemptionsForBooking,
  releaseRedemption,
} from "@/lib/gift-cards/queries"
import {
  GIFT_CARD_GENERIC_ERROR,
  GIFT_PAYMENT_BUSY_ERROR,
  GIFT_STRIPE_MIN_CENTS,
  computeRemainingCents,
  shouldExpireAllPendingSessions,
} from "@/lib/gift-cards/logic"
import { getStripe } from "./stripe-client"

/**
 * L74 — avant de remplacer/retirer un hold de carte cadeau, les sessions Stripe
 * qui lui sont rattachées sont EXPIRÉES chez Stripe : une ancienne session ne
 * peut plus être payée sans que la carte soit débitée. Si une session ne peut
 * être expirée (déjà payée ou en cours de paiement) → on refuse (false).
 */
async function expireHeldGiftSessions(
  companyId: number,
  bookingId: number,
  stripeAccountId: string,
  /** Une carte entre en jeu : TOUTES les sessions ouvertes sont expirées, plein tarif compris. */
  includeAllPending: boolean,
): Promise<string[] | null> {
  const sessionIds = new Set(await listHeldRedemptionSessions(companyId, bookingId))
  if (includeAllPending) {
    const pending = await db
      .select({ externalPaymentId: payments.externalPaymentId })
      .from(payments)
      .where(and(eq(payments.bookingId, bookingId), eq(payments.companyId, companyId), eq(payments.status, "pending")))
    for (const p of pending) if (p.externalPaymentId) sessionIds.add(p.externalPaymentId)
  }
  if (sessionIds.size === 0) return []
  const stripe = getStripe()
  for (const id of sessionIds) {
    try {
      await stripe.checkout.sessions.expire(id, {}, { stripeAccount: stripeAccountId })
    } catch {
      try {
        const s = await stripe.checkout.sessions.retrieve(id, {}, { stripeAccount: stripeAccountId })
        if (s.status !== "expired") return null
      } catch {
        return null
      }
    }
    // Commission rendue tout de suite : sinon la même clé d'idempotence ressortirait
    // la session expirée (le webhook d'expiration est idempotent).
    await releasePlatformFeeByExternalId({ externalPaymentId: id, companyId, reason: "checkout_replaced" })
  }
  return [...sessionIds]
}

/**
 * L74 — réservation annulée, supprimée ou revue à la baisse : les sessions encore
 * payables sont expirées et le solde réservé rendu. Sans carte liée : rien (règle
 * 14). Jamais bloquant : un paiement déjà en cours est traité par le webhook.
 */
export async function closeBookingGiftSessions(companyId: number, bookingId: number): Promise<void> {
  try {
    if (!(await bookingHasGiftRedemption(companyId, bookingId))) return
    const cfg = await getCompanyPaymentConfig(companyId)
    if (!cfg?.stripeAccountId) return
    const expired = await expireHeldGiftSessions(companyId, bookingId, cfg.stripeAccountId, true)
    if (expired) await releaseHeldRedemptionsForBooking(companyId, bookingId, expired)
  } catch (e) {
    console.log("[v0] closeBookingGiftSessions:", (e as Error).message)
  }
}

/* -------------------------------------------------------------------------- */
/*  Configuration paiement d'un tenant                                        */
/* -------------------------------------------------------------------------- */

export type CompanyPaymentConfig = {
  companyId: number
  provider: string | null
  stripeAccountId: string | null
  stripeChargesEnabled: boolean
  stripeDetailsSubmitted: boolean
  paymentsEnabled: boolean
  paymentMode: PaymentMode
  platformFeeBps: number
  /** Vrai si tout est prêt pour encaisser un client en ligne. */
  canCollect: boolean
}

/**
 * Charge la config paiement d'une entreprise + le taux de commission résolu.
 * `companyId` DOIT provenir du tenant résolu côté serveur (jamais du client).
 */
export async function getCompanyPaymentConfig(companyId: number): Promise<CompanyPaymentConfig | null> {
  const [c] = await db
    .select({
      id: companies.id,
      provider: companies.paymentProvider,
      stripeAccountId: companies.stripeAccountId,
      stripeChargesEnabled: companies.stripeChargesEnabled,
      stripeDetailsSubmitted: companies.stripeDetailsSubmitted,
      paymentsEnabled: companies.paymentsEnabled,
      paymentMode: companies.paymentMode,
      platformFeeBps: companies.platformFeeBps,
      billingMode: companies.billingMode,
      licensePlan: companies.licensePlan,
    })
    .from(companies)
    .where(eq(companies.id, companyId))
    .limit(1)
  if (!c) return null

  const defaultBps = await getDefaultPlatformFeeBps()
  const feeBps = resolveCommercialCommission(c, defaultBps).feeBps
  const mode = normalizePaymentMode(c.paymentMode)
  const canCollect =
    c.paymentsEnabled &&
    mode !== "none" &&
    c.provider === "stripe" &&
    Boolean(c.stripeAccountId) &&
    c.stripeChargesEnabled

  return {
    companyId: c.id,
    provider: c.provider,
    stripeAccountId: c.stripeAccountId,
    stripeChargesEnabled: c.stripeChargesEnabled,
    stripeDetailsSubmitted: c.stripeDetailsSubmitted,
    paymentsEnabled: c.paymentsEnabled,
    paymentMode: mode,
    platformFeeBps: feeBps,
    canCollect,
  }
}

/* -------------------------------------------------------------------------- */
/*  Lecture des paiements (toujours borné par companyId — isolation tenant)   */
/* -------------------------------------------------------------------------- */

export async function listPaymentsForBooking(bookingId: number, companyId: number) {
  return db
    .select()
    .from(payments)
    .where(and(eq(payments.bookingId, bookingId), eq(payments.companyId, companyId)))
    .orderBy(desc(payments.createdAt))
}

/** Vrai si la réservation possède déjà un paiement encaissé. */
export async function bookingHasPaidPayment(bookingId: number, companyId: number): Promise<boolean> {
  const [row] = await db
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.bookingId, bookingId), eq(payments.companyId, companyId), eq(payments.status, "paid")))
    .limit(1)
  return Boolean(row)
}

export type BookingPaymentReturnInfo = {
  paid: boolean
  reference: string
  date: string
  startTime: string
  totalCents: number
  /** Montant encaissé (0 tant qu'aucun paiement "paid"). */
  paidCents: number
  type: PaymentType | null
  /** Solde restant à régler sur place (acompte ou carte cadeau partielle). */
  remainingCents: number
  /** L74 — part réglée par carte cadeau. */
  giftCents: number
}

/**
 * Informations d'affichage de la page de retour, STRICTEMENT bornées au tenant
 * (companyId issu du contexte serveur) + au bookingId : une réservation d'un
 * autre tenant renvoie `null` (aucune fuite inter-tenant). Le statut payé fait
 * foi via la table `payments` (alimentée par le webhook signé), jamais via
 * `session_id` de l'URL.
 */
export async function getBookingPaymentReturnInfo(
  bookingId: number,
  companyId: number,
): Promise<BookingPaymentReturnInfo | null> {
  const [booking] = await db
    .select({
      reference: bookings.reference,
      date: bookings.date,
      startTime: bookings.startTime,
      totalCents: bookings.totalCents,
    })
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, companyId)))
    .limit(1)
  if (!booking) return null

  const [pay] = await db
    .select({ grossAmountCents: payments.grossAmountCents, type: payments.type })
    .from(payments)
    .where(and(eq(payments.bookingId, bookingId), eq(payments.companyId, companyId), eq(payments.status, "paid")))
    .orderBy(desc(payments.createdAt))
    .limit(1)

  const paidCents = pay?.grossAmountCents ?? 0
  const type = (pay?.type as PaymentType | undefined) ?? null
  const giftCents = (await getBookingGiftSummary(companyId, bookingId)).cents
  // Réglée par carte seule (aucun paiement Stripe) : la page confirme aussi.
  const paid = Boolean(pay) || giftCents > 0
  const remainingCents =
    type === "deposit" || giftCents > 0
      ? computeRemainingCents({ totalCents: booking.totalCents, onlineCents: paidCents, giftCents })
      : 0

  return {
    paid,
    giftCents,
    reference: booking.reference,
    date: typeof booking.date === "string" ? booking.date : String(booking.date),
    startTime: booking.startTime,
    totalCents: booking.totalCents,
    paidCents,
    type,
    remainingCents,
  }
}

/* -------------------------------------------------------------------------- */
/*  Création d'un checkout pour une réservation                               */
/* -------------------------------------------------------------------------- */

export type CreateCheckoutResult =
  | { ok: true; clientSecret: string; amountCents: number; type: PaymentType }
  | { ok: true; alreadyPaid: true }
  /** L74 — la carte évite Stripe : réservation confirmée, `remainingCents` à payer sur place. */
  | { ok: true; giftCovered: true; giftCents: number; remainingCents: number; paymentType: PaymentType }
  | { ok: false; error: string }

/**
 * Crée une session de paiement pour une réservation.
 * SÉCURITÉ : le montant est TOUJOURS relu depuis la réservation en base
 * (jamais fourni par le client), et le compte Stripe est celui du tenant.
 */
export async function createBookingCheckout(input: {
  bookingId: number
  companyId: number
  returnUrl: string
  /** Choix client (mode "choice" uniquement) — revalidé côté serveur. */
  chosenType?: PaymentType | null
  /** L74 — code de carte cadeau saisi (relu et validé côté serveur, borné au tenant). */
  giftCardCode?: string | null
}): Promise<CreateCheckoutResult> {
  const { bookingId, companyId, returnUrl, chosenType } = input

  const cfg = await getCompanyPaymentConfig(companyId)
  if (!cfg || !cfg.canCollect || !cfg.stripeAccountId) {
    return { ok: false, error: "Les paiements en ligne ne sont pas disponibles." }
  }

  // Réservation bornée au tenant (isolation stricte). Devise = celle du tenant.
  const [booking] = await db
    .select({
      id: bookings.id,
      reference: bookings.reference,
      totalCents: bookings.totalCents,
      depositCents: bookings.depositCents,
      status: bookings.status,
      currency: companies.currency,
    })
    .from(bookings)
    .innerJoin(companies, eq(companies.id, bookings.companyId))
    .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, companyId)))
    .limit(1)
  if (!booking) return { ok: false, error: "Réservation introuvable." }
  const currency = booking.currency || "EUR"

  if (await bookingHasPaidPayment(bookingId, companyId)) return { ok: true, alreadyPaid: true }
  const giftState = await getBookingGiftState(companyId, bookingId)
  if (giftState.consumed) return { ok: true, alreadyPaid: true }

  // L185 — virement ou « Pas d'acompte » : seule la carte cadeau, jamais de paiement par carte.
  const deposit = await readBookingDeposit(db, companyId, bookingId)
  if (isDepositSettled(deposit.status, booking.status)) return { ok: true, alreadyPaid: true }
  const giftOnly = isGiftCardOnly({
    mode: await bookingPaymentMode(db, companyId, cfg.paymentMode),
    depositStatus: deposit.status,
    depositCents: booking.depositCents,
  })
  if (giftOnly && !input.giftCardCode) return { ok: false, error: GIFT_ONLY_CODE_REQUIRED }

  // Le TYPE encaissé fait autorité côté serveur (mode tenant) ; en mode "choice"
  // seul, le choix client est pris en compte après revalidation (jamais de
  // confiance aveugle). `null` = aucun paiement applicable.
  const type = giftOnly
    ? booking.depositCents > 0
      ? "deposit"
      : "full_payment"
    : resolveCheckoutType(cfg.paymentMode, chosenType)
  if (!type) return { ok: false, error: "Les paiements en ligne ne sont pas disponibles." }
  // L'acompte n'excède JAMAIS le total (garde-fou même si le réglage dépasse).
  const amountCents =
    type === "deposit" ? Math.min(booking.depositCents, booking.totalCents) : booking.totalCents
  // D4 — montant en ligne sous le minimum Stripe : la carte s'applique sur le total.
  // L185 — carte cadeau seule : elle s'applique aussi sur le total.
  const onSiteOnly =
    Boolean(input.giftCardCode) && (giftOnly || amountCents < GIFT_STRIPE_MIN_CENTS) && booking.totalCents > 0
  if (!onSiteOnly && (giftOnly || !amountCents || amountCents <= 0)) {
    return { ok: false, error: "Montant à payer invalide." }
  }

  const provider = getPaymentProvider("stripe")
  if (!provider) return { ok: false, error: "Fournisseur de paiement indisponible." }

  // L74 — carte cadeau : le solde est RÉSERVÉ (hold) avant Stripe ; Stripe ne
  // facture que le reste. Sans code, d'éventuels holds précédents sont rendus.
  let giftRedemptionId: number | null = null
  let stripeAmountCents = amountCents
  // Avec un code : la carte est lue (bornée au tenant) AVANT toute expiration ; un
  // faux code est refusé sans rien expirer. Sans code : seules les sessions liées
  // à un hold sont expirées (appel public).
  let expireAll = false
  if (input.giftCardCode) {
    const card = await getCardByCode(companyId, input.giftCardCode).catch(() => null)
    // Aucune carte sur une réservation annulée.
    if (booking.status === "cancelled" || !shouldExpireAllPendingSessions(card, new Date())) {
      return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
    }
    expireAll = true
  }
  const expired = await expireHeldGiftSessions(companyId, bookingId, cfg.stripeAccountId, expireAll)
  if (expired === null) return { ok: false, error: GIFT_PAYMENT_BUSY_ERROR }
  if (input.giftCardCode) {
    const hold = await holdGiftCard({
      companyId,
      bookingId,
      rawCode: input.giftCardCode,
      amountDueCents: onSiteOnly ? booking.totalCents : amountCents,
      onSiteOnly,
      expiredSessionIds: expired,
    })
    if (!hold.ok) return { ok: false, error: hold.error }
    giftRedemptionId = hold.redemptionId
    stripeAmountCents = hold.stripeCents
    // L185 — la carte doit couvrir au moins l'acompte demandé ; sinon rien n'est débité.
    if (giftOnly && hold.coveredCents < Math.min(booking.depositCents, booking.totalCents)) {
      await releaseRedemption(companyId, hold.redemptionId)
      return { ok: false, error: giftOnlyInsufficient(Math.min(booking.depositCents, booking.totalCents)) }
    }
    if (hold.fullyCovered) {
      const confirmed = await confirmBookingWithGiftCard({ companyId, bookingId, redemptionId: hold.redemptionId })
      if (!confirmed) {
        await releaseRedemption(companyId, hold.redemptionId)
        return { ok: false, error: "Impossible d'appliquer la carte cadeau. Veuillez réessayer." }
      }
      if (giftOnly && booking.depositCents > 0) {
        await writeDepositReceived(db, companyId, bookingId, new Date()).catch(() =>
          console.error("[acompte] réception par carte cadeau non enregistrée", { bookingId }),
        )
      }
      // Les sessions expirées n'ont plus de ligne « en attente » à conserver.
      await db
        .delete(payments)
        .where(and(eq(payments.bookingId, bookingId), eq(payments.companyId, companyId), eq(payments.status, "pending")))
      return {
        ok: true,
        giftCovered: true,
        paymentType: type,
        giftCents: hold.coveredCents,
        remainingCents: computeRemainingCents({
          totalCents: booking.totalCents,
          onlineCents: 0,
          giftCents: hold.coveredCents,
        }),
      }
    }
  } else if (!(await releaseHeldRedemptionsForBooking(companyId, bookingId, expired))) {
    return { ok: false, error: GIFT_PAYMENT_BUSY_ERROR }
  }
  const releaseGiftHold = async () => {
    if (giftRedemptionId != null) {
      await releaseRedemption(companyId, giftRedemptionId).catch((e) =>
        console.log("[v0] createBookingCheckout: libération carte cadeau échouée:", (e as Error).message),
      )
    }
  }

  // Nettoie les tentatives non payées précédentes (aucun argent déplacé) pour
  // n'avoir qu'une seule ligne "pending" par réservation. Les réservations de
  // commission de ces sessions restent tracées (platform_fee_reservations) et
  // sont libérées à leur expiration Stripe.
  await db
    .delete(payments)
    .where(and(eq(payments.bookingId, bookingId), eq(payments.companyId, companyId), eq(payments.status, "pending")))

  // Commission plafonnée par mois civil : réservée ATOMIQUEMENT (verrou du
  // compteur mensuel) AVANT Stripe. Fail closed si la réservation échoue.
  let reservation: PlatformFeeReservation
  try {
    reservation = await reservePlatformFee({
      companyId,
      bookingId,
      type,
      grossAmountCents: stripeAmountCents,
      giftRedemptionId,
      fallbackFeeBps: await getDefaultPlatformFeeBps(),
    })
  } catch (e) {
    await releaseGiftHold()
    console.log("[v0] createBookingCheckout: réservation commission impossible:", (e as Error).message)
    return { ok: false, error: "Les paiements en ligne sont momentanément indisponibles." }
  }

  let created: { externalId: string; clientSecret: string }
  try {
    created = await provider.createPayment({
      connectedAccountId: cfg.stripeAccountId,
      amountCents: stripeAmountCents,
      currency,
      // Montant EXACT réservé : jamais recalculé après la réservation.
      applicationFeeCents: reservation.feeCents,
      description: `Réservation ${booking.reference}`,
      metadata: {
        bookingId: String(bookingId),
        companyId: String(companyId),
        type,
        // Vérifié au webhook : carte attendue mais non débitée → incident.
        ...(giftRedemptionId != null ? { giftRedemptionId: String(giftRedemptionId) } : {}),
      },
      returnUrl,
      idempotencyKey: buildCheckoutIdempotencyKey(reservation.reservationId),
    })
  } catch (e) {
    await releaseGiftHold()
    // Seul le créateur de la réservation la libère (un double clic qui l'a
    // réutilisée ne libère jamais la réservation d'une autre requête).
    if (reservation.created) {
      await releasePlatformFeeReservation({
        reservationId: reservation.reservationId,
        companyId,
        reason: "stripe_create_failed",
      }).catch((releaseError) =>
        console.log("[v0] createBookingCheckout: libération commission échouée:", (releaseError as Error).message),
      )
    }
    console.log("[v0] createBookingCheckout: échec création Stripe:", (e as Error).message)
    return { ok: false, error: "Impossible de préparer le paiement. Veuillez réessayer." }
  }

  try {
    await attachExternalPaymentId({ reservationId: reservation.reservationId, companyId, externalPaymentId: created.externalId })
  } catch (e) {
    // Réservation libérée entre-temps : la session n'est PAS transmise au client
    // (elle ne peut donc pas être payée et expirera).
    await releaseGiftHold()
    console.log("[v0] createBookingCheckout: rattachement session refusé:", (e as Error).message)
    return { ok: false, error: "Impossible de préparer le paiement. Veuillez réessayer." }
  }
  if (giftRedemptionId != null && !(await attachRedemptionSession(companyId, giftRedemptionId, created.externalId))) {
    // Hold disparu : la session au prix réduit est expirée et jamais transmise.
    await getStripe()
      .checkout.sessions.expire(created.externalId, {}, { stripeAccount: cfg.stripeAccountId })
      .catch(() => {})
    await releasePlatformFeeByExternalId({ externalPaymentId: created.externalId, companyId, reason: "gift_hold_lost" })
    return { ok: false, error: GIFT_PAYMENT_BUSY_ERROR }
  }

  await db
    .insert(payments)
    .values({
      companyId,
      bookingId,
      provider: "stripe",
      externalPaymentId: created.externalId,
      type,
      status: "pending",
      currency,
      grossAmountCents: stripeAmountCents,
      platformFeeBps: reservation.feeBps,
      platformFeeAmountCents: reservation.feeCents,
    })
    .onConflictDoNothing({ target: [payments.provider, payments.externalPaymentId] })

  return { ok: true, clientSecret: created.clientSecret, amountCents: stripeAmountCents, type }
}

/* -------------------------------------------------------------------------- */
/*  Traitement webhook — IDEMPOTENT                                           */
/* -------------------------------------------------------------------------- */

/**
 * Vrai si l'événement a DÉJÀ été traité avec succès (à ignorer).
 * Contrairement à un "claim" en amont, on n'enregistre l'événement qu'APRÈS
 * succès (voir `markEventProcessed`) : un retry Stripe consécutif à une erreur
 * de traitement pourra donc bien retraiter l'événement.
 */
export async function hasProcessedEvent(eventId: string): Promise<boolean> {
  const [row] = await db
    .select({ eventId: paymentEvents.eventId })
    .from(paymentEvents)
    .where(eq(paymentEvents.eventId, eventId))
    .limit(1)
  return Boolean(row)
}

/** Marque un événement comme définitivement traité (appelé après succès). */
export async function markEventProcessed(eventId: string, provider: string, type?: string): Promise<void> {
  await db
    .insert(paymentEvents)
    .values({ eventId, provider, type: type ?? null })
    .onConflictDoNothing({ target: paymentEvents.eventId })
}

/**
 * Synchronise les drapeaux d'état d'un compte connecté (account.updated).
 * Borné par `stripeAccountId` : l'appelant a vérifié que ce compte appartient
 * bien au tenant. Renvoie le nombre de lignes mises à jour (0 = compte inconnu).
 */
export async function syncConnectAccountFlagsByAccountId(input: {
  stripeAccountId: string
  chargesEnabled: boolean
  detailsSubmitted: boolean
  payoutsEnabled: boolean
}): Promise<number> {
  const res = await db
    .update(companies)
    .set({
      stripeChargesEnabled: input.chargesEnabled,
      stripeDetailsSubmitted: input.detailsSubmitted,
      stripePayoutsEnabled: input.payoutsEnabled,
      updatedAt: new Date(),
    })
    .where(eq(companies.stripeAccountId, input.stripeAccountId))
    .returning({ id: companies.id })
  return res.length
}

/**
 * Renvoie le `stripeAccountId` enregistré pour un tenant (ou null).
 * Sert à vérifier que `event.account` correspond bien au compte du tenant
 * mentionné dans les métadonnées (défense anti-usurpation de compte).
 */
export async function getStripeAccountIdForCompany(companyId: number): Promise<string | null> {
  const [row] = await db
    .select({ stripeAccountId: companies.stripeAccountId })
    .from(companies)
    .where(eq(companies.id, companyId))
    .limit(1)
  return row?.stripeAccountId ?? null
}

/**
 * Résultat de `settlePaymentPaid`.
 * - `justPaid` : true UNIQUEMENT lorsque CE traitement a fait passer le paiement
 *   de "pending" à "paid". C'est la clé d'idempotence des effets de bord (email)
 *   basée sur le vrai changement d'état — un webhook rejoué (ou un second
 *   événement pour une réservation déjà payée) renvoie `false` → aucun doublon.
 * - `amountCents` / `type` : montant encaissé et nature du paiement, exposés pour
 *   les notifications (jamais recalculés côté navigateur).
 */
export type SettlePaidResult = {
  justPaid: boolean
  amountCents: number | null
  type: PaymentType | null
}

/**
 * Marque un paiement encaissé et confirme la réservation associée.
 * Borné par companyId + bookingId (issus des métadonnées vérifiées).
 * Idempotent : ne repasse jamais un paiement déjà "paid" et le signale via
 * `justPaid=false`.
 */
export async function settlePaymentPaid(input: {
  externalId: string
  companyId: number
  bookingId: number
  paymentIntentId?: string | null
}): Promise<SettlePaidResult> {
  const { externalId, companyId, bookingId, paymentIntentId } = input
  // L74 — avec une carte cadeau, une réservation annulée ou terminée garde son statut.
  const keepClosedStatus = await bookingHasGiftRedemption(companyId, bookingId)
  const settleResult = await db.transaction(async (tx) => {
    const [pay] = await tx
      .select({
        id: payments.id,
        status: payments.status,
        grossAmountCents: payments.grossAmountCents,
        type: payments.type,
      })
      .from(payments)
      .where(
        and(
          eq(payments.provider, "stripe"),
          eq(payments.externalPaymentId, externalId),
          eq(payments.companyId, companyId),
          eq(payments.bookingId, bookingId),
        ),
      )
      .limit(1)
    if (!pay) return { justPaid: false, amountCents: null, type: null }

    // Transition ATOMIQUE pending→paid : le WHERE status='pending' + le verrou
    // de ligne Postgres garantissent qu'un seul traitement concurrent obtient la
    // ligne. `justPaid` est donc fiable même si deux webhooks arrivent en même
    // temps (checkout.session.completed + async_payment_succeeded). Le `meta`
    // est FUSIONNÉ (||) pour ne jamais écraser d'éventuels statuts d'email.
    const updated = await tx
      .update(payments)
      .set({
        status: "paid",
        paidAt: new Date(),
        ...(paymentIntentId
          ? {
              meta: sql`coalesce(${payments.meta}, '{}'::jsonb) || ${JSON.stringify({ paymentIntentId })}::jsonb`,
            }
          : {}),
      })
      .where(and(eq(payments.id, pay.id), eq(payments.status, "pending")))
      .returning({ id: payments.id })

    const justPaid = updated.length > 0
    if (justPaid) {
      // La réservation passe à "confirmed" (réutilise le workflow de statuts).
      await tx
        .update(bookings)
        .set({ status: "confirmed" })
        .where(
          and(
            eq(bookings.id, bookingId),
            eq(bookings.companyId, companyId),
            keepClosedStatus ? notInArray(bookings.status, ["cancelled", "completed"]) : undefined,
          ),
        )
    }

    return { justPaid, amountCents: pay.grossAmountCents, type: pay.type as PaymentType }
  })

  // CRM prospects (non bloquant, feature-gated) : un acompte payé confirme le
  // rendez-vous → le prospect lié progresse (APPOINTMENT_BOOKED). Toute erreur
  // est isolée : le règlement du paiement n'est jamais compromis.
  if (settleResult.justPaid) {
    try {
      if (await canUseFeature(companyId, "leads_crm")) {
        const [b] = await db
          .select({ email: bookings.customerEmail, phone: bookings.customerPhone })
          .from(bookings)
          .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, companyId)))
          .limit(1)
        await safeSyncLeadFromBooking({
          companyId,
          bookingId,
          status: "confirmed",
          customerEmail: b?.email ?? null,
          customerPhone: b?.phone ?? null,
        })
      }
    } catch {
      // isolé : ne jamais casser le règlement du paiement
    }
  }
  return settleResult
}

/* -------------------------------------------------------------------------- */
/*  Idempotence DURABLE des emails de paiement (persistée dans payments.meta) */
/* -------------------------------------------------------------------------- */

export type PaymentEmailRecipient = "client" | "pro"
/** Cycle de vie d'un email : en cours / envoyé / échoué (réessayable) / invalide. */
export type PaymentEmailState = "sending" | "sent" | "failed" | "invalid"

export type PaymentEmailClaim = {
  claimed: boolean
  paymentId: number | null
  amountCents: number | null
  type: PaymentType | null
}

/**
 * Réclame ATOMIQUEMENT l'envoi d'un email pour un destinataire du dernier
 * paiement "paid" d'une réservation (borné companyId + bookingId).
 *
 * - Pose l'état "sending" UNIQUEMENT si l'état courant est réclamable (absent ou
 *   "failed"). Grâce au verrou de ligne Postgres, deux webhooks concurrents ne
 *   peuvent jamais réclamer le même destinataire → aucun email en double.
 * - "sent" et "invalid" ne sont jamais re-réclamés.
 * - "failed" est réclamable → reprise sur erreur lors d'un rejeu Stripe.
 *
 * Persistance DURABLE dans `payments.meta` (jsonb existant), sans table dédiée
 * ni migration. Les logs ne servent que d'observabilité, jamais d'historique.
 */
export async function claimPaymentEmail(input: {
  bookingId: number
  companyId: number
  recipient: PaymentEmailRecipient
}): Promise<PaymentEmailClaim> {
  const { bookingId, companyId } = input
  // Garde-fou : clé strictement whitelizée (jamais interpolée librement).
  const key: PaymentEmailRecipient = input.recipient === "pro" ? "pro" : "client"
  const res = await db.execute(sql`
    UPDATE payments
    SET meta = jsonb_set(
      jsonb_set(coalesce(meta, '{}'::jsonb), '{emails}', coalesce(meta->'emails', '{}'::jsonb), true),
      array['emails', ${key}], '"sending"'::jsonb, true
    )
    WHERE id = (
      SELECT id FROM payments
      WHERE "bookingId" = ${bookingId} AND "companyId" = ${companyId} AND status = 'paid'
      ORDER BY "createdAt" DESC
      LIMIT 1
    )
    AND coalesce(meta->'emails'->>${key}, '') NOT IN ('sent', 'sending', 'invalid')
    RETURNING id, "grossAmountCents" AS gross, type
  `)
  const row = res.rows[0] as { id: number; gross: number; type: string } | undefined
  if (!row) return { claimed: false, paymentId: null, amountCents: null, type: null }
  return { claimed: true, paymentId: row.id, amountCents: row.gross, type: row.type as PaymentType }
}

/** Fige l'état final d'un email (sent / failed / invalid) sur le paiement. */
export async function markPaymentEmail(input: {
  paymentId: number
  recipient: PaymentEmailRecipient
  state: Exclude<PaymentEmailState, "sending">
}): Promise<void> {
  const key: PaymentEmailRecipient = input.recipient === "pro" ? "pro" : "client"
  await db.execute(sql`
    UPDATE payments
    SET meta = jsonb_set(
      jsonb_set(coalesce(meta, '{}'::jsonb), '{emails}', coalesce(meta->'emails', '{}'::jsonb), true),
      array['emails', ${key}], ${JSON.stringify(input.state)}::jsonb, true
    )
    WHERE id = ${input.paymentId}
  `)
}

/** Marque une session expirée/abandonnée comme annulée (aucune réservation touchée). */
export async function settlePaymentCancelled(externalId: string): Promise<void> {
  await db
    .update(payments)
    .set({ status: "cancelled" })
    .where(and(eq(payments.provider, "stripe"), eq(payments.externalPaymentId, externalId), eq(payments.status, "pending")))
}
