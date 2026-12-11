import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { PgDialect } from "drizzle-orm/pg-core"
import type { SQL } from "drizzle-orm"

/**
 * L74 — Tests de COMPORTEMENT des cartes cadeaux sur une vraie base PostgreSQL en
 * mémoire (PGlite), migration L74 appliquée. Stripe, e-mails, droits de plan
 * simulés. Aucune connexion réseau, jamais Neon. Toujours lancés.
 * (La concurrence réelle à deux connexions reste dans l74-gift-cards-tenants, base de dev.)
 */
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

type Q = { query: (q: string, p: unknown[]) => Promise<{ rows: unknown[] }> }
const { holder, mocks } = vi.hoisted(() => ({
  holder: { pg: null as null | (Q & { transaction: <T>(fn: (t: Q) => Promise<T>) => Promise<T> }), tenant: 1 },
  mocks: {
    canUseFeature: vi.fn(async () => true),
    paymentConfig: vi.fn(async (companyId: number) => ({ canCollect: true, stripeAccountId: `acct_${companyId}` })),
    sendGiftCardEmails: vi.fn(async () => true),
    resendGiftCardEmails: vi.fn(async () => true),
    consumeFee: vi.fn(async () => {}),
    reserveFee: vi.fn(async () => ({ reservationId: 1, feeCents: 0, created: true })),
    defaultBps: vi.fn(async () => 0),
    provider: null as null | { createPayment: ReturnType<typeof vi.fn>; listSucceededRefunds?: ReturnType<typeof vi.fn> },
    listRefunds: vi.fn(async (): Promise<{ externalRefundId: string; amountCents: number }[]> => []),
  },
}))

vi.mock("@/lib/db", () => {
  const dialect = new PgDialect()
  const exec = (c: Q) => async (q: SQL) => {
    const r = dialect.sqlToQuery(q)
    return c.query(r.sql, r.params as unknown[])
  }
  return {
    db: {
      execute: (q: SQL) => exec(holder.pg!)(q),
      transaction: <T,>(fn: (tx: { execute: (q: SQL) => Promise<{ rows: unknown[] }> }) => Promise<T>) =>
        holder.pg!.transaction((t) => fn({ execute: exec(t) })),
    },
  }
})
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: mocks.canUseFeature }))
vi.mock("@/lib/payments/queries", () => ({
  getCompanyPaymentConfig: mocks.paymentConfig,
  getStripeAccountIdForCompany: async (companyId: number) => `acct_${companyId}`,
}))
vi.mock("@/lib/payments/providers", () => ({ getPaymentProvider: () => mocks.provider }))
vi.mock("@/lib/payments/config", () => ({ getDefaultPlatformFeeBps: mocks.defaultBps }))
vi.mock("@/lib/payments/platform-fee-ledger", () => ({
  attachExternalPaymentId: async () => {},
  consumePlatformFeeReservation: mocks.consumeFee,
  releasePlatformFeeReservation: async () => {},
  reservePlatformFee: mocks.reserveFee,
}))
vi.mock("@/lib/gift-cards/email", () => ({
  sendGiftCardEmails: mocks.sendGiftCardEmails,
  resendGiftCardEmails: mocks.resendGiftCardEmails,
}))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({ tenant: { id: holder.tenant, currency: "EUR" } }),
  requireCompanyRole: async () => ({ tenant: { id: holder.tenant, currency: "EUR" } }),
}))

import * as q from "@/lib/gift-cards/queries"
import { sanitizeGiftCardSettings, GIFT_CARD_GENERIC_ERROR, GIFT_PAYMENT_BUSY_ERROR } from "@/lib/gift-cards/logic"
import {
  canOperateGiftCards,
  processGiftCardCheckoutPaid,
  startGiftCardPurchase,
} from "@/lib/gift-cards/checkout"
import {
  createManualGiftCardAction,
  disableGiftCardAction,
  resendGiftCardEmailAction,
} from "@/app/admin/(dashboard)/cartes-cadeaux/actions"

const A = 1
const B = 2
let pg: PGlite

const one = async <T = Record<string, unknown>>(s: string, p: unknown[] = []) => (await pg.query(s, p)).rows[0] as T
const n = async (s: string, p: unknown[] = []) => Number((await one<{ n: number }>(s, p)).n)
const balance = async (id: number) => n(`SELECT "balanceCents" AS n FROM gift_cards WHERE id = $1`, [id])
let bookingSeq = 0
const newBooking = async (companyId = A, status = "pending_deposit") =>
  Number((await one<{ id: number }>(`INSERT INTO bookings("companyId", status, reference) VALUES ($1, $2, $3) RETURNING id`, [companyId, status, `R${++bookingSeq}`])).id)
