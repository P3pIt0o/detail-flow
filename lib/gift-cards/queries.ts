import "server-only"
import { randomBytes } from "node:crypto"
import { sql } from "drizzle-orm"
import { db } from "@/lib/db"
import {
  DEFAULT_GIFT_CARD_SETTINGS,
  GIFT_CARD_GENERIC_ERROR,
  GIFT_PAYMENT_BUSY_ERROR,
  GIFT_RESEND_INTERVAL_MINUTES,
  GIFT_RESEND_MAX,
  computeCoverage,
  computeExpiry,
  computeOnSiteCoverage,
  generateGiftCode,
  isUsableCard,
  isValidEmail,
  normalizeGiftCode,
  type GiftCardSettings,
} from "./logic"

/**
 * L74 — Accès base des cartes cadeaux. SQL paramétré ; CHAQUE requête est bornée
 * par `companyId` (issu du tenant résolu côté serveur, jamais du navigateur).
 * Colonnes `balanceCents` = solde DISPONIBLE (les holds sont déjà déduits).
 */

type Row = Record<string, unknown>
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * Migration pas encore appliquée (42P01) : les chemins existants (paiement de
 * réservation, webhook) continuent comme sans carte cadeau.
 */
export function isMissingTable(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } } | null
  return err?.code === "42P01" || err?.cause?.code === "42P01"
}

async function tolerateMissingTable<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (isMissingTable(e)) return fallback
    throw e
  }
}

export type GiftCardRow = {
  id: number
  companyId: number
  code: string
  initialCents: number
  balanceCents: number
  currency: string
  status: string
  source: string
  buyerName: string | null
  buyerEmail: string | null
  recipientName: string | null
  recipientEmail: string | null
  message: string | null
  createdAt: Date
  expiresAt: Date
  disabledAt: Date | null
  disabledReason: string | null
  /** Remboursé au-delà du solde disponible, à régulariser (alerte admin). */
  refundDueCents: number
}

const CARD_COLS = sql`id, "companyId", code, "initialCents", "balanceCents", currency, status, source,
  "buyerName", "buyerEmail", "recipientName", "recipientEmail", message, "createdAt", "expiresAt", "disabledAt", "disabledReason",
  "refundDueCents"`

/**
 * Règle UNIQUE de retour d'un montant sur une carte (hold libéré, recrédit D3) :
 * le manque d'un remboursement (`refundDueCents`) est déduit d'abord, le reste
 * revient au solde (jamais au-delà du montant initial). `total` = expression SQL
 * du montant rendu ; la carte est aliasée `g`.
 */
function creditCardSet(total: ReturnType<typeof sql>) {
  return sql`"balanceCents" = LEAST(g."initialCents", g."balanceCents" + GREATEST(0, ${total} - g."refundDueCents")),
    "refundDueCents" = GREATEST(0, g."refundDueCents" - ${total})`
}

function toCard(r: Row): GiftCardRow {
  return {
    id: Number(r.id),
    companyId: Number(r.companyId),
    code: String(r.code),
    initialCents: Number(r.initialCents),
    balanceCents: Number(r.balanceCents),
    currency: String(r.currency),
    status: String(r.status),
    source: String(r.source),
    buyerName: (r.buyerName as string | null) ?? null,
    buyerEmail: (r.buyerEmail as string | null) ?? null,
    recipientName: (r.recipientName as string | null) ?? null,
    recipientEmail: (r.recipientEmail as string | null) ?? null,
    message: (r.message as string | null) ?? null,
    createdAt: new Date(r.createdAt as string | Date),
    expiresAt: new Date(r.expiresAt as string | Date),
    disabledAt: r.disabledAt ? new Date(r.disabledAt as string | Date) : null,
    disabledReason: (r.disabledReason as string | null) ?? null,
    refundDueCents: Number(r.refundDueCents ?? 0),
  }
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "23505"
}

/* -------------------------------------------------------------------------- */
/*  Réglages                                                                  */
/* -------------------------------------------------------------------------- */

export async function getGiftCardSettings(companyId: number): Promise<GiftCardSettings> {
  const res = await tolerateMissingTable(
    () =>
      db.execute(
        sql`SELECT "enabled", "fixedAmountsCents", "allowCustom" FROM gift_card_settings WHERE "companyId" = ${companyId} LIMIT 1`,
      ),
    null,
  )
  if (!res) return { ...DEFAULT_GIFT_CARD_SETTINGS }
  const r = res.rows[0] as Row | undefined
  if (!r) return { ...DEFAULT_GIFT_CARD_SETTINGS }
  return {
    enabled: r.enabled === true,
    fixedAmountsCents: Array.isArray(r.fixedAmountsCents) ? (r.fixedAmountsCents as number[]).map(Number) : [],
    allowCustom: r.allowCustom === true,
  }
}

export async function saveGiftCardSettings(companyId: number, s: GiftCardSettings): Promise<void> {
  const arr =
    s.fixedAmountsCents.length > 0
      ? sql`ARRAY[${sql.join(
          s.fixedAmountsCents.map((n) => sql`${n}`),
          sql`, `,
        )}]::integer[]`
      : sql`ARRAY[]::integer[]`
  await db.execute(sql`
    INSERT INTO gift_card_settings ("companyId", "enabled", "fixedAmountsCents", "allowCustom")
    VALUES (${companyId}, ${s.enabled}, ${arr}, ${s.allowCustom})
    ON CONFLICT ("companyId") DO UPDATE
      SET "enabled" = EXCLUDED."enabled", "fixedAmountsCents" = EXCLUDED."fixedAmountsCents",
          "allowCustom" = EXCLUDED."allowCustom", "updatedAt" = now()
  `)
}

/* -------------------------------------------------------------------------- */
/*  Achat (côté public) — la carte n'existe qu'APRÈS le webhook               */
/* -------------------------------------------------------------------------- */

/** Garde-fou technique (M4) : achats en attente par pro sur 30 minutes. */
export const GIFT_MAX_PENDING_PURCHASES = 10

