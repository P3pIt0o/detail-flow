import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core"
import { bookings, companies, payments, settings } from "@/lib/db/schema"

/**
 * L185 (point 11) — en virement ou sans acompte, la carte cadeau reste utilisable sur la
 * page de paiement, sans aucun encaissement par carte. PostgreSQL en mémoire (PGlite),
 * Stripe et droits simulés ; aucun réseau.
 */
const { holder, mocks, ctx } = vi.hoisted(() => ({
  holder: { db: null as unknown },
  ctx: { tenantId: 1 },
  mocks: {
    createPayment: vi.fn(async () => ({ externalId: `cs_${Math.random()}`, clientSecret: "secret" })),
    reserveFee: vi.fn(async () => ({ reservationId: 7, feeCents: 90, feeBps: 150, created: true })),
  },
}))

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("@/lib/db", () => ({
  db: new Proxy({}, { get: (_t, prop) => (holder.db as Record<string | symbol, never>)[prop] }),
}))
vi.mock("@/lib/tenant", () => ({
  resolveRequestTenant: async () => ({ id: ctx.tenantId, slug: "atelier" }),
  resolvePublicRequestTenant: async () => ({ id: ctx.tenantId, slug: "atelier" }),
}))
vi.mock("@/lib/booking/rate-limit", () => ({ isPromoRateLimited: async () => false, isBookingRateLimited: async () => false }))
vi.mock("@/lib/email/notifications", () => ({ sendGiftConfirmedEmails: async () => {} }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async (_c: number, f: string) => f === "online_payments" }))
vi.mock("@/lib/leads/server", () => ({ safeSyncLeadFromBooking: async () => {} }))
vi.mock("@/lib/payments/config", () => ({ getDefaultPlatformFeeBps: async () => 150 }))
vi.mock("@/lib/payments/providers", () => ({ getPaymentProvider: () => ({ createPayment: mocks.createPayment }) }))
vi.mock("@/lib/payments/stripe-client", () => ({ getStripe: () => ({ checkout: { sessions: { expire: async () => ({}) } } }) }))
vi.mock("@/lib/payments/platform-fee-ledger", () => ({
  attachExternalPaymentId: async () => {},
  releasePlatformFeeByExternalId: async () => {},
  releasePlatformFeeReservation: async () => {},
  reservePlatformFee: mocks.reserveFee,
}))
vi.mock("@/lib/gift-cards/email", () => ({ sendGiftCardEmails: async () => true, resendGiftCardEmails: async () => true }))

import * as q from "@/lib/gift-cards/queries"
import { createBookingCheckout } from "@/lib/payments/queries"
import { previewGiftCard } from "@/app/(site)/reservation/paiement/checkout-actions"
import { giftCardOnlyBookingId } from "@/lib/booking/page-data"
import { GIFT_ONLY_CODE_REQUIRED, giftOnlyInsufficient, isGiftCardOnly } from "@/lib/booking/deposit"
import { formatPrice } from "@/lib/format"

const A = 1
const B = 2
let pg: PGlite
let seq = 0

const one = async <T = Record<string, unknown>>(s: string, p: unknown[] = []) => (await pg.query(s, p)).rows[0] as T
const booking = (id: number) =>
  one<{ status: string; depositStatus: string | null; depositReceivedAt: unknown }>(
    `SELECT status, "depositStatus", "depositReceivedAt" FROM bookings WHERE id = $1`,
    [id],
  )
const balance = async (id: number) =>
  Number((await one<{ n: number }>(`SELECT "balanceCents" AS n FROM gift_cards WHERE id = $1`, [id])).n)
const choose = (choice: string | null) =>
  pg.query(`UPDATE settings SET "depositMode" = $1 WHERE "companyId" = $2`, [choice, A])

const createTable = (table: PgTable) => {
  const cfg = getTableConfig(table)
  const cols = cfg.columns.map((c) => {
    if (c.name === "id") return `id serial PRIMARY KEY`
    if (c.name === "refundedAmountCents") return `"${c.name}" integer NOT NULL DEFAULT 0`
    return `"${c.name}" ${c.name === "createdAt" || c.name === "updatedAt" ? "timestamp DEFAULT now()" : c.getSQLType()}`
  })
  return `CREATE TABLE ${cfg.name} (${cols.join(", ")});`
}

/** Réservation de 100 € ; `waiting` : en attente de virement. */
const newBooking = async (p: { company?: number; deposit?: number; waiting?: boolean; status?: string } = {}) => {
  const deposit = p.deposit ?? 3000
  const reference = `REF-${++seq}`
  const { id } = await one<{ id: number }>(
    `INSERT INTO bookings("companyId", status, reference, "totalCents", "depositCents", "depositStatus")
     VALUES ($1, $2, $3, 10000, $4, $5) RETURNING id`,
    [p.company ?? A, p.status ?? (deposit > 0 ? "pending_deposit" : "confirmed"), reference, deposit, p.waiting ? "pending" : null],
  )
  return { id: Number(id), reference, status: p.status ?? (deposit > 0 ? "pending_deposit" : "confirmed"), totalCents: 10000, depositCents: deposit }
}

