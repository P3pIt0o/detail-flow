import { readFileSync } from "node:fs"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core"

/** L104 — l'e-mail du client est facultatif (VRAIE base en mémoire, envois simulés). */
const h = vi.hoisted(() => ({
  pg: null as unknown,
  tenant: 1,
  sent: [] as { to: string; replyTo?: string }[],
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", async () => {
  const { PGlite } = await import("@electric-sql/pglite")
  const { drizzle } = await import("drizzle-orm/pglite")
  const pg = new PGlite()
  h.pg = pg
  return { db: drizzle(pg), pool: {} }
})
vi.mock("@/lib/email/send", () => ({
  sendEmail: async (m: { to: string; replyTo?: string }) => {
    h.sent.push(m)
    return { ok: true, id: "x" }
  },
}))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({ tenant: { id: h.tenant } }),
  requireCompanyRole: async () => ({ tenant: { id: h.tenant }, user: { id: "u" } }),
}))
vi.mock("@/lib/admin/admin-company", () => ({ requireAdminCompanyId: async () => h.tenant }))
vi.mock("@/lib/auth", () => ({ auth: {} }))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/booking/location", () => ({
  getBookingLocationType: async () => "client",
  getLocationConfig: async () => ({}),
}))
vi.mock("@/lib/booking/queries", async (original) => ({
  ...(await original<typeof import("@/lib/booking/queries")>()),
  getSettings: async () => ({ bufferMin: 0, maxVehiclesPerDay: 10 }),
  getActiveBookingsForDate: async () => [],
  countVehiclesForDate: async () => 0,
}))
vi.mock("@/lib/booking/travel", () => ({
  computeTravel: async (address: string) => ({
    ok: true, address, lat: null, lng: null, distanceKm: 0, billedDistanceKm: 0, feeCents: 0,
  }),
}))
vi.mock("@/lib/booking/pricing", () => ({
  buildQuote: async () => ({
    lines: [{ uid: "v1", serviceId: 10, serviceName: "Lavage", vehicleTypeId: 3, vehicleTypeName: "SUV", priceCents: 5000, durationMin: 60, options: [] }],
    servicesCents: 5000, optionsCents: 0, subtotalCents: 5000, totalCents: 5000, depositCents: 0, totalDurationMin: 60,
  }),
}))

import * as schema from "@/lib/db/schema"
import { updateBookingAction } from "@/app/admin/(dashboard)/reservations/[id]/actions"
import {
  sendBookingCreatedEmails,
  sendBookingUpdatedEmail,
  sendCustomerCancellationEmails,
  sendStatusChangeEmail,
} from "@/lib/email/notifications"
import { getDashboardStats, getMergedClients } from "@/lib/admin/queries"
import { getClientProfileByBookingId } from "@/lib/admin/client-profile"

const pg = () => h.pg as PGlite

/** Colonnes du schéma réel, sans contraintes. */
function ddl(table: PgTable) {
  const { name, columns } = getTableConfig(table)
  return `CREATE TABLE "${name}" (${columns.map((c) => `"${c.name}" ${c.getSQLType()}`).join(", ")});`
}

async function booking(id: number, companyId: number, name: string, email: string, phone: string) {
  await pg().query(
    `INSERT INTO bookings(id, "companyId", reference, "customerName", "customerEmail", "customerPhone", address, date, "startTime", "endTime", status, "totalCents", "isDemoData")
     VALUES ($1, $2, $3, $4, $5, $6, '12 rue des Lilas', '2026-12-14', '10:00', '11:00', 'confirmed', 5000, false)`,
    [id, companyId, `R${id}`, name, email, phone],
  )
}

const input = (bookingId: number, email: string) => ({
  bookingId,
  date: "2026-12-15",
  startTime: "10:00",
  customer: { name: "Paul", email, phone: "06 11 11 11 11" },
  address: "12 rue des Lilas",
  notes: "",
  vehicles: [{ uid: "v1", serviceId: 10, vehicleTypeId: 3, optionIds: [], brand: "Audi", model: "A3", plate: "" }],
})
const storedEmail = async (id: number) =>
  (await pg().query<{ e: string }>(`SELECT "customerEmail" AS e FROM bookings WHERE id = $1`, [id])).rows[0].e

beforeAll(async () => {
  const tables = [
    schema.bookings, schema.bookingItems, schema.bookingItemOptions, schema.clients, schema.settings, schema.companies,
    schema.customRequests, schema.invoices, schema.payments, schema.refunds, schema.productPurchases,
    schema.quoteRequestAttachments,
  ]
  await pg().exec(tables.map(ddl).join("\n"))
  await pg().exec(`
    INSERT INTO companies(id, name, slug) VALUES (1, 'Ent A', 'a'), (2, 'Ent B', 'b');
    INSERT INTO settings("companyId", "businessName", "businessEmail") VALUES (1, 'Ent A', 'pro@a.fr'), (2, 'Ent B', 'pro@b.fr');
  `)
})