/** Renvoie null si le pro a déjà trop d'achats en attente (compte + insertion sous verrou). */
export async function createPendingPurchase(input: {
  companyId: number
  amountCents: number
  currency: string
  buyerName: string
  buyerEmail: string
  recipientName: string
  recipientEmail: string | null
  message: string | null
}): Promise<number | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"gift-purchase:" + input.companyId}, 0))`)
    const pending = await tx.execute(sql`
      SELECT count(*)::int AS n FROM gift_card_purchases
      WHERE "companyId" = ${input.companyId} AND status = 'pending' AND "createdAt" > now() - interval '30 minutes'
    `)
    if (Number((pending.rows[0] as Row).n) >= GIFT_MAX_PENDING_PURCHASES) return null
    const res = await tx.execute(sql`
    INSERT INTO gift_card_purchases ("companyId", "amountCents", "currency", "buyerName", "buyerEmail",
      "recipientName", "recipientEmail", "message", "status")
    VALUES (${input.companyId}, ${input.amountCents}, ${input.currency}, ${input.buyerName}, ${input.buyerEmail},
      ${input.recipientName}, ${input.recipientEmail}, ${input.message}, 'pending')
    RETURNING id
  `)
    return Number((res.rows[0] as Row).id)
  })
}

export async function attachPurchaseSession(companyId: number, purchaseId: number, externalId: string): Promise<boolean> {
  const res = await db.execute(sql`
    UPDATE gift_card_purchases SET "externalPaymentId" = ${externalId}
    WHERE id = ${purchaseId} AND "companyId" = ${companyId} AND status = 'pending'
    RETURNING id
  `)
  return res.rows.length > 0
}

export async function cancelPurchaseBySession(companyId: number, externalId: string): Promise<void> {
  await db.execute(sql`
    UPDATE gift_card_purchases SET status = 'cancelled'
    WHERE "companyId" = ${companyId} AND provider = 'stripe' AND "externalPaymentId" = ${externalId} AND status = 'pending'
  `)
}

export type FulfillResult =
  | { outcome: "created" | "already"; cardId: number; purchaseId: number }
  | { outcome: "unknown" | "amount_mismatch" | "ignored" }

/**
 * Crée la carte APRÈS paiement confirmé (appelé UNIQUEMENT par le webhook signé).
 * Idempotent : la ligne d'achat est verrouillée ; un rejeu renvoie "already" sans
 * seconde carte (index unique sur purchaseId en filet). Le montant Stripe doit
 * égaler celui de l'achat relu en base.
 */
export async function fulfillGiftCardPurchase(input: {
  companyId: number
  purchaseId: number
  externalId: string
  paymentIntentId: string | null
  amountTotalCents: number | null
  /** Devise de la session Stripe (insensible à la casse). Absente = refus. */
  currency: string | null
  now?: Date
}): Promise<FulfillResult> {
  const now = input.now ?? new Date()
  return db.transaction(async (tx) => {
    const sel = await tx.execute(sql`
      SELECT id, status, "amountCents", currency, "buyerName", "buyerEmail", "recipientName", "recipientEmail", message, "cardId"
      FROM gift_card_purchases
      WHERE id = ${input.purchaseId} AND "companyId" = ${input.companyId}
        AND provider = 'stripe' AND "externalPaymentId" = ${input.externalId}
      FOR UPDATE
    `)
    const p = sel.rows[0] as Row | undefined
    if (!p) return { outcome: "unknown" as const }
    // Montant ET devise exigés et identiques à l'achat relu en base : sinon aucune carte.
    if (input.amountTotalCents == null || input.amountTotalCents !== Number(p.amountCents)) {
      return { outcome: "amount_mismatch" as const }
    }
    if (!input.currency || input.currency.toLowerCase() !== String(p.currency).toLowerCase()) {
      return { outcome: "amount_mismatch" as const }
    }
    // Carte déjà créée (y compris remboursée depuis) : rejeu sans effet.
    if ((p.status === "paid" && p.cardId != null) || (p.status === "refunded" && p.cardId != null)) {
      return { outcome: "already" as const, cardId: Number(p.cardId), purchaseId: input.purchaseId }
    }
    if (p.status !== "pending") return { outcome: "ignored" as const }

    let cardId: number | null = null
    for (let i = 0; i < 8 && cardId == null; i++) {
      const code = generateGiftCode((n) => randomBytes(n))
      const ins = await tx.execute(sql`
        INSERT INTO gift_cards ("companyId", code, "initialCents", "balanceCents", currency, status, source, "purchaseId",
          "buyerName", "buyerEmail", "recipientName", "recipientEmail", message, "expiresAt")
        VALUES (${input.companyId}, ${code}, ${Number(p.amountCents)}, ${Number(p.amountCents)}, ${String(p.currency)},
          'active', 'online', ${input.purchaseId}, ${p.buyerName as string}, ${p.buyerEmail as string},
          ${p.recipientName as string}, ${(p.recipientEmail as string | null) ?? null}, ${(p.message as string | null) ?? null},
          ${computeExpiry(now)})
        ON CONFLICT ("companyId", code) DO NOTHING
        RETURNING id
      `)
      if (ins.rows[0]) cardId = Number((ins.rows[0] as Row).id)
    }
    if (cardId == null) throw new Error("gift_code_generation_failed")
    await tx.execute(sql`
      UPDATE gift_card_purchases
      SET status = 'paid', "paidAt" = ${now}, "cardId" = ${cardId}, "paymentIntentId" = ${input.paymentIntentId}
      WHERE id = ${input.purchaseId} AND "companyId" = ${input.companyId}
    `)
    return { outcome: "created" as const, cardId, purchaseId: input.purchaseId }
  })
}

export async function getCardById(companyId: number, cardId: number): Promise<GiftCardRow | null> {
  const res = await db.execute(sql`SELECT ${CARD_COLS} FROM gift_cards WHERE id = ${cardId} AND "companyId" = ${companyId} LIMIT 1`)
  return res.rows[0] ? toCard(res.rows[0] as Row) : null
}

/** Recherche par code BORNÉE au tenant : la carte d'un autre pro n'est jamais trouvée. */
export async function getCardByCode(companyId: number, rawCode: unknown): Promise<GiftCardRow | null> {
  const code = normalizeGiftCode(rawCode)
  if (!code) return null
  const res = await db.execute(sql`SELECT ${CARD_COLS} FROM gift_cards WHERE "companyId" = ${companyId} AND code = ${code} LIMIT 1`)
  return res.rows[0] ? toCard(res.rows[0] as Row) : null
}

/** Statut d'un achat pour la page « merci » (borné au tenant + session Stripe). */
export async function getPurchaseStatusBySession(
  companyId: number,
  sessionId: string,
): Promise<{ status: string; amountCents: number; recipientName: string; code: string | null; buyerEmailSent: boolean } | null> {
  const res = await db.execute(sql`
    SELECT p.status, p."amountCents", p."recipientName", c.code, p.emails->>'buyer' AS "buyerEmailState"
    FROM gift_card_purchases p
    LEFT JOIN gift_cards c ON c.id = p."cardId" AND c."companyId" = p."companyId"
    WHERE p."companyId" = ${companyId} AND p.provider = 'stripe' AND p."externalPaymentId" = ${sessionId}
    LIMIT 1
  `)
  const r = res.rows[0] as Row | undefined
  if (!r) return null
  return {
    status: String(r.status),
    amountCents: Number(r.amountCents),
    recipientName: String(r.recipientName),
    code: (r.code as string | null) ?? null,
    buyerEmailSent: r.buyerEmailState === "sent",
  }
}

/* -------------------------------------------------------------------------- */
/*  E-mails : état durable par destinataire (gift_card_purchases.emails)      */
/* -------------------------------------------------------------------------- */

export type GiftEmailRecipient = "recipient" | "buyer"

export async function claimGiftEmail(companyId: number, purchaseId: number, recipient: GiftEmailRecipient): Promise<boolean> {
  const key: GiftEmailRecipient = recipient === "buyer" ? "buyer" : "recipient"
  const res = await db.execute(sql`
    UPDATE gift_card_purchases
    SET emails = jsonb_set(coalesce(emails, '{}'::jsonb), array[${key}], '"sending"'::jsonb, true)
    WHERE id = ${purchaseId} AND "companyId" = ${companyId} AND status = 'paid'
      AND coalesce(emails->>${key}, '') NOT IN ('sent', 'sending', 'invalid')
    RETURNING id
  `)
  return res.rows.length > 0
}

export async function markGiftEmail(
  companyId: number,
  purchaseId: number,
  recipient: GiftEmailRecipient,
  state: "sent" | "failed" | "invalid",
): Promise<void> {
  const key: GiftEmailRecipient = recipient === "buyer" ? "buyer" : "recipient"
  await db.execute(sql`
    UPDATE gift_card_purchases
    SET emails = jsonb_set(coalesce(emails, '{}'::jsonb), array[${key}], ${JSON.stringify(state)}::jsonb, true)
    WHERE id = ${purchaseId} AND "companyId" = ${companyId}
  `)
}

/* -------------------------------------------------------------------------- */
/*  Admin                                                                     */
/* -------------------------------------------------------------------------- */

export async function listGiftCards(companyId: number): Promise<GiftCardRow[]> {
  const res = await db.execute(sql`
    SELECT ${CARD_COLS} FROM gift_cards WHERE "companyId" = ${companyId} ORDER BY "createdAt" DESC, id DESC LIMIT 500
  `)
  return res.rows.map((r) => toCard(r as Row))
}

/** Ajout manuel (carte vendue en main propre) : aucun paiement en ligne. */
export async function createManualCard(input: {
  companyId: number
  amountCents: number
  currency: string
  buyerName: string | null
  recipientName: string | null
  recipientEmail: string | null
  message: string | null
  now?: Date
}): Promise<GiftCardRow> {
  const now = input.now ?? new Date()
  for (let i = 0; i < 8; i++) {
    const code = generateGiftCode((n) => randomBytes(n))
    const res = await db.execute(sql`
      INSERT INTO gift_cards ("companyId", code, "initialCents", "balanceCents", currency, status, source,
        "buyerName", "recipientName", "recipientEmail", message, "expiresAt")
      VALUES (${input.companyId}, ${code}, ${input.amountCents}, ${input.amountCents}, ${input.currency}, 'active', 'manual',
        ${input.buyerName}, ${input.recipientName}, ${input.recipientEmail}, ${input.message}, ${computeExpiry(now)})
      ON CONFLICT ("companyId", code) DO NOTHING
      RETURNING ${CARD_COLS}
    `)
    if (res.rows[0]) return toCard(res.rows[0] as Row)
  }
  throw new Error("gift_code_generation_failed")
}

/** Désactivation : bornée au tenant (une carte d'un autre pro → 0 ligne). */
export async function disableCard(companyId: number, cardId: number, reason: string): Promise<boolean> {
  const res = await db.execute(sql`
    UPDATE gift_cards SET status = 'disabled', "disabledAt" = now(), "disabledReason" = ${reason}
    WHERE id = ${cardId} AND "companyId" = ${companyId} AND status = 'active'
    RETURNING id
  `)
  return res.rows.length > 0
}

export type PurchaseRefundOutcome = "applied" | "already" | "ignored"

/**
 * Remboursement Stripe (réussi) d'un achat de carte, compté UNE fois par
 * identifiant de remboursement (refund.* et charge.refunded, rejeux compris).
 * - Solde baissé du montant, jamais sous zéro ; ce qui dépasse le solde disponible
 *   (carte dépensée ou montant en cours de paiement) est retenu dans
 *   `refundDueCents` (alerte admin, déduit de tout montant rendu ensuite).
 * - Carte désactivée seulement quand le cumul remboursé atteint le prix d'achat.
 * Le tenant est résolu depuis le compte connecté de l'événement.
 */
export async function applyGiftPurchaseRefund(input: {
  connectedAccountId: string | null
  paymentIntentId: string | null
  refundId: string | null
  amountCents: number | null
}): Promise<PurchaseRefundOutcome> {
  const amount = input.amountCents
  if (!input.connectedAccountId || !input.paymentIntentId || !input.refundId) return "ignored"
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0) {
    console.error("[ALERTE] remboursement carte cadeau sans montant exploitable", { refundId: input.refundId })
    return "ignored"
  }
  const refundId = input.refundId
  return tolerateMissingTable(
    () =>
      db.transaction(async (tx): Promise<PurchaseRefundOutcome> => {
        const sel = await tx.execute(sql`
          SELECT p.id, p."companyId", p."amountCents", p.refunds, p."cardId" FROM gift_card_purchases p
          WHERE p."paymentIntentId" = ${input.paymentIntentId}
            AND p."companyId" = (SELECT id FROM companies WHERE "stripeAccountId" = ${input.connectedAccountId} LIMIT 1)
            AND p.status IN ('paid', 'refunded')
          FOR UPDATE
        `)
        const p = sel.rows[0] as Row | undefined
        if (!p) return "ignored"
        const companyId = Number(p.companyId)
        const purchaseId = Number(p.id)
        const raw = p.refunds
        const seen: Record<string, unknown> =
          raw && typeof raw === "object" ? (raw as Record<string, unknown>) : typeof raw === "string" ? JSON.parse(raw) : {}
        if (Object.prototype.hasOwnProperty.call(seen, refundId)) return "already"
        const total = Object.values(seen).reduce<number>((s, v) => s + (Number(v) || 0), 0) + amount
        const full = total >= Number(p.amountCents)
        await tx.execute(sql`
          UPDATE gift_card_purchases
          SET refunds = coalesce(refunds, '{}'::jsonb) || jsonb_build_object(${refundId}::text, ${amount}::integer),
            status = ${full ? "refunded" : "paid"}
          WHERE id = ${purchaseId} AND "companyId" = ${companyId}
        `)
        if (p.cardId != null) {
          await tx.execute(sql`
            UPDATE gift_cards SET
              "balanceCents" = GREATEST(0, "balanceCents" - ${amount}::integer),
              "refundDueCents" = "refundDueCents" + GREATEST(0, ${amount}::integer - "balanceCents"),
              status = CASE WHEN ${full} THEN 'disabled' ELSE status END,
              "disabledAt" = CASE WHEN ${full} THEN coalesce("disabledAt", now()) ELSE "disabledAt" END,
              "disabledReason" = CASE WHEN ${full} THEN coalesce("disabledReason", 'Paiement remboursé') ELSE "disabledReason" END
            WHERE id = ${Number(p.cardId)} AND "companyId" = ${companyId}
          `)
        }
        return "applied"
      }),
    "ignored",
  )
}

export type ResendClaim =
  | { ok: true; card: GiftCardRow }
  | { ok: false; reason: "not_found" | "inactive" | "no_email" | "too_soon" | "limit" }

/**
 * Réserve un renvoi de l'e-mail d'une carte (bornée au tenant) : carte active et
 * non expirée, avec au moins une adresse ; 1 toutes les 10 minutes, 5 au maximum.
 * Limite appliquée atomiquement en base (deux clics simultanés = un seul renvoi).
 */
export async function claimGiftCardResend(companyId: number, cardId: number, now: Date = new Date()): Promise<ResendClaim> {
  const card = await getCardById(companyId, cardId)
  if (!card) return { ok: false, reason: "not_found" }
  if (card.status !== "active" || now.getTime() >= card.expiresAt.getTime()) return { ok: false, reason: "inactive" }
  if (!isValidEmail(card.recipientEmail) && !isValidEmail(card.buyerEmail)) return { ok: false, reason: "no_email" }
  const since = new Date(now.getTime() - GIFT_RESEND_INTERVAL_MINUTES * 60_000)
  // Le plafond se renouvelle après 24 h sans renvoi (un renvoi légitime tardif n'est jamais bloqué à vie).
  const dayAgo = new Date(now.getTime() - 24 * 3_600_000)
  const upd = await db.execute(sql`
    UPDATE gift_cards SET "resendCount" = CASE WHEN "lastResendAt" <= ${dayAgo} THEN 1 ELSE "resendCount" + 1 END, "lastResendAt" = ${now}
    WHERE id = ${cardId} AND "companyId" = ${companyId} AND status = 'active' AND "expiresAt" > ${now}
      AND ("resendCount" < ${GIFT_RESEND_MAX} OR "lastResendAt" <= ${dayAgo})
      AND ("lastResendAt" IS NULL OR "lastResendAt" <= ${since})
    RETURNING id
  `)
  if (upd.rows.length > 0) return { ok: true, card }
  const cur = await db.execute(sql`SELECT "resendCount" FROM gift_cards WHERE id = ${cardId} AND "companyId" = ${companyId}`)
  const count = Number((cur.rows[0] as Row | undefined)?.resendCount ?? 0)
  return { ok: false, reason: count >= GIFT_RESEND_MAX ? "limit" : "too_soon" }
}

/* -------------------------------------------------------------------------- */
/*  Utilisation sur une réservation : held → consumed | released              */
/* -------------------------------------------------------------------------- */

export type HoldResult =
  | { ok: true; redemptionId: number; coveredCents: number; stripeCents: number; fullyCovered: boolean }
  | { ok: false; error: string }

/** Verrou par réservation : sérialise les démarrages de paiement concurrents (deux onglets). */
async function lockBooking(tx: Tx, companyId: number, bookingId: number): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"gift-booking:" + companyId + ":" + bookingId}, 0))`)
}

