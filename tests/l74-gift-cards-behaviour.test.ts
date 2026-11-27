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
    consumeFee: vi.fn(async () => {}),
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
vi.mock("@/lib/payments/providers", () => ({ getPaymentProvider: () => null }))
vi.mock("@/lib/payments/config", () => ({ getDefaultPlatformFeeBps: async () => 0 }))
vi.mock("@/lib/payments/platform-fee-ledger", () => ({
  attachExternalPaymentId: async () => {},
  consumePlatformFeeReservation: mocks.consumeFee,
  releasePlatformFeeReservation: async () => {},
  reservePlatformFee: async () => ({ reservationId: 1, feeCents: 0, created: true }),
}))
vi.mock("@/lib/gift-cards/email", () => ({ sendGiftCardEmails: mocks.sendGiftCardEmails }))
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
import { createManualGiftCardAction, disableGiftCardAction } from "@/app/admin/(dashboard)/cartes-cadeaux/actions"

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
    CREATE TABLE companies (id serial PRIMARY KEY, name text, "stripeAccountId" text);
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
      { id: session, payment_status: "paid", payment_intent: `pi_${session}`, amount_total: amount, metadata: { kind: "gift_card_purchase", companyId: String(companyId), purchaseId: String(purchaseId) } },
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

  it("remboursement d'achat : carte désactivée une fois, rejeu sans effet ; autre compte sans effet", async () => {
    const pid = await pending()
    await q.attachPurchaseSession(A, pid, "cs_refund")
    const r = await paid(A, pid, "cs_refund", "acct_1")
    expect(r.outcome).toBe("created")
    expect(await q.disableCardForRefundedPayment({ connectedAccountId: "acct_2", paymentIntentId: "pi_cs_refund" })).toBe(false)
    expect((await one<{ status: string }>(`SELECT status FROM gift_cards WHERE "purchaseId" = $1`, [pid])).status).toBe("active")
    expect(await q.disableCardForRefundedPayment({ connectedAccountId: "acct_1", paymentIntentId: "pi_cs_refund" })).toBe(true)
    const first = await one<{ status: string; disabledAt: Date }>(`SELECT status, "disabledAt" FROM gift_cards WHERE "purchaseId" = $1`, [pid])
    expect(first.status).toBe("disabled")
    await q.disableCardForRefundedPayment({ connectedAccountId: "acct_1", paymentIntentId: "pi_cs_refund" })
    const again = await one<{ disabledAt: Date }>(`SELECT "disabledAt" FROM gift_cards WHERE "purchaseId" = $1`, [pid])
    expect(new Date(again.disabledAt).getTime()).toBe(new Date(first.disabledAt).getTime())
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
    await bare.exec(`CREATE TABLE companies (id serial PRIMARY KEY, "stripeAccountId" text); CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" int);`)
    holder.pg = bare as never
    try {
      expect(await q.getBookingGiftState(A, 1)).toEqual({ held: false, consumed: false })
      expect(await q.listHeldRedemptionSessions(A, 1)).toEqual([])
      expect(await q.consumeRedemptionBySession({ companyId: A, bookingId: 1, externalId: "cs" })).toBe("none")
      expect((await q.getBookingGiftSummary(A, 1)).cents).toBe(0)
      expect(await q.hasAnyGiftCard(A)).toBe(false)
      expect(await q.disableCardForRefundedPayment({ connectedAccountId: "acct_1", paymentIntentId: "pi" })).toBe(false)
      await q.releaseRedemptionBySession(A, "cs")
      await q.recreditGiftCardsForBooking({ execute: dbExec } as never, A, 1)
      expect(await q.getGiftCardSettings(A)).toMatchObject({ enabled: false })
    } finally {
      holder.pg = saved
      await bare.close()
    }
  })
})

/** Exécute un `sql` Drizzle sur la base courante (transaction simulée de l'appelant). */
async function dbExec(s: SQL) {
  const r = new PgDialect().sqlToQuery(s)
  return holder.pg!.query(r.sql, r.params as unknown[])
}
