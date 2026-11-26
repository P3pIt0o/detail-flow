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
    await db.execute(sqlTag`DELETE FROM gift_cards WHERE "companyId" IN (${idA}, ${idB})`)
    await db.execute(sqlTag`DELETE FROM companies WHERE id IN (${idA}, ${idB})`)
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