const card = async (companyId = A, cents = 10_000) =>
  q.createManualCard({ companyId, amountCents: cents, currency: "EUR", buyerName: null, recipientName: "Léa", recipientEmail: null, message: null })

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text, "stripeAccountId" text, "customSiteKey" text, currency text DEFAULT 'EUR');
    CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" int REFERENCES companies(id), status text, reference text);
    INSERT INTO companies(name, "stripeAccountId") VALUES ('A', 'acct_1'), ('B', 'acct_2');
  `)
  await pg.exec(readFileSync(join(process.cwd(), "scripts/gift-cards-migration.sql"), "utf8"))
  holder.pg = pg as never
})

beforeEach(() => {
  holder.tenant = A
  mocks.canUseFeature.mockImplementation(async () => true)
  mocks.paymentConfig.mockImplementation(async (companyId: number) => ({ canCollect: true, stripeAccountId: `acct_${companyId}` }))
  mocks.sendGiftCardEmails.mockClear()
  mocks.resendGiftCardEmails.mockReset()
  mocks.resendGiftCardEmails.mockImplementation(async () => true)
  mocks.consumeFee.mockClear()
  mocks.reserveFee.mockClear()
  mocks.defaultBps.mockImplementation(async () => 0)
  mocks.listRefunds.mockReset()
  mocks.listRefunds.mockImplementation(async () => [])
  mocks.provider = { createPayment: vi.fn(), listSucceededRefunds: mocks.listRefunds }
})

describe("L74 — D5 : montants", () => {
  it("7 montants fixes et plus sont acceptés", () => {
    const r = sanitizeGiftCardSettings({ enabled: true, allowCustom: false, fixedAmountsCents: [2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000] })
    expect(r.ok && r.value.fixedAmountsCents).toHaveLength(8)
  })
  it("montant fixe à 19,99 € ou 500,01 € refusé", () => {
    expect(sanitizeGiftCardSettings({ enabled: true, fixedAmountsCents: [1999] }).ok).toBe(false)
    expect(sanitizeGiftCardSettings({ enabled: true, fixedAmountsCents: [50001] }).ok).toBe(false)
    expect(sanitizeGiftCardSettings({ enabled: true, fixedAmountsCents: [2000, 50000] }).ok).toBe(true)
  })
  it("carte manuelle à 19,99 € ou 500,01 € refusée, 20 € acceptée", async () => {
    const base = { buyerName: "", recipientName: "", recipientEmail: "", message: "" }
    expect((await createManualGiftCardAction({ ...base, amountCents: 1999 })).ok).toBe(false)
    expect((await createManualGiftCardAction({ ...base, amountCents: 50001 })).ok).toBe(false)
    expect((await createManualGiftCardAction({ ...base, amountCents: 2000 })).ok).toBe(true)
  })
})

describe("L74 — webhook d'achat", () => {
  const paid = async (companyId: number, purchaseId: number, session: string, account: string | null, amount = 5000) =>
    processGiftCardCheckoutPaid(
      { id: session, payment_status: "paid", payment_intent: `pi_${session}`, amount_total: amount, currency: "eur", metadata: { kind: "gift_card_purchase", companyId: String(companyId), purchaseId: String(purchaseId) } },
      account,
    )
  const pending = async (companyId = A, amountCents = 5000) => {
    const id = (await q.createPendingPurchase({ companyId, amountCents, currency: "EUR", buyerName: "Paul", buyerEmail: "p@x.fr", recipientName: "Léa", recipientEmail: null, message: null }))!
    return id
  }

  it("rejeu : une seule carte ; l'e-mail n'est réclamé qu'une fois", async () => {
    const pid = await pending()
    await q.attachPurchaseSession(A, pid, "cs_replay")
    expect((await paid(A, pid, "cs_replay", "acct_1")).outcome).toBe("created")
    expect((await paid(A, pid, "cs_replay", "acct_1")).outcome).toBe("already")
    expect(await n(`SELECT count(*)::int AS n FROM gift_cards WHERE "purchaseId" = $1`, [pid])).toBe(1)
    expect(await q.claimGiftEmail(A, pid, "buyer")).toBe(true)
    await q.markGiftEmail(A, pid, "buyer", "sent")
    expect(await q.claimGiftEmail(A, pid, "buyer")).toBe(false)
  })

  it("mauvais compte connecté ou absent : rien n'est créé", async () => {
    const pid = await pending()
    await q.attachPurchaseSession(A, pid, "cs_wrong")
    expect((await paid(A, pid, "cs_wrong", "acct_2")).outcome).toBe("account_mismatch")
    expect((await paid(A, pid, "cs_wrong", null)).outcome).toBe("account_mismatch")
    expect(await n(`SELECT count(*)::int AS n FROM gift_cards WHERE "purchaseId" = $1`, [pid])).toBe(0)
    expect(mocks.sendGiftCardEmails).not.toHaveBeenCalled()
  })

  it("montant différent : erreur levée, aucune carte", async () => {
    const pid = await pending()
    await q.attachPurchaseSession(A, pid, "cs_amount")
    await expect(paid(A, pid, "cs_amount", "acct_1", 4000)).rejects.toThrow(/amount_mismatch/)
    expect(await n(`SELECT count(*)::int AS n FROM gift_cards WHERE "purchaseId" = $1`, [pid])).toBe(0)
  })

  it("remboursement total d'achat : carte désactivée une fois, rejeu sans effet ; autre compte sans effet", async () => {
    const pid = await pending()
    await q.attachPurchaseSession(A, pid, "cs_refund")
    const r = await paid(A, pid, "cs_refund", "acct_1")
    expect(r.outcome).toBe("created")
    const refund = (account: string) =>
      q.applyGiftPurchaseRefund({ connectedAccountId: account, paymentIntentId: "pi_cs_refund", refundId: "re_full", amountCents: 5000 })
    expect(await refund("acct_2")).toBe("ignored")
    expect((await one<{ status: string }>(`SELECT status FROM gift_cards WHERE "purchaseId" = $1`, [pid])).status).toBe("active")
    expect(await refund("acct_1")).toBe("applied")
    const first = await one<{ status: string; disabledAt: Date }>(`SELECT status, "disabledAt" FROM gift_cards WHERE "purchaseId" = $1`, [pid])
    expect(first.status).toBe("disabled")
    expect(await refund("acct_1")).toBe("already")
    const again = await one<{ disabledAt: Date }>(`SELECT "disabledAt" FROM gift_cards WHERE "purchaseId" = $1`, [pid])
    expect(new Date(again.disabledAt).getTime()).toBe(new Date(first.disabledAt).getTime())
    expect((await one<{ status: string }>(`SELECT status FROM gift_card_purchases WHERE id = $1`, [pid])).status).toBe("refunded")
  })

  it("M4 : le 11e achat en attente est refusé", async () => {
    await pg.query(`UPDATE gift_card_purchases SET status = 'cancelled' WHERE "companyId" = $1 AND status = 'pending'`, [B])
    for (let i = 0; i < 10; i++) expect(await pending(B)).not.toBeNull()
    expect(await q.createPendingPurchase({ companyId: B, amountCents: 5000, currency: "EUR", buyerName: "x", buyerEmail: "x@x.fr", recipientName: "y", recipientEmail: null, message: null })).toBeNull()
    // Un autre pro n'est pas bloqué.
    expect(await pending(A)).not.toBeNull()
    await pg.query(`UPDATE gift_card_purchases SET status = 'cancelled' WHERE status = 'pending'`)
  })
})

describe("L74 — utilisation et D3 (recrédit)", () => {
  it("paiement Stripe : hold consommé une fois, rejeu sans double débit", async () => {
    const c = await card()
    const bk = await newBooking()
    const h = await q.holdGiftCard({ companyId: A, bookingId: bk, rawCode: c.code, amountDueCents: 6000 })
    expect(h.ok).toBe(true)
    if (!h.ok) return
    expect(h.coveredCents).toBe(6000)
    expect(await balance(c.id)).toBe(4000)
    expect(await q.attachRedemptionSession(A, h.redemptionId, "cs_b1")).toBe(true)
    expect(await q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: "cs_b1", redemptionId: h.redemptionId })).toBe("consumed")
    expect(await q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: "cs_b1", redemptionId: h.redemptionId })).toBe("already")
    expect(await balance(c.id)).toBe(4000)
    expect((await q.getBookingGiftSummary(A, bk)).cents).toBe(6000)
  })

  it("annulation puis remboursement total : un seul recrédit, même rejoué", async () => {
    const c = await card()
    const bk = await newBooking()
    const h = await q.holdGiftCard({ companyId: A, bookingId: bk, rawCode: c.code, amountDueCents: 3000 })
    if (!h.ok) throw new Error(h.error)
    await q.attachRedemptionSession(A, h.redemptionId, "cs_d3")
    await q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: "cs_d3" })
    expect(await balance(c.id)).toBe(7000)
    const tx = { execute: dbExec }
    await q.recreditGiftCardsForBooking(tx as never, A, bk)
    await q.recreditGiftCardsForBooking(tx as never, A, bk)
    expect(await balance(c.id)).toBe(10_000)
    // Le webhook rejoué après recrédit ne redébite pas.
    expect(await q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: "cs_d3" })).toBe("already")
    expect(await balance(c.id)).toBe(10_000)
  })

  it("rien à recréditer (absence, ou seulement un hold) : solde inchangé", async () => {
    const c = await card()
    const bk = await newBooking()
    const tx = { execute: dbExec }
    await q.recreditGiftCardsForBooking(tx as never, A, bk)
    expect(await balance(c.id)).toBe(10_000)
    const h = await q.holdGiftCard({ companyId: A, bookingId: bk, rawCode: c.code, amountDueCents: 2000 })
    expect(h.ok).toBe(true)
    await q.recreditGiftCardsForBooking(tx as never, A, bk)
    expect(await balance(c.id)).toBe(8000)
  })

  it("carte désactivée : recréditée mais jamais réactivée, ni validité prolongée", async () => {
    const c = await card()
    const bk = await newBooking()
    const h = await q.holdGiftCard({ companyId: A, bookingId: bk, rawCode: c.code, amountDueCents: 5000 })
    if (!h.ok) throw new Error(h.error)
    await q.attachRedemptionSession(A, h.redemptionId, "cs_dis")
    await q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: "cs_dis" })
    expect(await q.disableCard(A, c.id, "test")).toBe(true)
    await q.recreditGiftCardsForBooking({ execute: dbExec } as never, A, bk)
    const after = await q.getCardById(A, c.id)
    expect(after?.status).toBe("disabled")
    expect(after?.balanceCents).toBe(10_000)
    expect(after?.expiresAt.getTime()).toBe(c.expiresAt.getTime())
  })

  it("carte couvrant tout : réservation confirmée ; réservation annulée jamais ressuscitée", async () => {
    const c = await card()
    const bk = await newBooking()
    const h = await q.holdGiftCard({ companyId: A, bookingId: bk, rawCode: c.code, amountDueCents: 4000 })
    if (!h.ok) throw new Error(h.error)
    expect(h.fullyCovered).toBe(true)
    expect(await q.confirmBookingWithGiftCard({ companyId: A, bookingId: bk, redemptionId: h.redemptionId })).toBe(true)
    expect((await one<{ status: string }>(`SELECT status FROM bookings WHERE id = $1`, [bk])).status).toBe("confirmed")
    expect(await q.confirmBookingWithGiftCard({ companyId: A, bookingId: bk, redemptionId: h.redemptionId })).toBe(false)

    const c2 = await card()
    const bk2 = await newBooking(A, "cancelled")
    const h2 = await q.holdGiftCard({ companyId: A, bookingId: bk2, rawCode: c2.code, amountDueCents: 4000 })
    if (!h2.ok) throw new Error(h2.error)
    expect(await q.confirmBookingWithGiftCard({ companyId: A, bookingId: bk2, redemptionId: h2.redemptionId })).toBe(false)
    expect((await one<{ status: string }>(`SELECT status FROM bookings WHERE id = $1`, [bk2])).status).toBe("cancelled")
    expect(await balance(c2.id)).toBe(10_000)
  })
})

describe("L74 — B6 : holds concurrents et incidents", () => {
  it("hold récent d'une autre requête : refus « paiement en cours », solde intact", async () => {
    const c = await card()
    const bk = await newBooking()
    const h = await q.holdGiftCard({ companyId: A, bookingId: bk, rawCode: c.code, amountDueCents: 3000 })
    expect(h.ok).toBe(true)
    // Second onglet : le hold sans session est récent → refusé, rien libéré.
    const h2 = await q.holdGiftCard({ companyId: A, bookingId: bk, rawCode: c.code, amountDueCents: 3000 })
    expect(h2).toEqual({ ok: false, error: GIFT_PAYMENT_BUSY_ERROR })
    expect(await q.releaseHeldRedemptionsForBooking(A, bk)).toBe(false)
    expect(await balance(c.id)).toBe(7000)
  })

  it("hold dont la session a été expirée par l'appelant : remplacé, solde rendu puis redébité une fois", async () => {
    const c = await card()
    const bk = await newBooking()
    const h = await q.holdGiftCard({ companyId: A, bookingId: bk, rawCode: c.code, amountDueCents: 3000 })
    if (!h.ok) throw new Error(h.error)
    await q.attachRedemptionSession(A, h.redemptionId, "cs_old")
    const h2 = await q.holdGiftCard({ companyId: A, bookingId: bk, rawCode: c.code, amountDueCents: 2000, expiredSessionIds: ["cs_old"] })
    expect(h2.ok).toBe(true)
    expect(await balance(c.id)).toBe(8000)
    // L'ancien hold libéré ne peut plus recevoir de session.
    expect(await q.attachRedemptionSession(A, h.redemptionId, "cs_late")).toBe(false)
  })

  it("hold introuvable au paiement : « orphan », un seul incident même rejoué", async () => {
    const bk = await newBooking()
    expect(await q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: "cs_orphan", redemptionId: 999_999 })).toBe("orphan")
    await q.recordGiftCardIncident({ companyId: A, bookingId: bk, externalId: "cs_orphan", kind: "not_debited", redemptionId: 999_999 })
    await q.recordGiftCardIncident({ companyId: A, bookingId: bk, externalId: "cs_orphan", kind: "not_debited", redemptionId: 999_999 })
    expect(await n(`SELECT count(*)::int AS n FROM gift_card_incidents WHERE "externalPaymentId" = 'cs_orphan'`)).toBe(1)
    expect((await q.listOpenGiftCardIncidents(A)).some((i) => i.bookingId === bk)).toBe(true)
  })
})

describe("L74 — D1 / D2 / D4", () => {
  it("D1 sans droit « paiements en ligne » : ni vente, ni ajout manuel, ni utilisation", async () => {
    mocks.canUseFeature.mockImplementation(async () => false)
    await q.saveGiftCardSettings(A, { enabled: true, fixedAmountsCents: [5000], allowCustom: false })
    expect(await canOperateGiftCards(A)).toBe(false)
    const buy = await startGiftCardPurchase({ companyId: A, amountCents: 5000, buyerName: "P", buyerEmail: "p@x.fr", recipientName: "L", recipientEmail: "", message: "", returnUrl: "https://x" })
    expect(buy.ok).toBe(false)
    const man = await createManualGiftCardAction({ amountCents: 5000, buyerName: "", recipientName: "", recipientEmail: "", message: "" })
    expect(man.ok).toBe(false)
  })

  it("D1 Stripe non prêt : même refus", async () => {
    mocks.paymentConfig.mockImplementation(async () => ({ canCollect: false, stripeAccountId: "acct_1" }))
    expect(await canOperateGiftCards(A)).toBe(false)
  })

  it("D2 vente décochée : vente refusée, carte existante toujours utilisable", async () => {
    const c = await card()
    await q.saveGiftCardSettings(A, { enabled: false, fixedAmountsCents: [5000], allowCustom: false })
    const buy = await startGiftCardPurchase({ companyId: A, amountCents: 5000, buyerName: "P", buyerEmail: "p@x.fr", recipientName: "L", recipientEmail: "", message: "", returnUrl: "https://x" })
    expect(buy.ok).toBe(false)
    expect(await canOperateGiftCards(A)).toBe(true)
    expect(await q.hasAnyGiftCard(A)).toBe(true)
    const h = await q.holdGiftCard({ companyId: A, bookingId: await newBooking(), rawCode: c.code, amountDueCents: 2000 })
    expect(h.ok).toBe(true)
  })

  it("D4 acompte en ligne nul : la carte s'applique sur le total, le reste sur place", async () => {
    const c = await card(A, 5000)
    const h = await q.holdGiftCard({ companyId: A, bookingId: await newBooking(), rawCode: c.code, amountDueCents: 18_000, onSiteOnly: true })
    expect(h).toMatchObject({ ok: true, coveredCents: 5000, stripeCents: 0, fullyCovered: true })
    expect(await balance(c.id)).toBe(0)
  })
})

describe("L74 — isolation tenant A / tenant B", () => {
  it("B ne peut ni utiliser, ni lister, ni désactiver, ni lire la carte de A", async () => {
    const c = await card(A)
    const bkB = await newBooking(B)
    expect(await q.holdGiftCard({ companyId: B, bookingId: bkB, rawCode: c.code, amountDueCents: 1000 })).toEqual({ ok: false, error: GIFT_CARD_GENERIC_ERROR })
    expect((await q.listGiftCards(B)).some((x) => x.id === c.id)).toBe(false)
    expect(await q.getCardByCode(B, c.code)).toBeNull()
    expect(await q.getCardById(B, c.id)).toBeNull()
    expect(await q.disableCard(B, c.id, "pirate")).toBe(false)
    holder.tenant = B
    expect((await disableGiftCardAction(c.id)).ok).toBe(false)
    expect((await q.getCardById(A, c.id))?.status).toBe("active")
    expect(await balance(c.id)).toBe(10_000)
  })

  it("B ne recrédite pas, ne consomme pas et ne voit pas les incidents ni la part carte de A", async () => {
    const c = await card(A)
    const bk = await newBooking(A)
    const h = await q.holdGiftCard({ companyId: A, bookingId: bk, rawCode: c.code, amountDueCents: 3000 })
    if (!h.ok) throw new Error(h.error)
    await q.attachRedemptionSession(A, h.redemptionId, "cs_iso")
    expect(await q.attachRedemptionSession(B, h.redemptionId, "cs_pirate")).toBe(false)
    expect(await q.consumeRedemptionBySession({ companyId: B, bookingId: bk, externalId: "cs_iso" })).not.toBe("consumed")
    await q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: "cs_iso" })
    await q.recreditGiftCardsForBooking({ execute: dbExec } as never, B, bk)
    expect(await balance(c.id)).toBe(7000)
    expect((await q.getBookingGiftSummary(B, bk)).cents).toBe(0)
    await q.recordGiftCardIncident({ companyId: A, bookingId: bk, externalId: "cs_iso_inc", kind: "double_payment" })
    expect((await q.listOpenGiftCardIncidents(B)).some((i) => i.bookingId === bk)).toBe(false)
    expect(await q.listHeldRedemptionSessions(B, bk)).toEqual([])
  })
})

describe("L74 — M2 : migration absente", () => {
  it("les chemins de paiement continuent comme sans carte cadeau", async () => {
    const saved = holder.pg
    const bare = new PGlite()
    await bare.exec(`CREATE TABLE companies (id serial PRIMARY KEY, "stripeAccountId" text); CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" int, status text);`)
    holder.pg = bare as never
    try {
      expect(await q.getBookingGiftState(A, 1)).toEqual({ held: false, consumed: false })
      expect(await q.listHeldRedemptionSessions(A, 1)).toEqual([])
      expect(await q.consumeRedemptionBySession({ companyId: A, bookingId: 1, externalId: "cs" })).toBe("none")
      expect((await q.getBookingGiftSummary(A, 1)).cents).toBe(0)
      expect(await q.hasAnyGiftCard(A)).toBe(false)
      expect(await q.applyGiftPurchaseRefund({ connectedAccountId: "acct_1", paymentIntentId: "pi", refundId: "re", amountCents: 100 })).toBe("ignored")
      await q.releaseRedemptionBySession(A, "cs")
      await q.recreditGiftCardsForBooking({ execute: dbExec } as never, A, 1)
      expect(await q.getGiftCardSettings(A)).toMatchObject({ enabled: false })
    } finally {
      holder.pg = saved
      await bare.close()
    }
  })
})

