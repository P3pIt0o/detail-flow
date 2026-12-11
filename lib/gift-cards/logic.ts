/**
 * L74 — Cartes cadeaux : logique PURE (aucun accès base/réseau), testable.
 * Montants en centimes entiers. Aucune règle de prix de lib/booking n'est touchée :
 * la carte est un moyen de paiement appliqué APRÈS le total.
 */

import { formatPrice } from "@/lib/format"

/** Texte d'un signalement affiché au pro (aucun remboursement automatique). */
export function giftIncidentMessage(i: {
  kind: string
  reference: string | null
  code: string | null
  amountCents: number | null
  bookingStatus: string | null
}): { title: "À vérifier" | "Paiement à régulariser"; text: string } {
  const booking = `réservation ${i.reference ?? "supprimée"}`
  const amount = i.amountCents ? formatPrice(i.amountCents) : null
  if (i.kind === "refund_after_completion") {
    return {
      title: "À vérifier",
      text: `${booking} terminée, paiement en ligne remboursé. La part réglée par carte${amount ? ` (${amount})` : ""} n'a pas été recréditée.`,
    }
  }
  if (i.kind === "not_debited" && i.bookingStatus === "cancelled") {
    return {
      title: "À vérifier",
      text: `${booking} annulée, un paiement en ligne a quand même été encaissé. La carte cadeau n'a pas été débitée. Vérifiez ce paiement dans Stripe.`,
    }
  }
  const text =
    i.kind === "double_payment"
      ? `${booking}, payée en ligne alors qu'elle était déjà réglée par carte cadeau.`
      : i.kind === "paid_after_completion"
        ? `${booking}, payée en ligne après la fin du rendez-vous. Vérifiez que le client n'a pas aussi réglé sur place.`
        : `${booking}, carte ${i.code ?? "inconnue"} non débitée${amount ? ` de ${amount}` : ""}.`
  return { title: "Paiement à régulariser", text }
}

/** Alphabet sans caractères ambigus (0/O, 1/I/L) : 31 symboles (≈ 5 bits chacun). */
export const GIFT_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
export const GIFT_CODE_PREFIX = "CADEAU"
/** 8 caractères × log2(31) ≈ 39,6 bits : non devinable, combiné à la limitation de tentatives. */
export const GIFT_CODE_LENGTH = 8

export const GIFT_CUSTOM_MIN_CENTS = 2_000
export const GIFT_CUSTOM_MAX_CENTS = 50_000
export const GIFT_DEFAULT_FIXED_CENTS = [5_000, 10_000, 15_000]
export const GIFT_VALIDITY_MONTHS = 12
/** Minimum encaissable par Stripe (EUR). Identique à STRIPE_MIN_CENTS (lib/payments/mode). */
export const GIFT_STRIPE_MIN_CENTS = 50

/** Message UNIQUE : code inconnu, autre pro, expiré, désactivé, solde nul (aucune fuite d'information). */
export const GIFT_CARD_GENERIC_ERROR = "Code non valide ou expiré"

export type GiftCardSettings = {
  enabled: boolean
  fixedAmountsCents: number[]
  allowCustom: boolean
}

export const DEFAULT_GIFT_CARD_SETTINGS: GiftCardSettings = {
  enabled: false,
  fixedAmountsCents: GIFT_DEFAULT_FIXED_CENTS,
  allowCustom: true,
}

/** `randomBytes` injectable pour les tests (crypto.randomBytes en production). */
export type RandomBytesFn = (n: number) => Uint8Array

/** Génère CADEAU-XXXX-XXXX (tirage sans biais : rejet des octets hors plage). */
export function generateGiftCode(randomBytes: RandomBytesFn): string {
  const size = GIFT_CODE_ALPHABET.length
  const limit = 256 - (256 % size)
  let out = ""
  while (out.length < GIFT_CODE_LENGTH) {
    const bytes = randomBytes(GIFT_CODE_LENGTH * 2)
    for (const b of bytes) {
      if (b >= limit) continue
      out += GIFT_CODE_ALPHABET[b % size]
      if (out.length === GIFT_CODE_LENGTH) break
    }
  }
  return `${GIFT_CODE_PREFIX}-${out.slice(0, 4)}-${out.slice(4)}`
}