/**
 * Vrai si un hold de la réservation appartient à une AUTRE requête encore vivante :
 * hold récent sans session (Stripe en cours de création), ou session que l'appelant
 * n'a pas expirée lui-même. Un tel hold n'est jamais libéré.
 */
async function hasForeignHold(tx: Tx, companyId: number, bookingId: number, expiredSessionIds: string[]): Promise<boolean> {
  const res = await tx.execute(sql`
    SELECT "externalPaymentId", ("createdAt" > now() - interval '2 minutes') AS recent
    FROM gift_card_redemptions
    WHERE "companyId" = ${companyId} AND "bookingId" = ${bookingId} AND status = 'held'
  `)
  return (res.rows as Row[]).some((r) =>
    r.externalPaymentId == null ? r.recent === true : !expiredSessionIds.includes(String(r.externalPaymentId)),
  )
}

/** Libère (dans la transaction) les holds en cours d'une réservation et rend le solde. */
async function releaseHeldForBooking(tx: Tx, companyId: number, bookingId: number): Promise<void> {
  await tx.execute(sql`
    WITH rel AS (
      UPDATE gift_card_redemptions SET status = 'released', "updatedAt" = now()
      WHERE "companyId" = ${companyId} AND "bookingId" = ${bookingId} AND status = 'held'
      RETURNING "cardId", "amountCents"
    )
    UPDATE gift_cards g SET ${creditCardSet(sql`r.total`)}
    FROM (SELECT "cardId", sum("amountCents")::integer AS total FROM rel GROUP BY "cardId") r
    WHERE g.id = r."cardId" AND g."companyId" = ${companyId}
  `)
}

