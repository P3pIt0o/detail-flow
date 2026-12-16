import { beforeEach, describe, expect, it, vi } from "vitest"
import { getTableName, type Table } from "drizzle-orm"

/**
 * L93 — le Collaborateur termine une visite et encaisse (rôles NON simulés : vraie garde, vraies actions).
 * La base est simulée par table ; les filtres `where` réels restent couverts par les tests de tenant.
 */
const s = vi.hoisted(() => ({
  role: "EMPLOYEE",
  booking: null as null | Record<string, unknown>,
  invoice: null as null | Record<string, unknown>,
  inserted: [] as [string, Record<string, unknown>][],
  updated: [] as [string, Record<string, unknown>][],
}))

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`)
  },
  notFound: () => {
    throw new Error("NOT_FOUND")
  },
}))
vi.mock("@vercel/blob", () => ({ del: async () => {} }))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async () => ({ user: { id: "u1", email: "u@x.fr", name: "U" } }) } } }))
vi.mock("@/lib/tenant", () => ({
  getCurrentTenant: async () => ({ id: 7, name: "T", slug: "t", timezone: "Europe/Paris" }),
  getTenantFromMembership: async () => null,
}))
vi.mock("@/lib/licensing/enforce", () => ({
  canUseFeature: async () => false,
  canCreateWithinLimit: async () => true,
  LIMIT_REACHED_MESSAGE: "limite",
}))
vi.mock("@/lib/email/notifications", () => ({ sendStatusChangeEmail: async () => {} }))
vi.mock("@/lib/notifications/completion", () => ({ stampBookingCompletedAt: async () => {}, clearBookingCompletedAt: async () => {} }))
vi.mock("@/lib/flow/store", () => ({ consumeForCompletedBooking: async () => {} }))
vi.mock("@/lib/leads/server", () => ({ safeSyncLeadFromBooking: async () => {} }))
vi.mock("@/lib/visits/store", () => ({
  ownedBooking: async () => (s.booking ? { id: 3, status: s.booking.status, isDemo: false } : null),
  claimPayment: async () => "ok",
  releasePayment: async () => {},
  addVisitPhoto: vi.fn(),
  removeVisitPhoto: vi.fn(),
  saveVisitNote: vi.fn(),
  setVisitShareChoice: vi.fn(),
}))
vi.mock("@/lib/invoice/journal", async (orig) => ({ ...(await orig<object>()), appendPaymentToJournal: async () => {} }))
vi.mock("@/lib/db", () => {
  const rows = (table: string): unknown[] => {
    if (table === "user") return [{ superAdmin: false }]
    if (table === "company_members") return [{ role: s.role }]
    if (table === "bookings") return s.booking ? [s.booking] : []
    if (table === "invoices") return s.invoice ? [s.invoice] : []
    return []
  }
  const select = () => {
    let table = ""
    const c: Record<string, unknown> = {}
    c.from = (t: Table) => ((table = getTableName(t)), c)
    for (const m of ["where", "limit", "for", "orderBy", "innerJoin", "leftJoin"]) c[m] = () => c
    c.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(rows(table)).then(res, rej)
    return c
  }
  const insert = (t: Table) => ({
    values: (v: Record<string, unknown>) => {
      s.inserted.push([getTableName(t), v])
      const p = Promise.resolve([{ id: 1 }])
      return Object.assign(p, { returning: () => p })
    },
  })
  const update = (t: Table) => ({
    set: (v: Record<string, unknown>) => {
      s.updated.push([getTableName(t), v])
      // Seule écriture relue ensuite : le statut de la réservation.
      if (getTableName(t) === "bookings" && s.booking) Object.assign(s.booking, v)
      const p = Promise.resolve([])
      return { where: () => Object.assign(p, { returning: () => p }) }
    },
  })
  const db = { select, insert, update, transaction: async (fn: (t: unknown) => unknown): Promise<unknown> => fn(db) }
  return { db }
})

import { finishVisitAction } from "@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions"
import { updateBookingNotes, updateBookingStatus } from "@/app/admin/(dashboard)/actions"
import { addInvoicePayment, cancelInvoice, issueInvoice } from "@/lib/invoice/actions"
import { todayInTimezone } from "@/lib/admin/queries"

const paiements = () => s.inserted.filter(([t]) => t === "invoice_payments").map(([, v]) => v)
const pay = (over: object = {}) =>
  addInvoicePayment({ invoiceId: 1, amountCents: 5000, method: "cash", paidAt: "2020-01-01", note: "x", ...over })

beforeEach(() => {
  s.role = "EMPLOYEE"
  s.booking = { id: 3, status: "confirmed", customerEmail: "c@x.fr", customerPhone: "06", isDemo: false }
  s.invoice = { id: 1, companyId: 7, bookingId: 3, status: "issued", documentType: "invoice", balanceCents: 5000, totalCents: 5000 }
  s.inserted = []
  s.updated = []
})

describe("L93 — visite par le Collaborateur", () => {
  it("termine la visite et encaisse le solde (aucun 404)", async () => {
    const r = await finishVisitAction({ bookingId: 3, collect: { method: "cash", amountCents: 9999 } })
    expect(r).toMatchObject({ ok: true, invoiceId: 1, collectedCents: 5000 })
    expect(s.updated[0]).toEqual(["bookings", expect.objectContaining({ status: "completed" })])
    expect(paiements()).toHaveLength(1)
  })

  it("ne peut ni annuler ni confirmer une réservation", async () => {
    expect(await updateBookingStatus(3, "cancelled")).toMatchObject({ ok: false })
    expect(s.updated).toHaveLength(0)
  })

  it("notes et annulation de facture restent fermées", async () => {
    await expect(updateBookingNotes(3, "x")).rejects.toThrow("NOT_FOUND")
    await expect(cancelInvoice(1)).rejects.toThrow("NOT_FOUND")
  })

  it("paiement : date du jour fixée par le serveur, note ignorée", async () => {
    s.booking!.status = "completed"
    expect(await pay()).toEqual({ ok: true })
    expect(paiements()[0]).toMatchObject({ paidAt: todayInTimezone("Europe/Paris"), note: null, amountCents: 5000 })
  })

  it.each([
    ["au-delà du solde", () => {}, { amountCents: 5001 }],
    ["moyen de paiement libre", () => {}, { method: "Carte cadeau" }],
    ["facture sans réservation", () => (s.invoice!.bookingId = null), {}],
    ["visite non terminée", () => (s.booking!.status = "confirmed"), {}],
    ["réservation d'une autre entreprise (introuvable)", () => (s.booking = null), {}],
  ])("paiement refusé : %s", async (_nom, arrange, over) => {
    s.booking!.status = "completed"
    arrange()
    expect(await pay(over)).toMatchObject({ ok: false })
    expect(paiements()).toHaveLength(0)
  })

  it("émission refusée hors visite terminée", async () => {
    s.invoice = { ...s.invoice!, status: "draft", bookingId: null }
    expect(await issueInvoice(1)).toMatchObject({ ok: false })
    expect(s.updated).toHaveLength(0)
  })

  it("le gérant garde l'encaissement libre (date et note saisies)", async () => {
    s.role = "OWNER"
    s.invoice!.bookingId = null
    expect(await pay({ amountCents: 6000 })).toEqual({ ok: true })
    expect(paiements()[0]).toMatchObject({ paidAt: "2020-01-01", note: "x", amountCents: 6000 })
  })
})