/** Carte achetée en ligne (achat payé), pour les cas de remboursement. */
let onlineSeq = 0
async function onlineCard(companyId = A, cents = 10_000) {
  const session = `cs_online_${++onlineSeq}`
  const pid = (await q.createPendingPurchase({ companyId, amountCents: cents, currency: "EUR", buyerName: "Paul", buyerEmail: "p@x.fr", recipientName: "Léa", recipientEmail: "l@x.fr", message: null }))!
  await q.attachPurchaseSession(companyId, pid, session)
  const r = await processGiftCardCheckoutPaid(
    { id: session, payment_status: "paid", payment_intent: `pi_${session}`, amount_total: cents, currency: "eur", metadata: { kind: "gift_card_purchase", companyId: String(companyId), purchaseId: String(pid) } },
    `acct_${companyId}`,
  )
  expect(r.outcome).toBe("created")
  const c = await one<{ id: number; code: string }>(`SELECT id, code FROM gift_cards WHERE "purchaseId" = $1`, [pid])
  return { id: Number(c.id), code: String(c.code), pid, pi: `pi_${session}` }
}
const cardState = (id: number) =>
  one<{ balanceCents: number; refundDueCents: number; status: string }>(
    `SELECT "balanceCents", "refundDueCents", status FROM gift_cards WHERE id = $1`,
    [id],
  )