/** Normalise la saisie client (casse, espaces, tirets) ; null si le format est invalide. */
export function normalizeGiftCode(input: unknown): string | null {
  if (typeof input !== "string") return null
  const raw = input.toUpperCase().replace(/[\s\-_]/g, "")
  if (!raw.startsWith(GIFT_CODE_PREFIX)) return null
  const body = raw.slice(GIFT_CODE_PREFIX.length)
  if (body.length !== GIFT_CODE_LENGTH) return null
  for (const c of body) if (!GIFT_CODE_ALPHABET.includes(c)) return null
  return `${GIFT_CODE_PREFIX}-${body.slice(0, 4)}-${body.slice(4)}`
}

/** Expiration = achat + 12 mois (calendaires, UTC). */
export function computeExpiry(from: Date): Date {
  const d = new Date(from.getTime())
  d.setUTCMonth(d.getUTCMonth() + GIFT_VALIDITY_MONTHS)
  return d
}

/** Expirée dès l'instant exact d'expiration (borne incluse). */
export function isExpired(expiresAt: Date, now: Date): boolean {
  return now.getTime() >= expiresAt.getTime()
}

export function isUsableCard(
  card: { status: string; balanceCents: number; expiresAt: Date },
  now: Date,
): boolean {
  return card.status === "active" && card.balanceCents > 0 && !isExpired(card.expiresAt, now)
}

/** Nettoie des réglages venant du navigateur : jamais de confiance aveugle. */
export function sanitizeGiftCardSettings(input: {
  enabled?: unknown
  fixedAmountsCents?: unknown
  allowCustom?: unknown
}): { ok: true; value: GiftCardSettings } | { ok: false; error: string } {
  const list = Array.isArray(input.fixedAmountsCents) ? input.fixedAmountsCents : []
  const amounts = Array.from(
    new Set(list.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0)),
  ).sort((a, b) => a - b)
  if (list.length > 0 && amounts.length === 0) return { ok: false, error: "Montants invalides." }
  for (const a of amounts) {
    if (a < GIFT_CUSTOM_MIN_CENTS || a > GIFT_CUSTOM_MAX_CENTS) {
      return { ok: false, error: "Chaque montant doit être compris entre 20 € et 500 €." }
    }
  }
  const enabled = input.enabled === true
  const allowCustom = input.allowCustom === true
  if (enabled && amounts.length === 0 && !allowCustom) {
    return { ok: false, error: "Choisissez au moins un montant fixe ou le montant libre." }
  }
  return { ok: true, value: { enabled, fixedAmountsCents: amounts, allowCustom } }
}

/** Valide le montant choisi à l'achat contre les réglages relus côté serveur. */
export function validatePurchaseAmount(
  settings: GiftCardSettings,
  amountCents: unknown,
): { ok: true; amountCents: number } | { ok: false; error: string } {
  if (typeof amountCents !== "number" || !Number.isInteger(amountCents) || amountCents <= 0) {
    return { ok: false, error: "Montant invalide." }
  }
  if (settings.fixedAmountsCents.includes(amountCents)) return { ok: true, amountCents }
  if (
    settings.allowCustom &&
    amountCents >= GIFT_CUSTOM_MIN_CENTS &&
    amountCents <= GIFT_CUSTOM_MAX_CENTS
  ) {
    return { ok: true, amountCents }
  }
  return { ok: false, error: "Ce montant n'est pas proposé." }
}

/**
 * Couverture d'un montant dû (centimes) par un solde de carte.
 * D4 — un reste en ligne de 1 à 49 centimes (sous le minimum Stripe) n'est pas
 * encaissé en ligne : la carte est déduite et ce reste se paie sur place.
 */
