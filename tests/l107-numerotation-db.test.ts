import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { eq, inArray } from "drizzle-orm"
import { db, pool } from "@/lib/db"
import { companies, invoiceEvents, invoiceItems, invoices, settings as settingsTable } from "@/lib/db/schema"

/**
 * L107 — BDD RÉELLE (ignoré sans DATABASE_URL ; lancé par le développeur via
 * `node .claude/hooks/dfguard.mjs test-db tests/l107-numerotation-db.test.ts`).
 * Numérotation sans trou ni doublon sous émissions simultanées, facture émise
 * figée, avoir lié, isolation entre entreprises. Nécessite la migration
 * `scripts/l107-factures-conformes-migration.sql`.
 */

let currentTenant = 0
vi.mock("@/lib/admin", () => ({ requireCompanyMember: async () => ({ tenant: { id: currentTenant } }) }))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

let A: typeof import("@/lib/invoice/actions")
let Q: typeof import("@/lib/invoice/queries")

const RUN = Boolean(process.env.DATABASE_URL)
const d = RUN ? describe : describe.skip
const RUN_ID = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`
const ctx = { aId: 0, bId: 0, drafts: [] as number[] }
const YEAR = new Date().getFullYear()

async function makeCompany(slug: string) {
  const [c] = await db.insert(companies).values({ name: slug, slug, status: "ACTIVE", country: "FR" }).returning({ id: companies.id })
  await db.insert(settingsTable).values({
    companyId: c.id,
    businessName: `Detailing ${slug}`,
    billingProfileConfirmedAt: new Date(),
    legalForm: "Micro-entreprise",
    legalRegistrationNumber: "12345678900012",
    vatStatus: "exempt",
    vatEnabled: false,
    vatExemptNote: "TVA non applicable, art. 293 B du CGI",
    defaultCurrency: "EUR",
    invoiceCompanyAddress: "12 rue des Lilas, 44000 Nantes",
    invoicePrefix: "FAC",
  })
  return c.id
}

beforeAll(async () => {
  A = await import("@/lib/invoice/actions")
  Q = await import("@/lib/invoice/queries")
  if (!RUN) return
  await pool.query("DELETE FROM companies WHERE slug LIKE 'test-l107-%'")
  ctx.aId = await makeCompany(`test-l107-a-${RUN_ID}`)
  ctx.bId = await makeCompany(`test-l107-b-${RUN_ID}`)
  for (let i = 0; i < 10; i++) {
    const [inv] = await db
      .insert(invoices)
      .values({
        companyId: ctx.aId,
        status: "draft",
        customerName: `Client ${i}`,
        customerAddress: "4 avenue Foch, 69006 Lyon",
        serviceDate: `${YEAR}-01-15`,
        currencyCode: "EUR",
        // Totaux cohérents avec la ligne (1 × 50 €, sans TVA) : l'émission ne les recalcule pas.
        itemsTotalCents: 5000,
        netCents: 5000,
        totalCents: 5000,
        balanceCents: 5000,
      })
      .returning({ id: invoices.id })
    await db.insert(invoiceItems).values({ invoiceId: inv.id, label: "Detailing", unitPriceCents: 5000 })
    ctx.drafts.push(inv.id)
  }
})

afterAll(async () => {
  if (!RUN) return
  if (ctx.drafts.length) {
    const all = await db.select({ id: invoices.id }).from(invoices).where(inArray(invoices.companyId, [ctx.aId, ctx.bId]))
    const ids = all.map((r) => r.id)
    if (ids.length) {
      await db.delete(invoiceItems).where(inArray(invoiceItems.invoiceId, ids))
      await db.delete(invoiceEvents).where(inArray(invoiceEvents.invoiceId, ids))
    }
  }
  await pool.query(`DELETE FROM payment_journal_closures WHERE "companyId" = ANY($1)`, [[ctx.aId, ctx.bId]])
  await pool.query(`DELETE FROM payment_journal WHERE "companyId" = ANY($1)`, [[ctx.aId, ctx.bId]])
  await pool.query("DELETE FROM companies WHERE slug LIKE 'test-l107-%'")
  await pool.end()
})

d("L107 — numérotation et immutabilité (BDD réelle)", () => {
  it("10 émissions simultanées → 0001 à 0010, sans trou ni doublon", async () => {
    currentTenant = ctx.aId
    const results = await Promise.all(ctx.drafts.map((id) => A.issueInvoice(id)))
    expect(results.every((r) => r.ok)).toBe(true)
    const rows = await db.select({ number: invoices.number, legal: invoices.issuerLegalForm }).from(invoices).where(inArray(invoices.id, ctx.drafts))
    const numbers = rows.map((r) => r.number).sort()
    expect(numbers).toEqual(Array.from({ length: 10 }, (_, i) => `FAC-${YEAR}-${String(i + 1).padStart(4, "0")}`))
    expect(rows.every((r) => r.legal === "Entrepreneur individuel (EI)")).toBe(true)
  })

  it("facture émise : ni modifiable, ni supprimable, ni ré-émise", async () => {
    currentTenant = ctx.aId
    const id = ctx.drafts[0]
    const save = await A.saveInvoiceDraft({ invoiceId: id } as Parameters<typeof A.saveInvoiceDraft>[0])
    expect(save).toEqual({ ok: false, error: "Seul un brouillon peut être modifié." })
    expect(await A.deleteDraftInvoice(id)).toEqual({ ok: false, error: "Seul un brouillon peut être supprimé." })
    expect(await A.issueInvoice(id)).toEqual({ ok: false, error: "Cette facture est déjà émise." })
  })

  it("avoir lié à la facture d'origine", async () => {
    currentTenant = ctx.aId
    const res = await A.createCreditNote(ctx.drafts[1], "full", "Erreur de prestation")
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const [cn] = await db.select().from(invoices).where(eq(invoices.id, res.data!.invoiceId))
    expect(cn.originalInvoiceId).toBe(ctx.drafts[1])
    expect(cn.documentType).toBe("credit_note")
    expect(cn.issuerLegalForm).toBe("Entrepreneur individuel (EI)")
  })

  it("facture émise à 0 € : l'avoir reste refusé", async () => {
    currentTenant = ctx.aId
    const [inv] = await db
      .insert(invoices)
      .values({ companyId: ctx.aId, status: "draft", customerName: "Client zéro", customerAddress: "4 avenue Foch, 69006 Lyon", serviceDate: `${YEAR}-01-15`, currencyCode: "EUR" })
      .returning({ id: invoices.id })
    await db.insert(invoiceItems).values({ invoiceId: inv.id, label: "Geste commercial", unitPriceCents: 0 })
    expect((await A.issueInvoice(inv.id)).ok).toBe(true)
    expect(await A.createCreditNote(inv.id, "full", "Erreur de prestation")).toEqual({
      ok: false,
      error: "Cette facture est déjà intégralement créditée.",
    })
  })

  it("5 paiements simultanés → journal 1 à 5 chaîné ; tenant B ne paie ni n'exporte rien chez A", async () => {
    currentTenant = ctx.aId
    const pay = (invoiceId: number) =>
      A.addInvoicePayment({ invoiceId, amountCents: 1000, method: "cash", paidAt: `${YEAR}-01-16` })
    const results = await Promise.all(ctx.drafts.slice(2, 7).map(pay))
    expect(results.every((r) => r.ok)).toBe(true)
    const journal = await import("@/lib/invoice/payment-journal")
    const csv = await journal.exportPaymentJournal(ctx.aId)
    expect(csv).toContain("Contrôle de la chaîne,OK")
    expect(csv.split("\r\n").slice(1, 6).map((l) => l.split(",")[0])).toEqual(["1", "2", "3", "4", "5"])

    currentTenant = ctx.bId
    expect(await pay(ctx.drafts[2])).toEqual({ ok: false, error: "Facture introuvable." })
    expect(await journal.exportPaymentJournal(ctx.bId)).not.toContain(`FAC-${YEAR}`)
  })

  it("tenant B : ne voit ni n'émet ni ne supprime la facture du tenant A", async () => {
    currentTenant = ctx.bId
    const [draft] = await db
      .insert(invoices)
      .values({ companyId: ctx.aId, status: "draft", customerName: "Client A", currencyCode: "EUR" })
      .returning({ id: invoices.id })
    expect(await A.issueInvoice(draft.id)).toEqual({ ok: false, error: "Facture introuvable." })
    expect(await A.deleteDraftInvoice(draft.id)).toEqual({ ok: false, error: "Facture introuvable." })
    expect(await Q.getInvoiceDetail(ctx.drafts[0], ctx.bId)).toBeNull()
    const [still] = await db.select({ status: invoices.status }).from(invoices).where(eq(invoices.id, draft.id))
    expect(still.status).toBe("draft")
  })
})