describe("L74 — aucune commission sur la vente d'une carte", () => {
  it("achat : application_fee à 0, aucune réservation ni consommation au registre, même avec un taux par défaut", async () => {
    mocks.defaultBps.mockImplementation(async () => 500)
    const createPayment = vi.fn(async () => ({ externalId: "cs_nofee", clientSecret: "sec" }))
    mocks.provider = { createPayment, listSucceededRefunds: mocks.listRefunds }
    await q.saveGiftCardSettings(A, { enabled: true, fixedAmountsCents: [5000], allowCustom: false })
    const buy = await startGiftCardPurchase({ companyId: A, amountCents: 5000, buyerName: "P", buyerEmail: "p@x.fr", recipientName: "L", recipientEmail: "", message: "", returnUrl: "https://x" })
    expect(buy.ok).toBe(true)
    expect(createPayment).toHaveBeenCalledTimes(1)
    const arg = (createPayment.mock.calls[0] as unknown[])[0] as { applicationFeeCents: number; idempotencyKey: string; metadata: Record<string, string> }
    expect(arg.applicationFeeCents).toBe(0)
    expect(arg.idempotencyKey).toBe(`df-gift-purchase-${A}-${arg.metadata.purchaseId}`)
    expect(mocks.reserveFee).not.toHaveBeenCalled()
    // Paiement confirmé : aucune écriture au registre de commission.
    const r = await processGiftCardCheckoutPaid(
      { id: "cs_nofee", payment_status: "paid", payment_intent: "pi_nofee", amount_total: 5000, currency: "eur", metadata: { kind: "gift_card_purchase", companyId: String(A), purchaseId: arg.metadata.purchaseId } },
      "acct_1",
    )
    expect(r.outcome).toBe("created")
    expect(mocks.consumeFee).not.toHaveBeenCalled()
    await q.saveGiftCardSettings(A, { enabled: false, fixedAmountsCents: [5000], allowCustom: false })
  })
})