/**
 * RÉSERVE le solde (hold) pour une réservation. Réservation puis carte verrouillées,
 * couverture calculée sur le solde verrouillé, débit atomique garanti par le
 * verrou + CHECK balance ≥ 0. Message d'erreur identique pour inconnu / autre pro /
 * expirée / désactivée.
 */
export async function holdGiftCard(input: {
  companyId: number
  bookingId: number
  rawCode: unknown
  amountDueCents: number
  /** D4 : rien à encaisser en ligne, `amountDueCents` est alors le total. */
  onSiteOnly?: boolean
  /** Sessions Stripe que l'appelant vient d'expirer. */
  expiredSessionIds?: string[]
  now?: Date
}): Promise<HoldResult> {
  const now = input.now ?? new Date()
  const code = normalizeGiftCode(input.rawCode)
  if (!code) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
  try {
    return await db.transaction(async (tx): Promise<HoldResult> => {
      await lockBooking(tx, input.companyId, input.bookingId)
      const sel = await tx.execute(sql`
        SELECT id, status, "balanceCents", "expiresAt" FROM gift_cards
        WHERE "companyId" = ${input.companyId} AND code = ${code} FOR UPDATE
      `)
      const c = sel.rows[0] as Row | undefined
      if (!c) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
      const cardId = Number(c.id)

      // Déjà consommée pour cette réservation → refusé (aucun double usage).
      const used = await tx.execute(sql`
        SELECT 1 FROM gift_card_redemptions
        WHERE "companyId" = ${input.companyId} AND "bookingId" = ${input.bookingId} AND status = 'consumed' LIMIT 1
      `)
      if (used.rows.length > 0) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }

      if (await hasForeignHold(tx, input.companyId, input.bookingId, input.expiredSessionIds ?? [])) {
        return { ok: false, error: GIFT_PAYMENT_BUSY_ERROR }
      }
      // Un nouveau hold remplace les précédents de cette réservation (rechargement de page).
      await releaseHeldForBooking(tx, input.companyId, input.bookingId)
      const fresh = await tx.execute(sql`
        SELECT status, "balanceCents", "expiresAt" FROM gift_cards WHERE id = ${cardId} AND "companyId" = ${input.companyId}
      `)
      const f = fresh.rows[0] as Row
      const card = {
        status: String(f.status),
        balanceCents: Number(f.balanceCents),
        expiresAt: new Date(f.expiresAt as string | Date),
      }
      if (!isUsableCard(card, now)) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }

      const cov = input.onSiteOnly
        ? computeOnSiteCoverage({ balanceCents: card.balanceCents, totalCents: input.amountDueCents })
        : computeCoverage({ balanceCents: card.balanceCents, amountDueCents: input.amountDueCents })
      if (!cov.ok) return { ok: false, error: cov.error }

      const debit = await tx.execute(sql`
        UPDATE gift_cards SET "balanceCents" = "balanceCents" - ${cov.coveredCents}
        WHERE id = ${cardId} AND "companyId" = ${input.companyId} AND status = 'active'
          AND "balanceCents" >= ${cov.coveredCents} AND "expiresAt" > ${now}
        RETURNING id
      `)
      if (debit.rows.length === 0) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
      const ins = await tx.execute(sql`
        INSERT INTO gift_card_redemptions ("companyId", "cardId", "bookingId", "amountCents", status)
        VALUES (${input.companyId}, ${cardId}, ${input.bookingId}, ${cov.coveredCents}, 'held')
        RETURNING id
      `)
      return {
        ok: true,
        redemptionId: Number((ins.rows[0] as Row).id),
        coveredCents: cov.coveredCents,
        stripeCents: cov.stripeCents,
        fullyCovered: cov.fullyCovered,
      }
    })
  } catch (e) {
    // Migration absente : seule la saisie d'un code est refusée.
    if (isUniqueViolation(e) || isMissingTable(e)) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
    throw e
  }
}

