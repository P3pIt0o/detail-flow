import { describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"

vi.mock("@/lib/db", () => ({ db: {} }))

import {
  GENESIS_HASH,
  buildJournalCsv,
  chainEntry,
  closuresToCreate,
  periodKeys,
  verifyJournal,
  type JournalEntry,
} from "@/lib/invoice/payment-journal"

const payment = (over: Partial<Parameters<typeof chainEntry>[1]> = {}) => ({
  companyId: 1,
  paymentId: 10,
  invoiceId: 5,
  invoiceNumber: "FAC-2026-0001",
  amountCents: 12000,
  currencyCode: "EUR",
  method: "cash",
  paidAt: "2026-12-07",
  recordedAt: "2026-12-07T10:00:00.000Z",
  ...over,
})

function chain(dates: string[]): JournalEntry[] {
  const out: JournalEntry[] = []
  dates.forEach((recordedAt, i) => out.push(chainEntry(out.at(-1) ?? null, payment({ paymentId: i + 1, recordedAt }))))
  return out
}

const THREE = ["2026-11-30T10:00:00.000Z", "2026-12-07T10:00:00.000Z", "2026-12-07T11:00:00.000Z"]

describe("L107 — journal des encaissements", () => {
  it("numéros consécutifs, empreintes chaînées", () => {
    const [a, b, c] = chain(THREE)
    expect([a.seq, b.seq, c.seq]).toEqual([1, 2, 3])
    expect(a.prevHash).toBe(GENESIS_HASH)
    expect(b.prevHash).toBe(a.hash)
    expect(c.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(verifyJournal([a, b, c], [])).toEqual({ ok: true })
  })

  it("montant altéré, écriture retirée ou réordonnée : détecté", () => {
    const [a, b, c] = chain(THREE)
    expect(verifyJournal([a, { ...b, amountCents: 1 }, c], []).ok).toBe(false)
    expect(verifyJournal([a, c], []).ok).toBe(false)
    expect(verifyJournal([b, a, c], []).ok).toBe(false)
  })

  it("jour, mois et année de Paris", () => {
    expect(periodKeys("2026-12-31T23:30:00.000Z")).toEqual({ day: "2027-01-01", month: "2027-01", year: "2027" })
  })

  it("clôtures : seulement les périodes terminées, une seule fois", () => {
    const entries = chain(THREE)
    const created = closuresToCreate(entries, [], "2026-12-08T09:00:00.000Z")
    expect(created.map((c) => `${c.periodType}:${c.period}`)).toEqual(["day:2026-11-30", "day:2026-12-07", "month:2026-11"])
    expect(created[1]).toMatchObject({ entryCount: 2, totalCents: 24000, lastSeq: 3, lastHash: entries[2].hash })
    expect(closuresToCreate(entries, created, "2026-12-08T09:00:00.000Z")).toEqual([])
  })

  it("dernière écriture supprimée après clôture : détecté", () => {
    const entries = chain(THREE)
    const closures = closuresToCreate(entries, [], "2027-01-02T09:00:00.000Z")
    expect(verifyJournal(entries, closures)).toEqual({ ok: true })
    expect(verifyJournal(entries.slice(0, 2), closures).ok).toBe(false)
  })

  it("archive CSV : empreinte finale, résultat du contrôle, formules neutralisées", () => {
    const entries = [chainEntry(null, payment({ method: "=HYPERLINK(1)" }))]
    const csv = buildJournalCsv(entries, [])
    expect(csv).toContain(`Empreinte finale,${entries[0].hash}`)
    expect(csv).toContain("Contrôle de la chaîne,OK")
    expect(csv).toContain("'=HYPERLINK(1)")
    expect(buildJournalCsv([{ ...entries[0], amountCents: 1 }], [])).toContain("Contrôle de la chaîne,ALTÉRÉ")
  })

  it("route d'export réservée au propriétaire et aux administrateurs, tenant issu du serveur", () => {
    const route = readFileSync("app/api/factures/journal/route.ts", "utf8")
    expect(route).toMatch(/requireCompanyMember\(\["OWNER", "ADMIN"\]\)/)
    expect(route).toMatch(/exportPaymentJournal\(tenant\.id\)/)
    expect(route).not.toMatch(/searchParams/)
  })

  it("le lien de téléchargement garde l'entreprise courante", () => {
    const ecran = readFileSync("components/admin/settings/invoicing-settings.tsx", "utf8")
    expect(ecran).toContain('href={withTenant("/api/factures/journal", props.tenantParam ?? null)}')
    const page = readFileSync("app/admin/(dashboard)/parametres/page.tsx", "utf8")
    expect(page).toContain("tenantParam={tenantParam ?? null}")
  })

  it("le paiement et son écriture sont dans la même transaction", () => {
    const actions = readFileSync("lib/invoice/actions.ts", "utf8")
    const body = actions.slice(actions.indexOf("export async function addInvoicePayment"), actions.indexOf("export async function cancelInvoice"))
    expect(body).toMatch(/db\.transaction[\s\S]*tx\s*\.insert\(invoicePayments\)[\s\S]*appendPaymentToJournal\(tx,/)
    expect(body).not.toMatch(/db\.insert\(invoicePayments\)/)
  })

  it("migration additive des deux tables, sans suppression en cascade", () => {
    const sql = readFileSync("scripts/l107-factures-conformes-migration.sql", "utf8")
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS payment_journal\b/)
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS payment_journal_closures\b/)
    expect(sql).not.toMatch(/ON DELETE CASCADE|\bDROP\b\s+(TABLE|COLUMN)/i)
  })
})