describe("L74 — D4 : reste de 1 à 49 centimes", () => {
  it("hold : carte déduite, rien en ligne", async () => {
    const c = await card(A, 5000)
    const h = await q.holdGiftCard({ companyId: A, bookingId: await newBooking(), rawCode: c.code, amountDueCents: 5030 })
    expect(h).toMatchObject({ ok: true, coveredCents: 5000, stripeCents: 0, fullyCovered: true })
    expect(await balance(c.id)).toBe(0)
  })
})

describe("L74 — remboursement partiel d'un achat", () => {
  it("solde baissé, cumul jusqu'au total, rejeu et charge.refunded comptés une fois", async () => {
    const c = await onlineCard()
    const ref = (refundId: string, amountCents: number) =>
      q.applyGiftPurchaseRefund({ connectedAccountId: "acct_1", paymentIntentId: c.pi, refundId, amountCents })
    expect(await ref("re_p1", 1000)).toBe("applied")
    expect(await cardState(c.id)).toMatchObject({ balanceCents: 9000, refundDueCents: 0, status: "active" })
    // refund.updated puis charge.refunded du même remboursement : une seule fois.
    expect(await ref("re_p1", 1000)).toBe("already")
    expect(await cardState(c.id)).toMatchObject({ balanceCents: 9000, status: "active" })
    expect((await one<{ status: string }>(`SELECT status FROM gift_card_purchases WHERE id = $1`, [c.pid])).status).toBe("paid")
    expect(await ref("re_p2", 9000)).toBe("applied")
    expect(await cardState(c.id)).toMatchObject({ balanceCents: 0, refundDueCents: 0, status: "disabled" })
    expect((await one<{ status: string }>(`SELECT status FROM gift_card_purchases WHERE id = $1`, [c.pid])).status).toBe("refunded")
  })

  it("montant invalide ou compte d'un autre pro : sans effet", async () => {
    const c = await onlineCard()
    expect(await q.applyGiftPurchaseRefund({ connectedAccountId: "acct_1", paymentIntentId: c.pi, refundId: "re_bad", amountCents: null })).toBe("ignored")
    expect(await q.applyGiftPurchaseRefund({ connectedAccountId: "acct_1", paymentIntentId: c.pi, refundId: "re_neg", amountCents: -5 })).toBe("ignored")
    expect(await q.applyGiftPurchaseRefund({ connectedAccountId: "acct_2", paymentIntentId: c.pi, refundId: "re_b", amountCents: 1000 })).toBe("ignored")
    expect(await cardState(c.id)).toMatchObject({ balanceCents: 10_000, status: "active" })
  })

  it("carte déjà dépensée : solde à 0, manque retenu, alerte, puis déduit d'un recrédit", async () => {
    const c = await onlineCard()
    const bk = await newBooking()
    const h = await q.holdGiftCard({ companyId: A, bookingId: bk, rawCode: c.code, amountDueCents: 6000 })
    if (!h.ok) throw new Error(h.error)
    await q.attachRedemptionSession(A, h.redemptionId, `cs_spent_${c.id}`)
    await q.consumeRedemptionBySession({ companyId: A, bookingId: bk, externalId: `cs_spent_${c.id}` })
    expect(await q.applyGiftPurchaseRefund({ connectedAccountId: "acct_1", paymentIntentId: c.pi, refundId: `re_s_${c.id}`, amountCents: 5000 })).toBe("applied")
    expect(await cardState(c.id)).toMatchObject({ balanceCents: 0, refundDueCents: 1000, status: "active" })
    expect((await q.listGiftCards(A)).find((x) => x.id === c.id)?.refundDueCents).toBe(1000)
    // Annulation de la réservation : 6 000 rendus, dont 1 000 retenus pour le manque.
    await q.recreditGiftCardsForBooking({ execute: dbExec } as never, A, bk)
    expect(await cardState(c.id)).toMatchObject({ balanceCents: 5000, refundDueCents: 0 })
  })

  it("hold en cours puis libéré : le manque est déduit du montant rendu", async () => {
    const c = await onlineCard()
    const bk = await newBooking()
    const h = await q.holdGiftCard({ companyId: A, bookingId: bk, rawCode: c.code, amountDueCents: 6000 })
    if (!h.ok) throw new Error(h.error)
    await q.attachRedemptionSession(A, h.redemptionId, `cs_hold_${c.id}`)
    await q.applyGiftPurchaseRefund({ connectedAccountId: "acct_1", paymentIntentId: c.pi, refundId: `re_h_${c.id}`, amountCents: 5000 })
    expect(await cardState(c.id)).toMatchObject({ balanceCents: 0, refundDueCents: 1000 })
    await q.releaseRedemptionBySession(A, `cs_hold_${c.id}`)
    expect(await cardState(c.id)).toMatchObject({ balanceCents: 5000, refundDueCents: 0 })
  })
})