/**
 * Sessions Stripe encore rattachées à un hold en cours de cette réservation.
 * L'appelant DOIT les expirer chez Stripe avant de libérer/remplacer le hold,
 * sinon l'ancienne session resterait payable sans que la carte soit débitée.
 */
export async function listHeldRedemptionSessions(companyId: number, bookingId: number): Promise<string[]> {
  return tolerateMissingTable(async () => {
    const res = await db.execute(sql`
      SELECT "externalPaymentId" FROM gift_card_redemptions
      WHERE "companyId" = ${companyId} AND "bookingId" = ${bookingId} AND status = 'held'
        AND "externalPaymentId" IS NOT NULL
    `)
    return (res.rows as Row[]).map((r) => String(r.externalPaymentId))
  }, [])
}

/** Vrai si une carte est réservée (held) ou utilisée (consumed) sur cette réservation. */
export async function getBookingGiftState(companyId: number, bookingId: number): Promise<{ held: boolean; consumed: boolean }> {
  return tolerateMissingTable(
    async () => {
      const res = await db.execute(sql`
        SELECT status FROM gift_card_redemptions
        WHERE "companyId" = ${companyId} AND "bookingId" = ${bookingId} AND status IN ('held', 'consumed')
      `)
      const statuses = (res.rows as Row[]).map((r) => String(r.status))
      return { held: statuses.includes("held"), consumed: statuses.includes("consumed") }
    },
    { held: false, consumed: false },
  )
}

/**
 * Rend le solde des holds en cours (le client renonce à la carte). false : un autre
 * paiement de cette réservation est en cours, rien n'est libéré.
 */
export async function releaseHeldRedemptionsForBooking(
  companyId: number,
  bookingId: number,
  expiredSessionIds: string[] = [],
): Promise<boolean> {
  return tolerateMissingTable(
    () =>
      db.transaction(async (tx) => {
        await lockBooking(tx, companyId, bookingId)
        if (await hasForeignHold(tx, companyId, bookingId, expiredSessionIds)) return false
        await releaseHeldForBooking(tx, companyId, bookingId)
        return true
      }),
    true,
  )
}

/** Exige exactement une ligne : false = le hold n'existe plus, la session ne doit pas être transmise. */
export async function attachRedemptionSession(companyId: number, redemptionId: number, externalId: string): Promise<boolean> {
  const res = await db.execute(sql`
    UPDATE gift_card_redemptions SET "externalPaymentId" = ${externalId}, "updatedAt" = now()
    WHERE id = ${redemptionId} AND "companyId" = ${companyId} AND status = 'held'
    RETURNING id
  `)
  return res.rows.length === 1
}

/** Libère un hold précis (échec de création Stripe) : solde rendu UNE seule fois. */
export async function releaseRedemption(companyId: number, redemptionId: number): Promise<void> {
  await db.execute(sql`
    WITH rel AS (
      UPDATE gift_card_redemptions SET status = 'released', "updatedAt" = now()
      WHERE id = ${redemptionId} AND "companyId" = ${companyId} AND status = 'held'
      RETURNING "cardId", "amountCents"
    )
    UPDATE gift_cards g SET ${creditCardSet(sql`rel."amountCents"`)}
    FROM rel WHERE g.id = rel."cardId" AND g."companyId" = ${companyId}
  `)
}

