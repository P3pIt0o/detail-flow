import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L107 — tenant A/B sur les lectures ajoutées (adresse de la fiche client, base de
 * remise d'un avoir). La fausse base APPLIQUE les filtres : retirer un `companyId`
 * fait échouer ces tests.
 */
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

type Row = Record<string, unknown>
type Joined = Record<string, Row>
type Column = { __t: string; __c: string }
type Predicate = (row: Joined) => boolean

const { data, written } = vi.hoisted(() => ({
  data: {} as Record<string, Record<string, unknown>[]>,
  written: { invoice: null as null | Record<string, unknown> },
}))

vi.mock("drizzle-orm", () => {
  const isColumn = (v: unknown): v is Column => typeof v === "object" && v !== null && "__c" in v
  const read = (row: Joined, c: Column) => row[c.__t]?.[c.__c]
  return {
    eq: (col: Column, value: unknown): Predicate => (row) => read(row, col) === (isColumn(value) ? read(row, value) : value),
    and:
      (...predicates: Predicate[]): Predicate =>
      (row) =>
        predicates.every((p) => p(row)),
    gte: (): Predicate => () => true,
    inArray: (): Predicate => () => true,
    // Seul `lower(colonne) = valeur` filtre ; les autres `sql` (count) sont ignorés.
    sql: (_: unknown, col?: Column, value?: unknown): Predicate | object =>
      isColumn(col) ? (row: Joined) => String(read(row, col)).toLowerCase() === value : {},
  }
})
vi.mock("@/lib/db/schema", () => {
  const t = (name: string) =>
    new Proxy({}, { get: (_, prop) => (prop === "__t" ? name : { __t: name, __c: String(prop) }) })
  return {
    invoices: t("invoices"), invoiceItems: t("invoice_items"), invoicePayments: t("invoice_payments"), invoiceEvents: t("invoice_events"),
    bookings: t("bookings"), bookingItems: t("booking_items"), bookingItemOptions: t("booking_item_options"), companies: t("companies"),
    settings: t("settings"), clients: t("clients"),
  }
})
vi.mock("@/lib/db", () => {
  const select = (fields?: Record<string, Column | unknown>) => ({
    from: (table: { __t: string }) => {
      let rows: Joined[] = (data[table.__t] ?? []).map((r) => ({ [table.__t]: r }))
      const project = (row: Joined) => {
        if (!fields) return row[table.__t]
        return Object.fromEntries(
          Object.entries(fields).map(([key, c]) => [key, row[(c as Column).__t]?.[(c as Column).__c]]),
        )
      }
      const result = (matching: Joined[]) => {
        const out = fields && "count" in fields ? [{ count: matching.length }] : matching.map(project)
        return Object.assign(Promise.resolve(out), { limit: async () => out, orderBy: async () => out })
      }
      const query = {
        innerJoin: (other: { __t: string }, on: Predicate) => {
          rows = rows.flatMap((row) =>
            (data[other.__t] ?? []).map((r) => ({ ...row, [other.__t]: r })).filter(on),
          )
          return query
        },
        where: (predicate: Predicate) => result(rows.filter(predicate)),
      }
      return query
    },
  })
  const insert = (table: { __t: string }) => ({
    values: (v: unknown) => {
      if (table.__t === "invoices") written.invoice = v as Row
      return Object.assign(Promise.resolve(), { returning: async () => [{ id: 1 }] })
    },
  })
  return { db: { select, insert, transaction: async (cb: (tx: unknown) => unknown) => cb({ insert }) } }
})
vi.mock("@/lib/booking/location", () => ({
  getBookingLocationType: async () => "workshop",
  getLocationConfig: async () => ({ workshopAddress: "", workshopPostalCode: "", workshopCity: "" }),
}))
vi.mock("@/lib/admin", () => ({ ALL_ROLES: ["OWNER", "ADMIN", "EMPLOYEE"], requireCompanyMember:async () => ({ tenant: { id: 104 } }) }))
vi.mock("@/lib/licensing/enforce", () => ({ canCreateWithinLimit: async () => true, LIMIT_REACHED_MESSAGE: "" }))

import { createInvoiceFromBooking, getInvoiceIssueReadiness } from "@/lib/invoice/actions"
import { CREDIT_NOTE_DOCUMENT_TYPE } from "@/lib/invoice/credit"

const A = 104
const B = 999
const line = (invoiceId: number, unitPriceCents: number) => ({ invoiceId, kind: "service", quantity: 1, unitPriceCents })
const creditNote = (id: number, companyId: number, status: string, originalInvoiceId: number, discountCents = 0) => ({
  id, companyId, status, originalInvoiceId, discountCents, documentType: CREDIT_NOTE_DOCUMENT_TYPE,
})

beforeEach(() => {
  written.invoice = null
  for (const key of Object.keys(data)) delete data[key]
  Object.assign(data, {
    bookings: [
      { id: 7, companyId: A, status: "completed", customerName: "C", customerEmail: "c@x.fr", address: "Atelier", travelFeeCents: 0, discountCents: 0, depositCents: 0 },
    ],
    clients: [{ companyId: B, email: "c@x.fr", address: "8 rue de B, 75000 Paris" }],
    invoices: [
      { id: 10, companyId: A, status: "issued", discountCents: 3000, documentType: "invoice" },
      { id: 20, companyId: B, status: "issued", discountCents: 9000, documentType: "invoice" },
      creditNote(11, A, "issued", 10, 1000),
      creditNote(12, B, "issued", 10, 5000),
      creditNote(13, A, "draft", 10),
      creditNote(21, B, "draft", 20),
      creditNote(14, A, "draft", 20),
    ],
    invoice_items: [line(10, 30000), line(11, 10000), line(12, 20000), line(20, 90000)],
  })
})

describe("L107 — adresse de la fiche client : tenant A/B", () => {
  it("le même e-mail chez B ne donne jamais son adresse à une facture de A", async () => {
    await createInvoiceFromBooking(7)
    expect(written.invoice).not.toBeNull()
    expect(written.invoice?.customerAddress).toBeNull()
  })
  it("la fiche de A est la seule reprise", async () => {
    data.clients.push({ companyId: A, email: "c@x.fr", address: "4 avenue Foch, 69006 Lyon" })
    await createInvoiceFromBooking(7)
    expect(written.invoice?.customerAddress).toBe("4 avenue Foch, 69006 Lyon")
  })
})

describe("L107 — e-mail de la fiche client", () => {
  it("la casse de l'e-mail n'empêche pas de retrouver la fiche", async () => {
    data.clients.push({ companyId: A, email: "C@X.fr", address: "4 avenue Foch, 69006 Lyon" })
    await createInvoiceFromBooking(7)
    expect(written.invoice?.customerAddress).toBe("4 avenue Foch, 69006 Lyon")
  })
})

describe("L107 — base de remise d'un avoir : tenant A/B", () => {
  it("un avoir de B n'entre jamais dans la base de A", async () => {
    const { creditBasis } = await getInvoiceIssueReadiness(13)
    expect(creditBasis?.originalDiscountCents).toBe(3000)
    expect(creditBasis?.issuedDiscountCents).toBe(1000)
    expect(creditBasis?.issuedLines).toEqual([{ kind: "service", quantity: 1, unitPriceCents: 10000 }])
  })
  it("A ne lit pas un brouillon d'avoir de B", async () => {
    expect((await getInvoiceIssueReadiness(21)).creditBasis).toBeUndefined()
  })
  it("A ne lit pas une facture d'origine de B", async () => {
    expect((await getInvoiceIssueReadiness(14)).creditBasis).toBeUndefined()
  })
})
