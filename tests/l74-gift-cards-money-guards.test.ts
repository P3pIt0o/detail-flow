import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core"
import { bookings, companies, payments } from "@/lib/db/schema"

/**
 * L74 — garde-fous d'argent, exécutés avec le vrai Drizzle sur PostgreSQL en
 * mémoire (PGlite) : réservation annulée ou terminée, parcours sans carte (règle
 * 14), tunnels historiques. Stripe, commission et droits simulés ; aucun réseau.
 */
const { holder, mocks } = vi.hoisted(() => ({
  holder: { db: null as unknown },
  mocks: {
    createPayment: vi.fn(async () => ({ externalId: "cs_plain", clientSecret: "secret" })),
    reserveFee: vi.fn(async () => ({ reservationId: 7, feeCents: 90, feeBps: 150, created: true })),
    expire: vi.fn(async () => ({})),
  },
}))

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/db", () => ({
  db: new Proxy({}, { get: (_t, prop) => (holder.db as Record<string | symbol, never>)[prop] }),
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async (_c: number, f: string) => f === "online_payments" }))
vi.mock("@/lib/leads/server", () => ({ safeSyncLeadFromBooking: async () => {} }))
vi.mock("@/lib/payments/config", () => ({ getDefaultPlatformFeeBps: async () => 150 }))
vi.mock("@/lib/payments/providers", () => ({ getPaymentProvider: () => ({ createPayment: mocks.createPayment }) }))
vi.mock("@/lib/payments/stripe-client", () => ({ getStripe: () => ({ checkout: { sessions: { expire: mocks.expire } } }) }))
vi.mock("@/lib/payments/platform-fee-ledger", () => ({
  attachExternalPaymentId: async () => {},
  releasePlatformFeeByExternalId: async () => {},
  releasePlatformFeeReservation: async () => {},
  reservePlatformFee: mocks.reserveFee,
}))
vi.mock("@/lib/gift-cards/email", () => ({ sendGiftCardEmails: async () => true, resendGiftCardEmails: async () => true }))

import * as q from "@/lib/gift-cards/queries"
import { canOperateGiftCards } from "@/lib/gift-cards/checkout"
import { closeBookingGiftSessions, createBookingCheckout, settlePaymentPaid } from "@/lib/payments/queries"
import { buildCheckoutIdempotencyKey } from "@/lib/payments/platform-fee-ledger-logic"

const A = 1
let pg: PGlite
let seq = 0

const one = async <T = Record<string, unknown>>(s: string, p: unknown[] = []) => (await pg.query(s, p)).rows[0] as T
const status = async (id: number) => (await one<{ status: string }>(`SELECT status FROM bookings WHERE id = $1`, [id])).status
const balance = async (id: number) =>
  Number((await one<{ n: number }>(`SELECT "balanceCents" AS n FROM gift_cards WHERE id = $1`, [id])).n)
const incidents = async (bookingId: number) =>
  (await pg.query(`SELECT kind FROM gift_card_incidents WHERE "bookingId" = $1`, [bookingId])).rows.map(
    (r) => (r as { kind: string }).kind,
  )

/** Colonnes tirées du schéma Drizzle (types seuls, sans contraintes). */
const createTable = (table: PgTable) => {
  const cfg = getTableConfig(table)
  const cols = cfg.columns.map((c) => {
    const type = c.getSQLType()
    if (c.name === "id") return `id serial PRIMARY KEY`
    if (c.name === "refundedAmountCents") return `"${c.name}" integer NOT NULL DEFAULT 0`
    return `"${c.name}" ${c.name === "createdAt" || c.name === "updatedAt" ? "timestamp DEFAULT now()" : type}`
  })
  return `CREATE TABLE ${cfg.name} (${cols.join(", ")});`
}

const newBooking = async (state: string) =>
  Number(
    (
      await one<{ id: number }>(
        `INSERT INTO bookings("companyId", status, reference, "totalCents", "depositCents") VALUES ($1, $2, $3, 10000, 3000) RETURNING id`,
        [A, state, `R${++seq}`],
      )
    ).id,
  )