export type GiftCoverage =
  | { ok: true; coveredCents: number; stripeCents: number; fullyCovered: boolean }
  | { ok: false; error: string }

export function computeCoverage(input: { balanceCents: number; amountDueCents: number }): GiftCoverage {
  const { balanceCents, amountDueCents } = input
  if (!Number.isInteger(balanceCents) || !Number.isInteger(amountDueCents) || balanceCents <= 0 || amountDueCents <= 0) {
    return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
  }
  const coveredCents = Math.min(balanceCents, amountDueCents)
  const rest = amountDueCents - coveredCents
  const stripeCents = rest >= GIFT_STRIPE_MIN_CENTS ? rest : 0
  return { ok: true, coveredCents, stripeCents, fullyCovered: stripeCents === 0 }
}

/** Clé d'idempotence Stripe d'un achat de carte : une session par (entreprise, achat). */
export function buildGiftPurchaseIdempotencyKey(input: { companyId: number; purchaseId: number }): string {
  return `df-gift-purchase-${input.companyId}-${input.purchaseId}`
}

/** Renvoi de l'e-mail d'une carte depuis l'admin : 1 toutes les 10 minutes, 5 au maximum. */
export const GIFT_RESEND_MAX = 5
export const GIFT_RESEND_INTERVAL_MINUTES = 10

/** Refus quand un autre démarrage de paiement de la même réservation est en cours. */
export const GIFT_PAYMENT_BUSY_ERROR =
  "Un paiement est déjà en cours pour cette réservation. Veuillez patienter un instant puis réessayer."

/**
 * D4 — montant en ligne sous le minimum Stripe : la carte s'applique sur le TOTAL,
 * le reste se paie sur place (aucun Stripe, donc aucun minimum sur le reste).
 */
export function computeOnSiteCoverage(input: { balanceCents: number; totalCents: number }): GiftCoverage {
  const { balanceCents, totalCents } = input
  if (!Number.isInteger(balanceCents) || !Number.isInteger(totalCents) || balanceCents <= 0 || totalCents <= 0) {
    return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
  }
  return { ok: true, coveredCents: Math.min(balanceCents, totalCents), stripeCents: 0, fullyCovered: true }
}

/**
 * Expiration de TOUTES les sessions Stripe ouvertes d'une réservation (B1 : la
 * session plein tarif ne doit plus être payable) : seulement pour une carte
 * TROUVÉE chez ce pro, active et non expirée, lue AVANT toute expiration. Un faux
 * code au bon format, ou l'absence de code, ne coupe jamais le paiement en cours
 * d'un autre client. Le solde n'est pas regardé ici (il peut être réservé sur
 * cette réservation au rechargement) : `holdGiftCard` le contrôle sous verrou.
 */
export function shouldExpireAllPendingSessions(
  card: { status: string; expiresAt: Date } | null | undefined,
  now: Date,
): boolean {
  return Boolean(card) && card!.status === "active" && !isExpired(card!.expiresAt, now)
}

/** Reste à encaisser : total − payé en ligne − part carte (jamais négatif). */
export function computeRemainingCents(input: { totalCents: number; onlineCents: number; giftCents: number }): number {
  return Math.max(0, input.totalCents - input.onlineCents - input.giftCents)
}

/** Part carte au-delà de l'acompte DÉJÀ déduit d'une facture (jamais comptée deux fois). */
export function invoiceGiftSettlementCents(input: { giftCents: number; depositCents: number; totalCents: number }): number {
  const beyondDeposit = input.giftCents - Math.max(0, input.depositCents)
  return Math.max(0, Math.min(beyondDeposit, input.totalCents - Math.max(0, input.depositCents)))
}

export function isValidEmail(v: unknown): v is string {
  return typeof v === "string" && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
}

/** Métadonnée Stripe qui distingue un achat de carte cadeau d'une réservation. */
export const GIFT_PURCHASE_KIND = "gift_card_purchase"

export function cleanText(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : ""
}