describe("L74 — renvoi de l'e-mail de carte", () => {
  const t0 = new Date("2026-12-01T10:00:00Z")
  const plus = (min: number) => new Date(t0.getTime() + min * 60_000)

  it("succès, délai de 10 minutes, 6e renvoi refusé", async () => {
    const c = await onlineCard()
    expect((await q.claimGiftCardResend(A, c.id, t0)).ok).toBe(true)
    expect(await q.claimGiftCardResend(A, c.id, plus(5))).toEqual({ ok: false, reason: "too_soon" })
    for (let i = 1; i <= 4; i++) expect((await q.claimGiftCardResend(A, c.id, plus(10 * i))).ok).toBe(true)
    expect(await q.claimGiftCardResend(A, c.id, plus(100))).toEqual({ ok: false, reason: "limit" })
    // plafond renouvelé après 24 h sans renvoi
    expect((await q.claimGiftCardResend(A, c.id, plus(40 + 24 * 60 + 1))).ok).toBe(true)
  })

  it("carte désactivée, expirée ou sans adresse : refusée sans consommer le quota", async () => {
    const dis = await onlineCard()
    await q.disableCard(A, dis.id, "test")
    expect(await q.claimGiftCardResend(A, dis.id, t0)).toEqual({ ok: false, reason: "inactive" })
    const exp = await onlineCard()
    expect(await q.claimGiftCardResend(A, exp.id, new Date("2099-01-01T00:00:00Z"))).toEqual({ ok: false, reason: "inactive" })
    const manual = await card(A)
    expect(await q.claimGiftCardResend(A, manual.id, t0)).toEqual({ ok: false, reason: "no_email" })
    expect(await n(`SELECT "resendCount" AS n FROM gift_cards WHERE id = $1`, [manual.id])).toBe(0)
  })

  it("action admin : envoie, et le tenant B ne renvoie pas la carte du tenant A", async () => {
    const c = await onlineCard()
    holder.tenant = B
    expect((await resendGiftCardEmailAction(c.id)).ok).toBe(false)
    expect(mocks.resendGiftCardEmails).not.toHaveBeenCalled()
    expect(await n(`SELECT "resendCount" AS n FROM gift_cards WHERE id = $1`, [c.id])).toBe(0)
    holder.tenant = A
    expect(await resendGiftCardEmailAction(c.id)).toEqual({ ok: true })
    expect(mocks.resendGiftCardEmails).toHaveBeenCalledTimes(1)
    const again = await resendGiftCardEmailAction(c.id)
    expect(again).toEqual({ ok: false, error: "Veuillez patienter 10 minutes avant un nouvel envoi." })
  })

  it("un état « sending » bloqué sur l'achat n'empêche pas le renvoi", async () => {
    const c = await onlineCard()
    await pg.query(`UPDATE gift_card_purchases SET emails = '{"recipient":"sending","buyer":"sending"}'::jsonb WHERE id = $1`, [c.pid])
    expect(await resendGiftCardEmailAction(c.id)).toEqual({ ok: true })
  })
})

