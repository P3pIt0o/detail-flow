import { beforeEach, describe, expect, it, vi } from "vitest"

/** L107 — rendez-vous à l'atelier : l'adresse de l'atelier n'est jamais imprimée comme adresse du client. */
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

const ATELIER = "5 rue de l'Atelier, 69000 Lyon"
const { st, written } = vi.hoisted(() => ({
  st: { address: "", lieu: null as string | null, fiches: [] as { address: string | null }[] },
  written: { invoice: null as null | Record<string, unknown> },
}))

vi.mock("@/lib/booking/location", () => ({
  getBookingLocationType: async () => st.lieu,
  getLocationConfig: async () => ({
    mobileEnabled: true,
    workshopEnabled: true,
    workshopAddress: "5 rue de l'Atelier",
    workshopPostalCode: "69000",
    workshopCity: "Lyon",
  }),
}))
vi.mock("drizzle-orm", () => ({ and: () => ({}), eq: () => ({}), gte: () => ({}), inArray: () => ({}), sql: () => ({}) }))
vi.mock("@/lib/db/schema", () => {
  const t = (n: string) => ({ __t: n })
  return {
    invoices: t("invoices"), invoiceItems: t("invoice_items"), invoicePayments: t("invoice_payments"), invoiceEvents: t("invoice_events"),
    bookings: t("bookings"), bookingItems: t("booking_items"), bookingItemOptions: t("booking_item_options"), companies: t("companies"),
    settings: t("settings"), clients: t("clients"),
  }
})
vi.mock("@/lib/db", () => {
  const rowsFor = (table: string, fields?: Record<string, unknown>): unknown[] => {
    if (table === "bookings")
      return [{ id: 7, status: "completed", customerName: "C", customerEmail: "c@x.fr", address: st.address, travelFeeCents: 0, discountCents: 0, depositCents: 0 }]
    if (table === "invoices") return fields && "count" in fields ? [{ count: 0 }] : []
    if (table === "clients") return st.fiches
    return []
  }
  const where = (rows: unknown[]) => Object.assign(Promise.resolve(rows), { limit: async () => rows })
  const select = (fields?: Record<string, unknown>) => ({ from: (t: { __t: string }) => ({ where: () => where(rowsFor(t.__t, fields)) }) })
  const insert = (t: { __t: string }) => ({
    values: (v: unknown) => {
      if (t.__t === "invoices") written.invoice = v as Record<string, unknown>
      return Object.assign(Promise.resolve(), { returning: async () => [{ id: 1 }] })
    },
  })
  return { db: { select, insert, transaction: async (cb: (tx: unknown) => unknown) => cb({ insert }) } }
})
vi.mock("@/lib/admin", () => ({ ALL_ROLES: ["OWNER", "ADMIN", "EMPLOYEE"], requireCompanyMember:async () => ({ tenant: { id: 104 } }) }))
vi.mock("@/lib/licensing/enforce", () => ({ canCreateWithinLimit: async () => true, LIMIT_REACHED_MESSAGE: "" }))

import { createInvoiceFromBooking } from "@/lib/invoice/actions"

const adresseFacturee = async () => {
  await createInvoiceFromBooking(7)
  return written.invoice?.customerAddress
}

beforeEach(() => {
  written.invoice = null
  Object.assign(st, { address: ATELIER, lieu: "workshop", fiches: [] })
})

describe("L107 — adresse du client depuis une réservation", () => {
  it("atelier, aucune fiche : adresse vide (l'émission la réclamera)", async () => {
    expect(await adresseFacturee()).toBeNull()
  })
  it("atelier : adresse de la fiche client", async () => {
    st.fiches = [{ address: "4 avenue Foch, 69006 Lyon" }]
    expect(await adresseFacturee()).toBe("4 avenue Foch, 69006 Lyon")
  })
  it("deux adresses différentes pour le même e-mail : aucune n'est devinée", async () => {
    st.fiches = [{ address: "1 rue A" }, { address: "2 rue B" }]
    expect(await adresseFacturee()).toBeNull()
  })
  it("ancienne réservation sans lieu enregistré, à l'adresse de l'atelier : vide", async () => {
    st.lieu = null
    expect(await adresseFacturee()).toBeNull()
  })
  it("chez le client : adresse du rendez-vous inchangée", async () => {
    Object.assign(st, { lieu: "client", address: "9 rue du Client, 69001 Lyon" })
    expect(await adresseFacturee()).toBe("9 rue du Client, 69001 Lyon")
  })
})