/** Carte de 100 €, 20 € réservés sur la réservation, session `cs` en attente. */
const withHold = async (bookingId: number, cs: string) => {
  const c = await q.createManualCard({ companyId: A, amountCents: 10_000, currency: "EUR", buyerName: null, recipientName: "Léa", recipientEmail: null, message: null })
  const h = await q.holdGiftCard({ companyId: A, bookingId, rawCode: c.code, amountDueCents: 2000 })
  if (!h.ok) throw new Error(h.error)
  await q.attachRedemptionSession(A, h.redemptionId, cs)
  await pg.query(
    `INSERT INTO payments("companyId", "bookingId", provider, "externalPaymentId", type, status, "grossAmountCents") VALUES ($1, $2, 'stripe', $3, 'deposit', 'pending', 1000)`,
    [A, bookingId, cs],
  )
  return { card: c, redemptionId: h.redemptionId }
}

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec([companies, bookings, payments].map(createTable).join("\n"))
  await pg.exec(`CREATE UNIQUE INDEX payments_provider_external ON payments (provider, "externalPaymentId");`)
  await pg.exec(readFileSync(join(process.cwd(), "scripts/gift-cards-migration.sql"), "utf8"))
  await pg.query(
    `INSERT INTO companies(name, "stripeAccountId", currency, "paymentProvider", "paymentsEnabled", "paymentMode", "stripeChargesEnabled") VALUES ('A', 'acct_1', 'EUR', 'stripe', true, 'deposit', true)`,
  )
  holder.db = drizzle(pg)
})

describe("L74 — réservation annulée", () => {
  it("paiement tardif : reste annulée, carte non débitée, solde rendu", async () => {
    const bk = await newBooking("cancelled")
    const { card, redemptionId } = await withHold(bk, "cs_cancel")
    await settlePaymentPaid({ externalId: "cs_cancel", companyId: A, bookingId: bk })
    expect(await status(bk)).toBe("cancelled")
    const outcome = () => q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: "cs_cancel", redemptionId })
    expect(await outcome()).toBe("orphan")
    expect(await outcome()).toBe("orphan")
    expect(await balance(card.id)).toBe(10_000)
    expect(await q.isBookingCancelled(A, bk)).toBe(true)
    expect(await q.isBookingCancelled(2, bk)).toBe(false)
    await q.recordGiftCardIncident({ companyId: A, bookingId: bk, externalId: "cs_cancel", kind: "not_debited" })
    expect((await q.listOpenGiftCardIncidents(A)).find((i) => i.bookingId === bk)?.bookingStatus).toBe("cancelled")
    expect(await q.listOpenGiftCardIncidents(2)).toEqual([])
  })

  it("code saisi sur une réservation annulée : refus, aucune session Stripe", async () => {
    const bk = await newBooking("cancelled")
    mocks.createPayment.mockClear()
    const r = await createBookingCheckout({ bookingId: bk, companyId: A, returnUrl: "https://x", giftCardCode: "CADEAU-AAAA-AAAA" })
    expect(r.ok).toBe(false)
    expect(mocks.createPayment).not.toHaveBeenCalled()
  })
})

describe("L74 — réservation terminée", () => {
  it("remboursement : aucun recrédit, un seul signalement même rejoué", async () => {
    const bk = await newBooking("pending_deposit")
    const { card } = await withHold(bk, "cs_done")
    await q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: "cs_done" })
    await pg.query(`UPDATE bookings SET status = 'completed' WHERE id = $1`, [bk])
    const refund = () => (holder.db as ReturnType<typeof drizzle>).transaction((tx) => q.recreditGiftCardsForBooking(tx as never, A, bk))
    await refund()
    await refund()
    expect(await balance(card.id)).toBe(8000)
    expect(await incidents(bk)).toEqual(["refund_after_completion"])
  })

  it("paiement après la fin : statut inchangé, carte débitée, signalement", async () => {
    const bk = await newBooking("completed")
    const { card, redemptionId } = await withHold(bk, "cs_late")
    await settlePaymentPaid({ externalId: "cs_late", companyId: A, bookingId: bk })
    expect(await status(bk)).toBe("completed")
    expect(await q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: "cs_late", redemptionId })).toBe("consumed")
    expect(await balance(card.id)).toBe(8000)
    expect(await incidents(bk)).toEqual(["paid_after_completion"])
  })

  it("un autre pro ne marque ni ne signale rien", async () => {
    const bk = await newBooking("completed")
    await withHold(bk, "cs_other")
    expect(await q.bookingHasGiftRedemption(2, bk)).toBe(false)
    await (holder.db as ReturnType<typeof drizzle>).transaction((tx) => q.recreditGiftCardsForBooking(tx as never, 2, bk))
    expect(await incidents(bk)).toEqual([])
  })
})