/** Session Stripe expirée / abandonnée → hold libéré (idempotent). */
export async function releaseRedemptionBySession(companyId: number, externalId: string): Promise<void> {
  await tolerateMissingTable(async () => {
    await db.execute(sql`
      WITH rel AS (
        UPDATE gift_card_redemptions SET status = 'released', "updatedAt" = now()
        WHERE "companyId" = ${companyId} AND "externalPaymentId" = ${externalId} AND status = 'held'
        RETURNING "cardId", "amountCents"
      )
      UPDATE gift_cards g SET ${creditCardSet(sql`rel."amountCents"`)}
      FROM rel WHERE g.id = rel."cardId" AND g."companyId" = ${companyId}
    `)
  }, undefined)
}

export type ConsumeOutcome = "consumed" | "already" | "none" | "orphan" | "double_payment"

/** Statut de la réservation, bornée au tenant (null : introuvable). */
async function bookingStatus(exec: Pick<Tx, "execute">, companyId: number, bookingId: number): Promise<string | null> {
  const res = await exec.execute(sql`SELECT status FROM bookings WHERE id = ${bookingId} AND "companyId" = ${companyId}`)
  const r = res?.rows?.[0] as Row | undefined
  return r ? String(r.status) : null
}

/** Vrai si la réservation du tenant est annulée. */
export async function isBookingCancelled(companyId: number, bookingId: number): Promise<boolean> {
  return (await bookingStatus(db, companyId, bookingId)) === "cancelled"
}

/** Vrai si une carte cadeau est liée à cette réservation (tout état), bornée au tenant. */
export async function bookingHasGiftRedemption(companyId: number, bookingId: number): Promise<boolean> {
  return tolerateMissingTable(async () => {
    const res = await db.execute(sql`
      SELECT 1 FROM gift_card_redemptions WHERE "companyId" = ${companyId} AND "bookingId" = ${bookingId} LIMIT 1
    `)
    return res.rows.length > 0
  }, false)
}

/**
 * Paiement Stripe confirmé → le hold devient définitif. Idempotent (un rejeu ne
 * décrémente rien). `redemptionId` vient des métadonnées de la session : hold
 * attendu mais introuvable → "orphan". Si le hold avait été libéré entre-temps,
 * on redébite atomiquement si le solde le permet ; sinon "orphan".
 * "double_payment" : paiement Stripe d'une réservation déjà réglée par carte seule.
 */
export async function consumeRedemptionBySession(input: {
  companyId: number
  bookingId: number
  externalId: string
  redemptionId?: number | null
}): Promise<ConsumeOutcome> {
  return tolerateMissingTable(async (): Promise<ConsumeOutcome> => {
    const state = await bookingStatus(db, input.companyId, input.bookingId)
    // Réservation annulée : la carte n'est jamais débitée, son solde réservé est rendu.
    if (state === "cancelled") {
      const found = await db.execute(sql`
        SELECT status, "recreditedAt" FROM gift_card_redemptions
        WHERE "companyId" = ${input.companyId} AND "bookingId" = ${input.bookingId} AND "externalPaymentId" = ${input.externalId}
        LIMIT 1
      `)
      const row = found.rows[0] as Row | undefined
      if (row && (row.status === "consumed" || row.recreditedAt != null)) return "already"
      if (!row && !input.redemptionId) return "none"
      await releaseRedemptionBySession(input.companyId, input.externalId)
      return "orphan"
    }
    // Paiement arrivé après la fin du rendez-vous : la carte est débitée, le pro est prévenu.
    const consumed = async (): Promise<ConsumeOutcome> => {
      if (state === "completed") {
        await recordGiftCardIncident({
          companyId: input.companyId,
          bookingId: input.bookingId,
          externalId: input.externalId,
          kind: "paid_after_completion",
          redemptionId: input.redemptionId,
        })
      }
      return "consumed"
    }
    const upd = await db.execute(sql`
      UPDATE gift_card_redemptions SET status = 'consumed', "updatedAt" = now()
      WHERE "companyId" = ${input.companyId} AND "bookingId" = ${input.bookingId}
        AND "externalPaymentId" = ${input.externalId} AND status = 'held'
      RETURNING id
    `)
    if (upd.rows.length > 0) return consumed()
    const cur = await db.execute(sql`
      SELECT id, status, "cardId", "amountCents", "recreditedAt" FROM gift_card_redemptions
      WHERE "companyId" = ${input.companyId} AND "bookingId" = ${input.bookingId} AND "externalPaymentId" = ${input.externalId}
      LIMIT 1
    `)
    const r = cur.rows[0] as Row | undefined
    if (!r) {
      if (input.redemptionId) return "orphan"
      const full = await db.execute(sql`
        SELECT 1 FROM gift_card_redemptions
        WHERE "companyId" = ${input.companyId} AND "bookingId" = ${input.bookingId}
          AND status = 'consumed' AND "externalPaymentId" LIKE 'gift-%' LIMIT 1
      `)
      return full.rows.length > 0 ? "double_payment" : "none"
    }
    // Déjà débitée (ou débitée puis recréditée) : un rejeu ne redébite jamais.
    if (r.status === "consumed" || r.recreditedAt != null) return "already"
    try {
      const outcome = await db.transaction(async (tx): Promise<ConsumeOutcome> => {
        // Ligne d'abord (verrou) : deux webhooks simultanés ne débitent qu'une fois.
        const claim = await tx.execute(sql`
          UPDATE gift_card_redemptions SET status = 'consumed', "updatedAt" = now()
          WHERE id = ${Number(r.id)} AND "companyId" = ${input.companyId} AND status = 'released' AND "recreditedAt" IS NULL
          RETURNING id
        `)
        if (claim.rows.length === 0) return "already"
        const debit = await tx.execute(sql`
          UPDATE gift_cards SET "balanceCents" = "balanceCents" - ${Number(r.amountCents)}
          WHERE id = ${Number(r.cardId)} AND "companyId" = ${input.companyId} AND "balanceCents" >= ${Number(r.amountCents)}
          RETURNING id
        `)
        if (debit.rows.length === 0) throw new Error("gift_insufficient_balance")
        return "consumed"
      })
      return outcome === "consumed" ? await consumed() : outcome
    } catch (e) {
      if (isUniqueViolation(e) || (e instanceof Error && e.message === "gift_insufficient_balance")) return "orphan"
      throw e
    }
  }, "none")
}