/** Exécute un `sql` Drizzle sur la base courante (transaction simulée de l'appelant). */
async function dbExec(s: SQL) {
  const r = new PgDialect().sqlToQuery(s)
  return holder.pg!.query(r.sql, r.params as unknown[])
}

/* ------------------------------------------------------------------------ */
/*  Revue @6d2ba668 : incident d'achat, montant/devise, remboursement précoce */
/* ------------------------------------------------------------------------ */

let revSeq = 0
async function pendingWithSession(companyId = A, amountCents = 5000) {
  const session = `cs_rev_${++revSeq}`
  const pid = (await q.createPendingPurchase({ companyId, amountCents, currency: "EUR", buyerName: "Paul", buyerEmail: "p@x.fr", recipientName: "Léa", recipientEmail: "l@x.fr", message: null }))!
  await q.attachPurchaseSession(companyId, pid, session)
  return { pid, session, pi: `pi_${session}` }
}
type SessionOver = { amount_total?: number | null; currency?: string | null; payment_status?: string; companyId?: string; purchaseId?: string }
const paidSession = (p: { pid: number; session: string; pi: string }, companyId: number, over: SessionOver = {}) => ({
  id: p.session,
  payment_status: over.payment_status ?? "paid",
  payment_intent: p.pi,
  amount_total: "amount_total" in over ? over.amount_total : 5000,
  currency: "currency" in over ? over.currency : "eur",
  metadata: { kind: "gift_card_purchase", companyId: over.companyId ?? String(companyId), purchaseId: over.purchaseId ?? String(p.pid) },
})
const incidents = (session: string) =>
  pg.query<{ companyId: number; kind: string; bookingId: number | null; amountCents: number | null }>(
    `SELECT "companyId", kind, "bookingId", "amountCents" FROM gift_card_incidents WHERE "externalPaymentId" = $1`,
    [session],
  ).then((r) => r.rows)
const cardsOf = (pid: number) => n(`SELECT count(*)::int AS n FROM gift_cards WHERE "purchaseId" = $1`, [pid])
const releasePending = () => pg.query(`UPDATE gift_card_purchases SET status = 'cancelled' WHERE status = 'pending' AND "externalPaymentId" IS NULL`)

describe("L74 — revue : paiement encaissé sans carte → incident durable", () => {
  beforeEach(async () => {
    await releasePending()
  })

  it("achat déjà annulé (ignored) : un seul incident chez le pro, même rejoué, réponse sans erreur", async () => {
    const p = await pendingWithSession()
    await pg.query(`UPDATE gift_card_purchases SET status = 'cancelled' WHERE id = $1`, [p.pid])
    expect((await processGiftCardCheckoutPaid(paidSession(p, A), "acct_1")).outcome).toBe("ignored")
    expect((await processGiftCardCheckoutPaid(paidSession(p, A), "acct_1")).outcome).toBe("ignored")
    expect(await incidents(p.session)).toEqual([{ companyId: A, kind: "purchase_not_applied", bookingId: null, amountCents: 5000 }])
    expect(await cardsOf(p.pid)).toBe(0)
    const listed = (await q.listOpenGiftCardIncidents(A)).filter((i) => i.kind === "purchase_not_applied")
    expect(listed.length).toBeGreaterThanOrEqual(1)
  })

  it("métadonnées du tenant A, compte Stripe de B : incident chez B, rien chez A", async () => {
    const p = await pendingWithSession(A)
    expect((await processGiftCardCheckoutPaid(paidSession(p, A), "acct_2")).outcome).toBe("account_mismatch")
    expect((await processGiftCardCheckoutPaid(paidSession(p, A), "acct_2")).outcome).toBe("account_mismatch")
    const rows = await incidents(p.session)
    expect(rows).toHaveLength(1)
    expect(rows[0].companyId).toBe(B)
    expect(await cardsOf(p.pid)).toBe(0)
  })

  it("compte inconnu ou absent : aucune ligne d'incident (alerte dans les journaux seulement)", async () => {
    const p = await pendingWithSession(A)
    expect((await processGiftCardCheckoutPaid(paidSession(p, A), "acct_inconnu")).outcome).toBe("account_mismatch")
    expect((await processGiftCardCheckoutPaid(paidSession(p, A), null)).outcome).toBe("account_mismatch")
    expect(await incidents(p.session)).toEqual([])
  })

  it("achat introuvable (unknown) : incident puis erreur (Stripe réessaie)", async () => {
    const p = await pendingWithSession(A)
    await expect(processGiftCardCheckoutPaid(paidSession(p, A, { purchaseId: "999999" }), "acct_1")).rejects.toThrow(/unknown/)
    expect((await incidents(p.session)).map((i) => i.companyId)).toEqual([A])
  })

  it("non payé : aucun incident", async () => {
    const p = await pendingWithSession(A)
    expect((await processGiftCardCheckoutPaid(paidSession(p, A, { payment_status: "unpaid" }), "acct_1")).outcome).toBe("ignored")
    expect(await incidents(p.session)).toEqual([])
  })

  it("carte entièrement remboursée puis webhook rejoué : « already », aucun incident, aucun e-mail", async () => {
    const p = await pendingWithSession(A)
    expect((await processGiftCardCheckoutPaid(paidSession(p, A), "acct_1")).outcome).toBe("created")
    await q.applyGiftPurchaseRefund({ connectedAccountId: "acct_1", paymentIntentId: p.pi, refundId: `re_all_${p.pid}`, amountCents: 5000 })
    expect((await processGiftCardCheckoutPaid(paidSession(p, A), "acct_1")).outcome).toBe("already")
    expect(await incidents(p.session)).toEqual([])
  })
})