const newCard = (amountCents: number, company = A) =>
  q.createManualCard({ companyId: company, amountCents, currency: "EUR", buyerName: null, recipientName: "Léa", recipientEmail: null, message: null })

const pay = (bookingId: number, code?: string, companyId = A) =>
  createBookingCheckout({ bookingId, companyId, returnUrl: "https://x", giftCardCode: code })

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec([companies, bookings, payments, settings].map(createTable).join("\n"))
  await pg.exec(`CREATE UNIQUE INDEX payments_provider_external ON payments (provider, "externalPaymentId");`)
  await pg.exec(readFileSync(join(process.cwd(), "scripts/gift-cards-migration.sql"), "utf8"))
  await pg.exec(readFileSync(join(process.cwd(), "scripts/deposit-mode-migration.sql"), "utf8"))
  for (const id of [A, B]) {
    await pg.query(
      `INSERT INTO companies(name, "stripeAccountId", currency, "paymentProvider", "paymentsEnabled", "paymentMode", "stripeChargesEnabled") VALUES ($1, $2, 'EUR', 'stripe', true, 'deposit', true)`,
      [`E${id}`, `acct_${id}`],
    )
    await pg.query(`INSERT INTO settings("companyId") VALUES ($1)`, [id])
  }
  holder.db = drizzle(pg)
})

beforeEach(async () => {
  ctx.tenantId = A
  mocks.createPayment.mockClear()
  await choose("transfer")
})

describe("L185 — règle « carte cadeau seule »", () => {
  it("virement en attente ou reçu, ou aucun paiement en ligne sans acompte", () => {
    expect(isGiftCardOnly({ mode: "deposit", depositStatus: "pending", depositCents: 3000 })).toBe(true)
    expect(isGiftCardOnly({ mode: "deposit", depositStatus: "received", depositCents: 3000 })).toBe(true)
    expect(isGiftCardOnly({ mode: "none", depositStatus: null, depositCents: 0 })).toBe(true)
    // Réservation carte déjà en attente : toujours payable par carte.
    expect(isGiftCardOnly({ mode: "none", depositStatus: null, depositCents: 3000 })).toBe(false)
    expect(isGiftCardOnly({ mode: "deposit", depositStatus: null, depositCents: 3000 })).toBe(false)
  })
})