describe("L74 — règle 14 : sans carte, paiement inchangé", () => {
  it("montant, commission, clé d'idempotence et ligne payments", async () => {
    const bk = await newBooking("pending_deposit")
    mocks.createPayment.mockClear()
    mocks.expire.mockClear()
    const r = await createBookingCheckout({ bookingId: bk, companyId: A, returnUrl: "https://x" })
    expect(r).toMatchObject({ ok: true, amountCents: 3000, type: "deposit" })
    expect(mocks.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        amountCents: 3000,
        applicationFeeCents: 90,
        idempotencyKey: buildCheckoutIdempotencyKey(7),
        metadata: { bookingId: String(bk), companyId: String(A), type: "deposit" },
      }),
    )
    expect(mocks.expire).not.toHaveBeenCalled()
    expect(
      await one(`SELECT status, "grossAmountCents", "platformFeeAmountCents" FROM payments WHERE "bookingId" = $1`, [bk]),
    ).toEqual({ status: "pending", grossAmountCents: 3000, platformFeeAmountCents: 90 })
    await settlePaymentPaid({ externalId: "cs_plain", companyId: A, bookingId: bk })
    expect(await status(bk)).toBe("confirmed")
  })
})

type TestTx = Parameters<typeof q.recreditGiftExcessForBooking>[0]
const inTx = <T>(fn: (tx: TestTx) => Promise<T>) =>
  (holder.db as ReturnType<typeof drizzle>).transaction((tx) => fn(tx as unknown as TestTx))

describe("L74 — total baissé après débit", () => {
  it("l'excédent revient sur la carte, une seule fois, borné au tenant", async () => {
    const bk = await newBooking("confirmed")
    const { card } = await withHold(bk, "cs_lower")
    await q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: "cs_lower" })
    await inTx((tx) => q.recreditGiftExcessForBooking(tx, 2, bk, 0))
    expect(await balance(card.id)).toBe(8000)
    await inTx((tx) => q.recreditGiftExcessForBooking(tx, A, bk, 1500))
    await inTx((tx) => q.recreditGiftExcessForBooking(tx, A, bk, 1500))
    expect(await balance(card.id)).toBe(8500)
    expect((await q.getBookingGiftSummary(A, bk)).cents).toBe(1500)
    await inTx((tx) => q.recreditGiftExcessForBooking(tx, A, bk, 0))
    expect(await balance(card.id)).toBe(10_000)
    expect((await q.getBookingGiftSummary(A, bk)).cents).toBe(0)
  })

  it("compte le paiement en ligne net des remboursements", async () => {
    const bk = await newBooking("confirmed")
    const { card } = await withHold(bk, "cs_online")
    await q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: "cs_online" })
    await pg.query(
      `UPDATE payments SET status = 'paid', "refundedAmountCents" = 200 WHERE "externalPaymentId" = 'cs_online'`,
    )
    // Dû 25 € : 8 € nets en ligne + 20 € par carte → 3 € de trop.
    await inTx((tx) => q.recreditGiftExcessForBooking(tx, A, bk, 2500))
    expect(await balance(card.id)).toBe(8300)
  })

  it("rendez-vous terminé : rien", async () => {
    const bk = await newBooking("completed")
    const { card } = await withHold(bk, "cs_lower_done")
    await q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: "cs_lower_done" })
    await inTx((tx) => q.recreditGiftExcessForBooking(tx, A, bk, 0))
    expect(await balance(card.id)).toBe(8000)
  })
})

describe("L74 — annulation avec paiement ouvert", () => {
  it("session expirée chez Stripe et solde rendu", async () => {
    const bk = await newBooking("cancelled")
    const { card } = await withHold(bk, "cs_open")
    mocks.expire.mockClear()
    await closeBookingGiftSessions(A, bk)
    expect(mocks.expire).toHaveBeenCalledWith("cs_open", {}, { stripeAccount: "acct_1" })
    expect(await balance(card.id)).toBe(10_000)
  })

  it("sans carte ou autre pro : aucune session touchée (règle 14)", async () => {
    const plain = await newBooking("cancelled")
    const withCard = await newBooking("cancelled")
    await withHold(withCard, "cs_foreign")
    mocks.expire.mockClear()
    await closeBookingGiftSessions(A, plain)
    await closeBookingGiftSessions(2, withCard)
    expect(mocks.expire).not.toHaveBeenCalled()
  })

  it("réservation supprimée : le signalement reste enregistrable", async () => {
    await q.recordGiftCardIncident({ companyId: A, bookingId: 999_999, externalId: "cs_gone", kind: "not_debited" })
    expect(
      await one(`SELECT "bookingId", kind FROM gift_card_incidents WHERE "externalPaymentId" = 'cs_gone'`),
    ).toEqual({ bookingId: null, kind: "not_debited" })
  })
})

describe("L74 — tunnels historiques", () => {
  it.each(["spirit-acs", "rozan"])("%s : aucune carte cadeau", async (key) => {
    expect(await canOperateGiftCards(A)).toBe(true)
    await pg.query(`UPDATE companies SET "customSiteKey" = $1 WHERE id = $2`, [key, A])
    expect(await canOperateGiftCards(A)).toBe(false)
    await pg.query(`UPDATE companies SET "customSiteKey" = NULL WHERE id = $1`, [A])
  })
})