/**
 * Carte couvrant tout le dû : consomme le hold et confirme la réservation dans UNE
 * transaction (aucun passage par Stripe). Idempotent.
 */
export async function confirmBookingWithGiftCard(input: {
  companyId: number
  bookingId: number
  redemptionId: number
}): Promise<boolean> {
  const externalRef = "gift-" + String(input.redemptionId)
  return db.transaction(async (tx) => {
    const upd = await tx.execute(sql`
      UPDATE gift_card_redemptions SET status = 'consumed', "externalPaymentId" = ${externalRef}, "updatedAt" = now()
      WHERE id = ${input.redemptionId} AND "companyId" = ${input.companyId} AND "bookingId" = ${input.bookingId} AND status = 'held'
      RETURNING id
    `)
    if (upd.rows.length === 0) return false
    // Réservation annulée/terminée : on ne la "ressuscite" pas (annule la transaction).
    const upd2 = await tx.execute(sql`
      UPDATE bookings SET status = 'confirmed'
      WHERE id = ${input.bookingId} AND "companyId" = ${input.companyId} AND status IN ('pending_deposit', 'confirmed')
      RETURNING id
    `)
    if (upd2.rows.length === 0) throw new Error("gift_booking_state")
    return true
  }).catch((e) => {
    if (e instanceof Error && e.message === "gift_booking_state") {
      // Transaction annulée : le hold reste "held" ; on le rend explicitement.
      return releaseRedemption(input.companyId, input.redemptionId).then(() => false)
    }
    throw e
  })
}

/** Vrai si une carte a déjà réglé cette réservation (consumed) — borné au tenant. */
export async function bookingSettledByGiftCard(companyId: number, bookingId: number): Promise<boolean> {
  return (await getBookingGiftState(companyId, bookingId)).consumed
}

export type BookingGiftSummary = { cents: number; items: { code: string; amountCents: number }[] }

/** Part de la réservation réglée par carte cadeau (utilisations définitives, non recréditées). */
export async function getBookingGiftSummary(companyId: number, bookingId: number): Promise<BookingGiftSummary> {
  return tolerateMissingTable(
    async () => {
      const res = await db.execute(sql`
        SELECT c.code, r."amountCents" FROM gift_card_redemptions r
        JOIN gift_cards c ON c.id = r."cardId" AND c."companyId" = r."companyId"
        WHERE r."companyId" = ${companyId} AND r."bookingId" = ${bookingId} AND r.status = 'consumed'
        ORDER BY r.id
      `)
      const items = (res.rows as Row[]).map((r) => ({ code: String(r.code), amountCents: Number(r.amountCents) }))
      return { cents: items.reduce((s, i) => s + i.amountCents, 0), items }
    },
    { cents: 0, items: [] },
  )
}

/**
 * D3 — réservation annulée / supprimée non terminée / paiement remboursé en totalité :
 * le montant consommé revient sur la carte, UNE seule fois, dans la transaction de
 * l'appelant. Ni la validité ni le statut de la carte ne changent.
 * `releaseHeld` : rend aussi les holds (suppression, qui efface les lignes en cascade).
 */
export async function recreditGiftCardsForBooking(
  tx: Pick<Tx, "execute">,
  companyId: number,
  bookingId: number,
  opts: { releaseHeld?: boolean } = {},
): Promise<void> {
  // Test d'existence (et non rattrapage d'erreur) : une erreur annulerait la transaction.
  const exists = await tx.execute(sql`SELECT to_regclass('gift_card_redemptions') IS NOT NULL AS ok`)
  if ((exists?.rows?.[0] as Row | undefined)?.ok !== true) return
  // Rendez-vous terminé : aucun recrédit automatique, signalé dans l'admin du pro.
  if ((await bookingStatus(tx, companyId, bookingId)) === "completed") {
    await tx.execute(sql`
      INSERT INTO gift_card_incidents ("companyId", "bookingId", "cardId", "externalPaymentId", kind, "amountCents")
      SELECT ${companyId}, ${bookingId}, min("cardId"), ${"completed-refund-" + bookingId}, 'refund_after_completion', sum("amountCents")::integer
      FROM gift_card_redemptions
      WHERE "companyId" = ${companyId} AND "bookingId" = ${bookingId} AND status = 'consumed' AND "recreditedAt" IS NULL
      HAVING count(*) > 0
      ON CONFLICT ("companyId", "externalPaymentId") DO NOTHING
    `)
  } else {
    await tx.execute(sql`
      WITH rel AS (
        UPDATE gift_card_redemptions SET status = 'released', "recreditedAt" = now(), "updatedAt" = now()
        WHERE "companyId" = ${companyId} AND "bookingId" = ${bookingId} AND status = 'consumed' AND "recreditedAt" IS NULL
        RETURNING "cardId", "amountCents"
      )
      UPDATE gift_cards g SET ${creditCardSet(sql`r.total`)}
      FROM (SELECT "cardId", sum("amountCents")::integer AS total FROM rel GROUP BY "cardId") r
      WHERE g.id = r."cardId" AND g."companyId" = ${companyId}
    `)
  }
  if (opts.releaseHeld) await releaseHeldForBooking(tx as Tx, companyId, bookingId)
}

/**
 * Total baissé après le débit (réservation ni terminée ni annulée) : l'excédent
 * (carte + en ligne net − nouveau total, plafonné à la part carte) revient sur la
 * carte, dans la transaction de l'appelant. La part carte étant réduite d'autant,
 * un second passage ne rend rien.
 */
