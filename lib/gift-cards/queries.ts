import "server-only"
import { randomBytes } from "node:crypto"
import { sql } from "drizzle-orm"
import { db } from "@/lib/db"
import {
  DEFAULT_GIFT_CARD_SETTINGS,
  GIFT_CARD_GENERIC_ERROR,
  computeCoverage,
  computeExpiry,
  generateGiftCode,
  isUsableCard,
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
}

const CARD_COLS = sql`id, "companyId", code, "initialCents", "balanceCents", currency, status, source,
  "buyerName", "buyerEmail", "recipientName", "recipientEmail", message, "createdAt", "expiresAt", "disabledAt"`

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
  }
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "23505"
}

/* -------------------------------------------------------------------------- */
/*  Réglages                                                                  */
/* -------------------------------------------------------------------------- */

export async function getGiftCardSettings(companyId: number): Promise<GiftCardSettings> {
  const res = await db.execute(
    sql`SELECT "enabled", "fixedAmountsCents", "allowCustom" FROM gift_card_settings WHERE "companyId" = ${companyId} LIMIT 1`,
  )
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

export async function createPendingPurchase(input: {
  companyId: number
  amountCents: number
  currency: string
  buyerName: string
  buyerEmail: string
  recipientName: string
  recipientEmail: string | null
  message: string | null
}): Promise<number> {
  const res = await db.execute(sql`
    INSERT INTO gift_card_purchases ("companyId", "amountCents", "currency", "buyerName", "buyerEmail",
      "recipientName", "recipientEmail", "message", "status")
    VALUES (${input.companyId}, ${input.amountCents}, ${input.currency}, ${input.buyerName}, ${input.buyerEmail},
      ${input.recipientName}, ${input.recipientEmail}, ${input.message}, 'pending')
    RETURNING id
  `)
  return Number((res.rows[0] as Row).id)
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
    if (input.amountTotalCents != null && input.amountTotalCents !== Number(p.amountCents)) {
      return { outcome: "amount_mismatch" as const }
    }
    if (p.status === "paid" && p.cardId != null) {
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
): Promise<{ status: string; amountCents: number; recipientName: string; code: string | null } | null> {
  const res = await db.execute(sql`
    SELECT p.status, p."amountCents", p."recipientName", c.code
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

/**
 * Remboursement Stripe d'un achat de carte : achat « refunded » + carte « désactivée »
 * (idempotent). Le tenant est résolu depuis le compte connecté de l'événement.
 */
export async function disableCardForRefundedPayment(input: {
  connectedAccountId: string | null
  paymentIntentId: string | null
}): Promise<boolean> {
  if (!input.connectedAccountId || !input.paymentIntentId) return false
  return db.transaction(async (tx) => {
    const res = await tx.execute(sql`
      UPDATE gift_card_purchases p SET status = 'refunded'
      WHERE p."paymentIntentId" = ${input.paymentIntentId}
        AND p."companyId" = (SELECT id FROM companies WHERE "stripeAccountId" = ${input.connectedAccountId} LIMIT 1)
        AND p.status IN ('paid', 'refunded')
      RETURNING p.id, p."companyId"
    `)
    const r = res.rows[0] as Row | undefined
    if (!r) return false
    await tx.execute(sql`
      UPDATE gift_cards SET status = 'disabled', "disabledAt" = coalesce("disabledAt", now()),
        "disabledReason" = coalesce("disabledReason", 'Paiement remboursé')
      WHERE "purchaseId" = ${Number(r.id)} AND "companyId" = ${Number(r.companyId)} AND status = 'active'
    `)
    return true
  })
}

/* -------------------------------------------------------------------------- */
/*  Utilisation sur une réservation : held → consumed | released              */
/* -------------------------------------------------------------------------- */

export type HoldResult =
  | { ok: true; redemptionId: number; coveredCents: number; stripeCents: number; fullyCovered: boolean }
  | { ok: false; error: string }

/** Libère (dans la transaction) les holds en cours d'une réservation et rend le solde. */
async function releaseHeldForBooking(tx: Tx, companyId: number, bookingId: number): Promise<void> {
  await tx.execute(sql`
    WITH rel AS (
      UPDATE gift_card_redemptions SET status = 'released', "updatedAt" = now()
      WHERE "companyId" = ${companyId} AND "bookingId" = ${bookingId} AND status = 'held'
      RETURNING "cardId", "amountCents"
    )
    UPDATE gift_cards g SET "balanceCents" = g."balanceCents" + r.total
    FROM (SELECT "cardId", sum("amountCents")::integer AS total FROM rel GROUP BY "cardId") r
    WHERE g.id = r."cardId" AND g."companyId" = ${companyId}
  `)
}

/**
 * RÉSERVE le solde (hold) pour une réservation. Carte verrouillée (FOR UPDATE),
 * couverture calculée sur le solde verrouillé, débit atomique garanti par le
 * verrou + CHECK balance ≥ 0. Message d'erreur identique pour inconnu / autre pro /
 * expirée / désactivée.
 */
export async function holdGiftCard(input: {
  companyId: number
  bookingId: number
  rawCode: unknown
  amountDueCents: number
  now?: Date
}): Promise<HoldResult> {
  const now = input.now ?? new Date()
  const code = normalizeGiftCode(input.rawCode)
  if (!code) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
  try {
    return await db.transaction(async (tx): Promise<HoldResult> => {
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

      const cov = computeCoverage({ balanceCents: card.balanceCents, amountDueCents: input.amountDueCents })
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
    if (isUniqueViolation(e)) return { ok: false, error: GIFT_CARD_GENERIC_ERROR }
    throw e
  }
}

/**
 * Sessions Stripe encore rattachées à un hold en cours de cette réservation.
 * L'appelant DOIT les expirer chez Stripe avant de libérer/remplacer le hold,
 * sinon l'ancienne session resterait payable sans que la carte soit débitée.
 */
export async function listHeldRedemptionSessions(companyId: number, bookingId: number): Promise<string[]> {
  const res = await db.execute(sql`
    SELECT "externalPaymentId" FROM gift_card_redemptions
    WHERE "companyId" = ${companyId} AND "bookingId" = ${bookingId} AND status = 'held'
      AND "externalPaymentId" IS NOT NULL
  `)
  return (res.rows as Row[]).map((r) => String(r.externalPaymentId))
}

/** Rend le solde de tous les holds en cours d'une réservation (le client renonce à la carte). */
export async function releaseHeldRedemptionsForBooking(companyId: number, bookingId: number): Promise<void> {
  await db.transaction(async (tx) => {
    await releaseHeldForBooking(tx, companyId, bookingId)
  })
}

export async function attachRedemptionSession(companyId: number, redemptionId: number, externalId: string): Promise<void> {
  await db.execute(sql`
    UPDATE gift_card_redemptions SET "externalPaymentId" = ${externalId}, "updatedAt" = now()
    WHERE id = ${redemptionId} AND "companyId" = ${companyId} AND status = 'held'
  `)
}

/** Libère un hold précis (échec de création Stripe) : solde rendu UNE seule fois. */
export async function releaseRedemption(companyId: number, redemptionId: number): Promise<void> {
  await db.execute(sql`
    WITH rel AS (
      UPDATE gift_card_redemptions SET status = 'released', "updatedAt" = now()
      WHERE id = ${redemptionId} AND "companyId" = ${companyId} AND status = 'held'
      RETURNING "cardId", "amountCents"
    )
    UPDATE gift_cards g SET "balanceCents" = g."balanceCents" + rel."amountCents"
    FROM rel WHERE g.id = rel."cardId" AND g."companyId" = ${companyId}
  `)
}

/** Session Stripe expirée / abandonnée → hold libéré (idempotent). */
export async function releaseRedemptionBySession(companyId: number, externalId: string): Promise<void> {
  await db.execute(sql`
    WITH rel AS (
      UPDATE gift_card_redemptions SET status = 'released', "updatedAt" = now()
      WHERE "companyId" = ${companyId} AND "externalPaymentId" = ${externalId} AND status = 'held'
      RETURNING "cardId", "amountCents"
    )
    UPDATE gift_cards g SET "balanceCents" = g."balanceCents" + rel."amountCents"
    FROM rel WHERE g.id = rel."cardId" AND g."companyId" = ${companyId}
  `)
}

/**
 * Paiement Stripe confirmé → le hold devient définitif. Idempotent (un rejeu ne
 * décrémente rien). Si le hold avait été libéré entre-temps (rechargement de
 * page), on redébite atomiquement si le solde le permet ; sinon "orphan" (journalisé).
 */
export async function consumeRedemptionBySession(input: {
  companyId: number
  bookingId: number
  externalId: string
}): Promise<"consumed" | "already" | "none" | "orphan"> {
  const upd = await db.execute(sql`
    UPDATE gift_card_redemptions SET status = 'consumed', "updatedAt" = now()
    WHERE "companyId" = ${input.companyId} AND "bookingId" = ${input.bookingId}
      AND "externalPaymentId" = ${input.externalId} AND status = 'held'
    RETURNING id
  `)
  if (upd.rows.length > 0) return "consumed"
  const cur = await db.execute(sql`
    SELECT id, status, "cardId", "amountCents" FROM gift_card_redemptions
    WHERE "companyId" = ${input.companyId} AND "bookingId" = ${input.bookingId} AND "externalPaymentId" = ${input.externalId}
    LIMIT 1
  `)
  const r = cur.rows[0] as Row | undefined
  if (!r) return "none"
  if (r.status === "consumed") return "already"
  try {
    return await db.transaction(async (tx) => {
      const debit = await tx.execute(sql`
        UPDATE gift_cards SET "balanceCents" = "balanceCents" - ${Number(r.amountCents)}
        WHERE id = ${Number(r.cardId)} AND "companyId" = ${input.companyId} AND "balanceCents" >= ${Number(r.amountCents)}
        RETURNING id
      `)
      if (debit.rows.length === 0) return "orphan" as const
      await tx.execute(sql`
        UPDATE gift_card_redemptions SET status = 'consumed', "updatedAt" = now()
        WHERE id = ${Number(r.id)} AND "companyId" = ${input.companyId} AND status = 'released'
      `)
      return "consumed" as const
    })
  } catch (e) {
    if (isUniqueViolation(e)) return "orphan"
    throw e
  }
}

/**
 * Carte couvrant 100 % : consomme le hold et confirme la réservation dans UNE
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
  const res = await db.execute(sql`
    SELECT 1 FROM gift_card_redemptions
    WHERE "companyId" = ${companyId} AND "bookingId" = ${bookingId} AND status = 'consumed' LIMIT 1
  `)
  return res.rows.length > 0
}
