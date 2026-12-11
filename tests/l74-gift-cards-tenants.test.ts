/**
 * L74 — isolation réelle tenant A / tenant B (base de dev uniquement).
 * Ignoré sans base (comme les autres tests BDD) ; lancé par `dfguard.mjs check L74`.
 * Les lignes créées sont supprimées en fin de test (slugs uniques par exécution).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest"

const hasDb = Boolean(process.env.NEON_DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? process.env.NEON_DATABASE_URL)

describe.skipIf(!hasDb)("L74 — tenant B ne voit/modifie pas les cartes du tenant A (BDD)", () => {
  let q: typeof import("@/lib/gift-cards/queries")
  let sqlTag: typeof import("drizzle-orm").sql
  let db: typeof import("@/lib/db").db
  let idA = 0
  let idB = 0
  let code = ""
  let cardId = 0
  const suffix = Date.now().toString(36)

  beforeAll(async () => {
    q = await import("@/lib/gift-cards/queries")
    sqlTag = (await import("drizzle-orm")).sql
    db = (await import("@/lib/db")).db
    const mk = async (slug: string) => {
      const r = await db.execute(
        sqlTag`INSERT INTO companies (name, slug) VALUES (${"L74 " + slug}, ${slug}) RETURNING id`,
      )
      return Number((r.rows[0] as { id: number }).id)
    }
    idA = await mk(`l74-a-${suffix}`)
    idB = await mk(`l74-b-${suffix}`)
    const card = await q.createManualCard({
      companyId: idA,
      amountCents: 5000,
      currency: "EUR",
      buyerName: null,
      recipientName: null,
      recipientEmail: null,
      message: null,
    })
    code = card.code
    cardId = card.id
  })

  afterAll(async () => {
    if (!idA) return
    await db.execute(sqlTag`DELETE FROM gift_card_redemptions WHERE "companyId" IN (${idA}, ${idB})`)
    await db.execute(sqlTag`DELETE FROM gift_card_incidents WHERE "companyId" IN (${idA}, ${idB})`)
    await db.execute(sqlTag`DELETE FROM gift_cards WHERE "companyId" IN (${idA}, ${idB})`)
    await db.execute(sqlTag`DELETE FROM gift_card_purchases WHERE "companyId" IN (${idA}, ${idB})`)
    await db.execute(sqlTag`DELETE FROM bookings WHERE "companyId" IN (${idA}, ${idB})`)
    await db.execute(sqlTag`DELETE FROM companies WHERE id IN (${idA}, ${idB})`)
  })

  let bookingSeq = 0
  const newBooking = async () => {
    const r = await db.execute(sqlTag`
      INSERT INTO bookings ("companyId", reference, "customerName", "customerEmail", "customerPhone", address,
        date, "startTime", "endTime", "totalCents", status)
      VALUES (${idA}, ${`L74-${suffix}-${++bookingSeq}`}, 'Test', 'test@example.com', '0600000000', 'Adresse test',
        '2030-01-01', '10:00', '11:00', 10000, 'pending_deposit')
      RETURNING id`)
    return Number((r.rows[0] as { id: number }).id)
  }
  const freshCard = (amountCents = 5000, recipientEmail: string | null = null) =>
    q.createManualCard({ companyId: idA, amountCents, currency: "EUR", buyerName: null, recipientName: null, recipientEmail, message: null })
  const balanceOf = async (id: number) => (await q.getCardById(idA, id))!.balanceCents

  it("concurrence : deux holds simultanés sur la même réservation = un seul débit", async () => {
    const c = await freshCard()
    const bk = await newBooking()
    const res = await Promise.all([
      q.holdGiftCard({ companyId: idA, bookingId: bk, rawCode: c.code, amountDueCents: 3000 }),
      q.holdGiftCard({ companyId: idA, bookingId: bk, rawCode: c.code, amountDueCents: 3000 }),
    ])
    expect(res.filter((r) => r.ok)).toHaveLength(1)
    expect(await balanceOf(c.id)).toBe(2000)
  })

  it("concurrence : double recrédit simultané = un seul retour sur la carte", async () => {
    const c = await freshCard()
    const bk = await newBooking()
    const h = await q.holdGiftCard({ companyId: idA, bookingId: bk, rawCode: c.code, amountDueCents: 4000 })
    if (!h.ok) throw new Error(h.error)
    expect(await q.confirmBookingWithGiftCard({ companyId: idA, bookingId: bk, redemptionId: h.redemptionId })).toBe(true)
    expect(await balanceOf(c.id)).toBe(1000)
    await Promise.all([
      db.transaction((tx) => q.recreditGiftCardsForBooking(tx, idA, bk)),
      db.transaction((tx) => q.recreditGiftCardsForBooking(tx, idA, bk)),
    ])
    expect(await balanceOf(c.id)).toBe(5000)
  })

  it("concurrence : le même remboursement reçu deux fois en même temps n'est compté qu'une fois", async () => {
    const acct = `acct_l74_${suffix}`
    await db.execute(sqlTag`UPDATE companies SET "stripeAccountId" = ${acct} WHERE id = ${idA}`)
    const pid = await q.createPendingPurchase({
      companyId: idA, amountCents: 10_000, currency: "EUR", buyerName: "Paul", buyerEmail: "p@example.com",
      recipientName: "Léa", recipientEmail: null, message: null,
    })
    expect(pid).not.toBeNull()
    await q.attachPurchaseSession(idA, pid!, `cs_l74_${suffix}`)
    const f = await q.fulfillGiftCardPurchase({
      companyId: idA, purchaseId: pid!, externalId: `cs_l74_${suffix}`, paymentIntentId: `pi_l74_${suffix}`, amountTotalCents: 10_000,
      currency: "eur",
    })
    if (f.outcome !== "created") throw new Error(f.outcome)
    const refund = (refundId: string, amountCents: number) =>
      q.applyGiftPurchaseRefund({ connectedAccountId: acct, paymentIntentId: `pi_l74_${suffix}`, refundId, amountCents })
    const same = await Promise.all([refund("re_same", 1000), refund("re_same", 1000)])
    expect(same.sort()).toEqual(["already", "applied"])
    await Promise.all([refund("re_x", 2000), refund("re_y", 3000)])
    expect(await balanceOf(f.cardId)).toBe(4000)
    expect((await q.getCardById(idA, f.cardId))?.status).toBe("active")
  })

  it("concurrence : deux renvois d'e-mail simultanés = un seul autorisé", async () => {
    const c = await freshCard(5000, "lea@example.com")
    const res = await Promise.all([q.claimGiftCardResend(idA, c.id), q.claimGiftCardResend(idA, c.id)])
    expect(res.filter((r) => r.ok)).toHaveLength(1)
  })

  it("recherche par code : le tenant B ne trouve pas la carte du tenant A", async () => {
    expect(await q.getCardByCode(idB, code)).toBeNull()
    expect((await q.getCardByCode(idA, code))?.id).toBe(cardId)
  })

  it("lecture par id et liste admin bornées au tenant", async () => {
    expect(await q.getCardById(idB, cardId)).toBeNull()
    expect((await q.listGiftCards(idB)).some((c) => c.id === cardId)).toBe(false)
    expect((await q.listGiftCards(idA)).some((c) => c.id === cardId)).toBe(true)
  })

  it("le tenant B ne peut pas utiliser la carte (message identique à un code inconnu)", async () => {
    const other = await q.holdGiftCard({ companyId: idB, bookingId: 1, rawCode: code, amountDueCents: 3000 })
    const unknown = await q.holdGiftCard({ companyId: idB, bookingId: 1, rawCode: "CADEAU-ZZZZ-ZZZZ", amountDueCents: 3000 })
    expect(other.ok).toBe(false)
    expect(unknown).toEqual(other)
  })

  it("le tenant B ne peut pas désactiver la carte du tenant A", async () => {
    expect(await q.disableCard(idB, cardId, "test")).toBe(false)
    expect((await q.getCardById(idA, cardId))?.status).toBe("active")
    expect(await q.disableCard(idA, cardId, "test")).toBe(true)
  })
})