beforeEach(async () => {
  h.tenant = 1
  h.sent.length = 0
  await pg().exec("DELETE FROM bookings; DELETE FROM booking_items; DELETE FROM clients;")
})

describe("modification d'un rendez-vous", () => {
  it("modification sans e-mail : acceptée, aucun e-mail envoyé", async () => {
    await booking(1, 1, "Paul", "", "0611111111")
    expect(await updateBookingAction(input(1, "  "))).toEqual({ ok: true })
    expect(await storedEmail(1)).toBe("")
    expect(h.sent).toEqual([])
  })
  it("e-mail saisi mais invalide refusé", async () => {
    await booking(1, 1, "Paul", "", "0611111111")
    expect(await updateBookingAction(input(1, "paul@"))).toMatchObject({ ok: false, error: "E-mail invalide." })
    expect(await storedEmail(1)).toBe("")
  })
  it("e-mail rempli : enregistré en minuscules et client prévenu", async () => {
    await booking(1, 1, "Paul", "", "0611111111")
    expect(await updateBookingAction(input(1, " Paul@Exemple.fr "))).toEqual({ ok: true })
    expect(await storedEmail(1)).toBe("paul@exemple.fr")
    expect(h.sent.map((m) => m.to)).toEqual(["paul@exemple.fr"])
  })
  it("tenant B ≠ A : le rendez-vous d'une autre entreprise reste introuvable", async () => {
    await booking(1, 1, "Paul", "paul@a.fr", "0611111111")
    h.tenant = 2
    expect(await updateBookingAction(input(1, ""))).toMatchObject({ ok: false, code: "not_found" })
    expect(await storedEmail(1)).toBe("paul@a.fr")
  })
  it("le champ est annoncé facultatif", () => {
    expect(readFileSync("components/admin/booking-edit-dialog.tsx", "utf8")).toContain("E-mail (facultatif)")
  })
})

describe("aucun envoi sans adresse", () => {
  beforeEach(() => booking(1, 1, "Paul", "", "0611111111"))

  it("changement de statut et modification : rien ne part", async () => {
    for (const s of ["confirmed", "completed", "cancelled"] as const) await sendStatusChangeEmail(1, s)
    await sendBookingUpdatedEmail(1)
    expect(h.sent).toEqual([])
  })
  it("création et annulation par le client : seul le pro est prévenu, sans « répondre à » vide", async () => {
    await sendBookingCreatedEmails(1)
    await sendCustomerCancellationEmails(1)
    expect(h.sent.map((m) => [m.to, m.replyTo])).toEqual([["pro@a.fr", undefined], ["pro@a.fr", undefined]])
  })
})

describe("liste des clients", () => {
  it("deux clients sans e-mail restent distincts", async () => {
    await booking(1, 1, "Paul", "", "06 11 11 11 11")
    await booking(2, 1, "Marie", "", "06 22 22 22 22")
    // Même téléphone écrit autrement : un seul client.
    await booking(3, 1, "Paul", "", "06.11.11.11.11")
    const list = await getMergedClients(1)
    expect(list.map((c) => [c.name, c.bookingsCount]).sort()).toEqual([["Marie", 1], ["Paul", 2]])
    expect(new Set(list.map((c) => c.key)).size).toBe(2)
    expect((await getDashboardStats(1)).totalClients).toBe(2)
  })
  it("sans e-mail ni téléphone : une clé propre à chaque rendez-vous", async () => {
    await booking(1, 1, "Paul", "", "")
    await booking(2, 1, "Marie", "", "")
    const list = await getMergedClients(1)
    expect(list.map((c) => c.key).sort()).toEqual(["booking-1", "booking-2"])
    expect((await getDashboardStats(1)).totalClients).toBe(2)
  })
  it("sans e-mail ni téléphone : la fiche montre bien son rendez-vous", async () => {
    await booking(1, 1, "Paul", "", "")
    await booking(2, 1, "Marie", "", "")
    expect((await getClientProfileByBookingId(1, 1))?.stats.bookingsCount).toBe(1)
  })
  it("l'e-mail regroupe sans tenir compte de la casse", async () => {
    await booking(1, 1, "Paul", "Paul@a.fr", "0611111111")
    await booking(2, 1, "Paul", "paul@a.fr", "0633333333")
    expect((await getMergedClients(1)).map((c) => c.bookingsCount)).toEqual([2])
  })
  it("tenant B ≠ A : les clients d'une autre entreprise sont invisibles", async () => {
    await booking(1, 1, "Paul", "", "0611111111")
    await booking(2, 2, "Zoé", "", "0611111111")
    expect((await getMergedClients(2)).map((c) => c.name)).toEqual(["Zoé"])
    expect((await getDashboardStats(2)).totalClients).toBe(1)
    expect(await getClientProfileByBookingId(1, 2)).toBeNull()
  })
})