export async function recreditGiftExcessForBooking(
  tx: Pick<Tx, "execute">,
  companyId: number,
  bookingId: number,
  newTotalCents: number,
): Promise<void> {
  const exists = await tx.execute(sql`SELECT to_regclass('gift_card_redemptions') IS NOT NULL AS ok`)
  if ((exists?.rows?.[0] as Row | undefined)?.ok !== true) return
  const state = await bookingStatus(tx, companyId, bookingId)
  if (state == null || state === "completed" || state === "cancelled") return
  const sel = await tx.execute(sql`
    SELECT id, "cardId", "amountCents" FROM gift_card_redemptions
    WHERE "companyId" = ${companyId} AND "bookingId" = ${bookingId} AND status = 'consumed' AND "recreditedAt" IS NULL
    ORDER BY id DESC FOR UPDATE
  `)
  const rows = sel.rows as Row[]
  if (rows.length === 0) return
  const paid = await tx.execute(sql`
    SELECT coalesce(sum("grossAmountCents" - "refundedAmountCents"), 0)::integer AS n FROM payments
    WHERE "companyId" = ${companyId} AND "bookingId" = ${bookingId} AND status IN ('paid', 'partially_refunded')
  `)
  const gift = rows.reduce((s, r) => s + Number(r.amountCents), 0)
  const online = Number((paid.rows[0] as Row | undefined)?.n ?? 0)
  let excess = Math.min(gift, gift + online - newTotalCents)
  for (const r of rows) {
    if (excess <= 0) return
    const amount = Number(r.amountCents)
    const take = Math.min(excess, amount)
    excess -= take
    // Montant nul interdit en base : une utilisation rendue en entier est libérée.
    await tx.execute(
      take === amount
        ? sql`UPDATE gift_card_redemptions SET status = 'released', "recreditedAt" = now(), "updatedAt" = now()
              WHERE id = ${Number(r.id)} AND "companyId" = ${companyId}`
        : sql`UPDATE gift_card_redemptions SET "amountCents" = ${amount - take}, "updatedAt" = now()
              WHERE id = ${Number(r.id)} AND "companyId" = ${companyId}`,
    )
    const credit = creditCardSet(sql`${take}::integer`)
    await tx.execute(sql`
      UPDATE gift_cards g SET ${credit}
      WHERE g.id = ${Number(r.cardId)} AND g."companyId" = ${companyId}
    `)
  }
}

/* -------------------------------------------------------------------------- */
/*  Incidents « paiement à régulariser »                                      */
/* -------------------------------------------------------------------------- */

/** Vrai si l'achat (borné au tenant) est remboursé en totalité. */
export async function isPurchaseFullyRefunded(companyId: number, purchaseId: number): Promise<boolean> {
  const res = await db.execute(sql`
    SELECT status FROM gift_card_purchases WHERE id = ${purchaseId} AND "companyId" = ${companyId} LIMIT 1
  `)
  return (res.rows[0] as Row | undefined)?.status === "refunded"
}

/** Pro propriétaire d'un compte Stripe connecté (événement signé), ou null. */
export async function findCompanyIdByStripeAccount(accountId: string | null): Promise<number | null> {
  if (!accountId) return null
  const res = await db.execute(sql`SELECT id FROM companies WHERE "stripeAccountId" = ${accountId} LIMIT 1`)
  const r = res.rows[0] as Row | undefined
  return r ? Number(r.id) : null
}

/**
 * Trace durable, unique par session de paiement.
 * - not_debited / double_payment : paiement de réservation (bookingId requis).
 * - purchase_not_applied : achat de carte encaissé sans carte créée (bookingId null).
 */
export async function recordGiftCardIncident(
  input:
    | {
        companyId: number
        bookingId: number
        externalId: string
        kind: "not_debited" | "double_payment" | "paid_after_completion"
        redemptionId?: number | null
      }
    | {
        companyId: number
        bookingId: null
        externalId: string
        kind: "purchase_not_applied"
        amountCents: number | null
      },
): Promise<void> {
  await tolerateMissingTable(async () => {
    let cardId: number | null = null
    let amountCents: number | null = null
    if (input.kind === "purchase_not_applied") {
      amountCents = input.amountCents
    } else {
      const red = await db.execute(sql`
        SELECT "cardId", "amountCents" FROM gift_card_redemptions
        WHERE "companyId" = ${input.companyId} AND "bookingId" = ${input.bookingId}
          AND (id = ${input.redemptionId ?? 0} OR status = 'consumed')
        ORDER BY (id = ${input.redemptionId ?? 0}) DESC LIMIT 1
      `)
      const r = red.rows[0] as Row | undefined
      cardId = r ? Number(r.cardId) : null
      amountCents = r ? Number(r.amountCents) : null
    }
    await db.execute(sql`
      INSERT INTO gift_card_incidents ("companyId", "bookingId", "cardId", "externalPaymentId", kind, "amountCents")
      -- Réservation supprimée entre-temps : signalement sans lien (pas d'échec de clé étrangère).
      VALUES (${input.companyId},
        (SELECT id FROM bookings WHERE id = ${input.bookingId} AND "companyId" = ${input.companyId}),
        ${cardId}, ${input.externalId}, ${input.kind}, ${amountCents})
      ON CONFLICT ("companyId", "externalPaymentId") DO NOTHING
    `)
  }, undefined)
}

export type GiftCardIncident = {
  id: number
  bookingId: number | null
  reference: string | null
  code: string | null
  kind: string
  amountCents: number | null
  bookingStatus: string | null
}

export async function listOpenGiftCardIncidents(companyId: number): Promise<GiftCardIncident[]> {
  return tolerateMissingTable(async () => {
    const res = await db.execute(sql`
      SELECT i.id, i."bookingId", b.reference, b.status AS "bookingStatus", c.code, i.kind, i."amountCents"
      FROM gift_card_incidents i
      LEFT JOIN bookings b ON b.id = i."bookingId" AND b."companyId" = i."companyId"
      LEFT JOIN gift_cards c ON c.id = i."cardId" AND c."companyId" = i."companyId"
      WHERE i."companyId" = ${companyId} AND i."resolvedAt" IS NULL
      ORDER BY i.id DESC LIMIT 50
    `)
    return (res.rows as Row[]).map((r) => ({
      id: Number(r.id),
      bookingId: r.bookingId == null ? null : Number(r.bookingId),
      reference: (r.reference as string | null) ?? null,
      code: (r.code as string | null) ?? null,
      kind: String(r.kind),
      amountCents: r.amountCents == null ? null : Number(r.amountCents),
      bookingStatus: (r.bookingStatus as string | null) ?? null,
    }))
  }, [])
}

/** Vrai si le pro a au moins une carte (le champ reste proposé même si la vente est coupée). */
export async function hasAnyGiftCard(companyId: number): Promise<boolean> {
  return tolerateMissingTable(async () => {
    const res = await db.execute(sql`SELECT 1 FROM gift_cards WHERE "companyId" = ${companyId} LIMIT 1`)
    return res.rows.length > 0
  }, false)
}