describe("L74 — revue : montant et devise exigés", () => {
  beforeEach(async () => {
    await releasePending()
  })

  for (const [label, over] of [
    ["montant absent", { amount_total: null }],
    ["devise absente", { currency: null }],
    ["devise différente", { currency: "usd" }],
    ["montant différent", { amount_total: 4999 }],
  ] as const) {
    it(`${label} : aucune carte, incident, erreur`, async () => {
      const p = await pendingWithSession(A)
      await expect(processGiftCardCheckoutPaid(paidSession(p, A, over), "acct_1")).rejects.toThrow(/amount_mismatch/)
      expect(await cardsOf(p.pid)).toBe(0)
      expect((await incidents(p.session)).map((i) => i.kind)).toEqual(["purchase_not_applied"])
    })
  }

  it("devise en majuscules acceptée", async () => {
    const p = await pendingWithSession(A)
    expect((await processGiftCardCheckoutPaid(paidSession(p, A, { currency: "EUR" }), "acct_1")).outcome).toBe("created")
  })
})

describe("L74 — revue : remboursement reçu avant la création de la carte", () => {
  beforeEach(async () => {
    await releasePending()
  })
  const cardOf = (pid: number) =>
    one<{ id: number; balanceCents: number; status: string }>(`SELECT id, "balanceCents", status FROM gift_cards WHERE "purchaseId" = $1`, [pid])

  it("partiel : solde baissé une seule fois, même si l'événement de remboursement arrive ensuite", async () => {
    const p = await pendingWithSession(A, 5000)
    // refund.created arrivé AVANT checkout.session.completed : rien à appliquer encore.
    expect(await q.applyGiftPurchaseRefund({ connectedAccountId: "acct_1", paymentIntentId: p.pi, refundId: `re_early_${p.pid}`, amountCents: 2000 })).toBe("ignored")
    mocks.listRefunds.mockImplementation(async () => [{ externalRefundId: `re_early_${p.pid}`, amountCents: 2000 }])
    expect((await processGiftCardCheckoutPaid(paidSession(p, A), "acct_1")).outcome).toBe("created")
    expect(mocks.listRefunds).toHaveBeenCalledWith(p.pi, "acct_1")
    expect(await cardOf(p.pid)).toMatchObject({ balanceCents: 3000, status: "active" })
    // Événement rejoué ensuite et webhook d'achat rejoué : aucun second débit.
    expect(await q.applyGiftPurchaseRefund({ connectedAccountId: "acct_1", paymentIntentId: p.pi, refundId: `re_early_${p.pid}`, amountCents: 2000 })).toBe("already")
    expect((await processGiftCardCheckoutPaid(paidSession(p, A), "acct_1")).outcome).toBe("already")
    expect(await cardOf(p.pid)).toMatchObject({ balanceCents: 3000 })
    expect(mocks.sendGiftCardEmails).toHaveBeenCalled()
  })

  it("total : carte désactivée, aucun e-mail, pas d'erreur", async () => {
    const p = await pendingWithSession(A, 5000)
    mocks.listRefunds.mockImplementation(async () => [{ externalRefundId: `re_tot_${p.pid}`, amountCents: 5000 }])
    expect((await processGiftCardCheckoutPaid(paidSession(p, A), "acct_1")).outcome).toBe("created")
    expect(await cardOf(p.pid)).toMatchObject({ balanceCents: 0, status: "disabled" })
    expect(mocks.sendGiftCardEmails).not.toHaveBeenCalled()
  })

  it("lecture des remboursements en échec : erreur (Stripe réessaie), puis rejeu correct", async () => {
    const p = await pendingWithSession(A, 5000)
    mocks.listRefunds.mockImplementationOnce(async () => {
      throw new Error("stripe_down")
    })
    await expect(processGiftCardCheckoutPaid(paidSession(p, A), "acct_1")).rejects.toThrow(/stripe_down/)
    expect(mocks.sendGiftCardEmails).not.toHaveBeenCalled()
    mocks.listRefunds.mockImplementation(async () => [{ externalRefundId: `re_retry_${p.pid}`, amountCents: 1000 }])
    expect((await processGiftCardCheckoutPaid(paidSession(p, A), "acct_1")).outcome).toBe("already")
    expect(await cardOf(p.pid)).toMatchObject({ balanceCents: 4000, status: "active" })
    expect(mocks.sendGiftCardEmails).toHaveBeenCalledTimes(1)
  })

  it("payé sans payment_intent : aucune carte, incident, erreur (Stripe réessaie)", async () => {
    const p = await pendingWithSession(A, 5000)
    const s = { ...paidSession(p, A), payment_intent: null }
    await expect(processGiftCardCheckoutPaid(s, "acct_1")).rejects.toThrow(/payment_intent/)
    // Rejeu Stripe : même erreur, toujours un seul incident.
    await expect(processGiftCardCheckoutPaid(s, "acct_1")).rejects.toThrow(/payment_intent/)
    expect(await cardOf(p.pid)).toBeUndefined()
    expect(await incidents(p.session)).toEqual([expect.objectContaining({ companyId: A, kind: "purchase_not_applied" })])
    expect(mocks.sendGiftCardEmails).not.toHaveBeenCalled()
  })

  it("payment_intent développé en objet : identifiant lu, remboursements rapprochés", async () => {
    const p = await pendingWithSession(A, 5000)
    mocks.listRefunds.mockImplementation(async () => [{ externalRefundId: `re_obj_${p.pid}`, amountCents: 1500 }])
    const s = { ...paidSession(p, A), payment_intent: { id: p.pi } as unknown as string }
    expect((await processGiftCardCheckoutPaid(s, "acct_1")).outcome).toBe("created")
    expect(mocks.listRefunds).toHaveBeenCalledWith(p.pi, "acct_1")
    expect(await cardOf(p.pid)).toMatchObject({ balanceCents: 3500 })
  })

  it("fournisseur sans lecture des remboursements : erreur, jamais d'e-mail", async () => {
    const p = await pendingWithSession(A, 5000)
    mocks.provider = { createPayment: vi.fn() }
    await expect(processGiftCardCheckoutPaid(paidSession(p, A), "acct_1")).rejects.toThrow(/refund_check/)
    expect(mocks.sendGiftCardEmails).not.toHaveBeenCalled()
  })
})