describe("L185 — paiement d'une réservation en attente de virement", () => {
  it("carte qui couvre l'acompte : appliquée sur le total, confirmée, acompte reçu, aucune session de paiement", async () => {
    const b = await newBooking({ waiting: true })
    const card = await newCard(5000)
    expect(await pay(b.id, card.code)).toMatchObject({ ok: true, giftCovered: true, giftCents: 5000, remainingCents: 5000 })
    expect(await booking(b.id)).toMatchObject({ status: "confirmed", depositStatus: "received" })
    expect((await booking(b.id)).depositReceivedAt).toBeTruthy()
    expect(await balance(card.id)).toBe(0)
    expect(mocks.createPayment).not.toHaveBeenCalled()
  })

  it("carte sous l'acompte : refusée, solde intact, réservation inchangée", async () => {
    const b = await newBooking({ waiting: true })
    const card = await newCard(2999)
    expect(await pay(b.id, card.code)).toEqual({ ok: false, error: giftOnlyInsufficient(3000) })
    // Texte de la maquette : le montant de l'acompte est donné.
    expect(giftOnlyInsufficient(3000)).toBe(
      `Cette carte ne couvre pas l’acompte de ${formatPrice(3000)}. Indiquez votre code au professionnel.`,
    )
    expect(await balance(card.id)).toBe(2999)
    expect(await booking(b.id)).toMatchObject({ status: "pending_deposit", depositStatus: "pending" })
    expect(mocks.createPayment).not.toHaveBeenCalled()
  })

  it("sans code : refusé, aucun paiement par carte (même par l'adresse de la page)", async () => {
    const b = await newBooking({ waiting: true })
    expect(await pay(b.id)).toEqual({ ok: false, error: GIFT_ONLY_CODE_REQUIRED })
    expect(mocks.createPayment).not.toHaveBeenCalled()
  })

  it("acompte déjà reçu : ni carte bancaire ni carte cadeau débitée", async () => {
    const b = await newBooking({ waiting: true })
    await pg.query(`UPDATE bookings SET "depositStatus" = 'received' WHERE id = $1`, [b.id])
    const card = await newCard(5000)
    expect(await pay(b.id, card.code)).toEqual({ ok: true, alreadyPaid: true })
    expect(await pay(b.id)).toEqual({ ok: true, alreadyPaid: true })
    expect(await balance(card.id)).toBe(5000)
    expect(mocks.createPayment).not.toHaveBeenCalled()
  })

  it("l'entreprise B ne peut utiliser ni la réservation ni la carte de A", async () => {
    const ofA = await newBooking({ waiting: true })
    const ofB = await newBooking({ company: B, waiting: true })
    const cardA = await newCard(5000)
    const cardB = await newCard(5000, B)
    expect((await pay(ofA.id, cardB.code, B)).ok).toBe(false)
    expect((await pay(ofB.id, cardA.code, B)).ok).toBe(false)
    expect(await balance(cardA.id)).toBe(5000)
    expect(await balance(cardB.id)).toBe(5000)
    expect(await booking(ofA.id)).toMatchObject({ status: "pending_deposit", depositStatus: "pending" })
    ctx.tenantId = B
    expect((await previewGiftCard(ofA.id, cardB.code)).ok).toBe(false)
    expect(await giftCardOnlyBookingId(B, ofA)).toBeNull()
  })

  it("confirmée par le bouton de statut : la carte cadeau n'est plus débitée (pas de double paiement)", async () => {
    const b = await newBooking({ waiting: true })
    const card = await newCard(5000)
    // Ce qu'écrit `updateBookingStatus` : le statut seul, l'acompte reste « en attente ».
    await pg.query(`UPDATE bookings SET status = 'confirmed' WHERE id = $1`, [b.id])
    expect(await pay(b.id, card.code)).toEqual({ ok: true, alreadyPaid: true })
    expect(await pay(b.id)).toEqual({ ok: true, alreadyPaid: true })
    expect((await previewGiftCard(b.id, card.code)).ok).toBe(false)
    expect(await giftCardOnlyBookingId(A, { ...b, status: "confirmed" })).toBeNull()
    expect(await balance(card.id)).toBe(5000)
    expect(mocks.createPayment).not.toHaveBeenCalled()
    // Aucune réception inventée.
    expect((await booking(b.id)).depositReceivedAt).toBeNull()
  })

  it("aperçu du code : même règle que le paiement", async () => {
    const b = await newBooking({ waiting: true })
    expect(await previewGiftCard(b.id, (await newCard(5000)).code)).toEqual({ ok: true, coveredCents: 5000, stripeCents: 0, remainingCents: 5000 })
    expect(await previewGiftCard(b.id, (await newCard(2000)).code)).toEqual({ ok: false, error: giftOnlyInsufficient(3000) })
  })
})

describe("L185 — cartes bancaires et « Pas d'acompte »", () => {
  it("réservation carte déjà en attente : payable par carte, même après le passage au virement ou à « aucun »", async () => {
    for (const choice of ["card", "transfer", "none"]) {
      await choose(choice)
      const b = await newBooking()
      expect((await pay(b.id)).ok).toBe(true)
    }
    expect(mocks.createPayment).toHaveBeenCalledTimes(3)
  })

  it("« Pas d'acompte » : la carte cadeau reste accessible, sans paiement par carte", async () => {
    await choose("none")
    const b = await newBooking({ deposit: 0 })
    expect(await giftCardOnlyBookingId(A, b)).toBe(b.id)
    expect(await pay(b.id)).toEqual({ ok: false, error: GIFT_ONLY_CODE_REQUIRED })
    const card = await newCard(1000)
    expect(await pay(b.id, card.code)).toMatchObject({ ok: true, giftCovered: true, giftCents: 1000, remainingCents: 9000 })
    expect((await booking(b.id)).depositStatus).toBeNull()
    expect(mocks.createPayment).not.toHaveBeenCalled()
    // Carte déjà utilisée : plus de lien.
    expect(await giftCardOnlyBookingId(A, b)).toBeNull()
  })
})

describe("L185 — lien « J'ai une carte cadeau »", () => {
  it("proposé en attente de virement, jamais pour une réservation carte, annulée ou déjà réglée", async () => {
    await newCard(1000)
    const waiting = await newBooking({ waiting: true })
    expect(await giftCardOnlyBookingId(A, waiting)).toBe(waiting.id)
    expect(await giftCardOnlyBookingId(A, { ...waiting, status: "cancelled" })).toBeNull()
    await choose("card")
    expect(await giftCardOnlyBookingId(A, await newBooking())).toBeNull()
    await pg.query(`UPDATE bookings SET "depositStatus" = 'received' WHERE id = $1`, [waiting.id])
    expect(await giftCardOnlyBookingId(A, waiting)).toBeNull()
  })

  it("absent sans paiement en ligne configuré", async () => {
    const b = await newBooking({ waiting: true })
    await pg.query(`UPDATE companies SET "paymentsEnabled" = false WHERE id = $1`, [A])
    expect(await giftCardOnlyBookingId(A, b)).toBeNull()
    await pg.query(`UPDATE companies SET "paymentsEnabled" = true WHERE id = $1`, [A])
  })
})
