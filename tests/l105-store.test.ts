import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import * as schema from "@/lib/db/schema"

/**
 * L105 — compte rendu, photos et encaissement de fin de visite sur une VRAIE base
 * PostgreSQL en mémoire (migration du lot rejouée) : le tenant B ne lit, n'écrit ni
 * ne supprime rien du tenant A ; l'encaissement passe par les actions existantes,
 * limité au solde.
 */
const h = vi.hoisted(() => ({
  db: null as unknown,
  tenantId: 1,
  role: "OWNER" as string,
  deleted: [] as string[],
  calls: [] as string[],
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return h.db
  },
}))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({ tenant: { id: h.tenantId }, role: h.role, user: { id: "u1" }, isSuperAdmin: false }),
  getCompanyMemberContext: async () => ({ tenant: { id: h.tenantId }, role: h.role }),
}))
vi.mock("@vercel/blob", () => ({
  del: async (p: string) => {
    h.deleted.push(p)
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

const pgq = async (q: string) => ((await (h as unknown as { pg: PGlite }).pg.query(q)).rows as Record<string, unknown>[])

vi.mock("@/app/admin/(dashboard)/actions", () => ({
  updateBookingStatus: async (id: number, next: string) => {
    h.calls.push(`status:${id}:${next}`)
    await pgq(`UPDATE bookings SET status = '${next}' WHERE id = ${id} AND "companyId" = ${h.tenantId} AND status = 'confirmed'`)
    return { ok: true }
  },
}))
vi.mock("@/lib/invoice/actions", () => ({
  createInvoiceFromBooking: async (bookingId: number) => {
    h.calls.push(`invoice:${bookingId}`)
    const found = await pgq(`SELECT id FROM invoices WHERE "bookingId" = ${bookingId} AND "companyId" = ${h.tenantId}`)
    if (found.length) return { ok: true, data: { invoiceId: Number(found[0].id), existed: true } }
    const [row] = await pgq(
      `INSERT INTO invoices ("companyId", "bookingId", status, "balanceCents") VALUES (${h.tenantId}, ${bookingId}, 'draft', 12000) RETURNING id`,
    )
    return { ok: true, data: { invoiceId: Number(row.id), existed: false } }
  },
  issueInvoice: async (invoiceId: number) => {
    h.calls.push(`issue:${invoiceId}`)
    await pgq(`UPDATE invoices SET status = 'issued' WHERE id = ${invoiceId} AND "companyId" = ${h.tenantId}`)
    return { ok: true, data: { number: "FAC-1" } }
  },
  addInvoicePayment: async (input: { invoiceId: number; amountCents: number; method: string }) => {
    h.calls.push(`pay:${input.invoiceId}:${input.amountCents}:${input.method}`)
    await pgq(`UPDATE invoices SET "balanceCents" = "balanceCents" - ${input.amountCents} WHERE id = ${input.invoiceId}`)
    return { ok: true }
  },
}))

import {
  beforePhotosFor,
  collectVisitPhotoPathnames,
  getVisitReport,
  hasVisitPhoto,
} from "@/lib/visits/store"
import {
  deleteVisitPhotoAction,
  finishVisitAction,
  recordVisitPhotoAction,
  saveVisitNoteAction,
} from "@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions"

const migration = readFileSync(join(process.cwd(), "scripts/l105-visit-reports-migration.sql"), "utf8")
let pg: PGlite
const A = 1
const B = 2
const BOOKING_A = 11
const BOOKING_B = 22
const as = (id: number) => {
  h.tenantId = id
}
const pathA = `visit-photos/company-${A}/booking-${BOOKING_A}/before-x.jpg`

beforeAll(async () => {
  pg = new PGlite()
  ;(h as unknown as { pg: PGlite }).pg = pg
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text);
    INSERT INTO companies (name) VALUES ('A'), ('B');
    CREATE TABLE bookings (id int PRIMARY KEY, "companyId" int NOT NULL, status text NOT NULL, "isDemoData" boolean NOT NULL DEFAULT false);
    INSERT INTO bookings VALUES (${BOOKING_A}, ${A}, 'confirmed', false), (${BOOKING_B}, ${B}, 'confirmed', false),
      (33, ${A}, 'confirmed', true), (44, ${A}, 'cancelled', false);
    CREATE TABLE invoices (id serial PRIMARY KEY, "companyId" int NOT NULL, "bookingId" int, status text NOT NULL, "balanceCents" int NOT NULL DEFAULT 0,
      "documentType" text NOT NULL DEFAULT 'invoice');
  `)
  h.db = drizzle(pg, { schema })
})

beforeEach(() => {
  as(A)
  h.role = "OWNER"
  h.deleted = []
  h.calls = []
})

describe("L105 — sans migration appliquée", () => {
  it("lecture du compte rendu : rien, jamais d'erreur ; écriture refusée proprement", async () => {
    expect(await getVisitReport(A, BOOKING_A)).toBeNull()
    expect(await beforePhotosFor(A, [BOOKING_A])).toEqual(new Map())
    expect(await collectVisitPhotoPathnames(A)).toEqual([])
    const r = await saveVisitNoteAction(BOOKING_A, "RAS")
    expect(r.ok).toBe(false)
  })
})

describe("L105 — migration", () => {
  it("rejouée deux fois sans erreur", async () => {
    await pg.exec(migration)
    await pg.exec(migration)
    const cols = await pg.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'visit_reports'`)
    expect(cols.rows.length).toBeGreaterThanOrEqual(5)
  })
})

describe("L105 — compte rendu et photos, tenants", () => {
  it("A enregistre sa note ; B ne peut ni l'écrire ni la lire", async () => {
    expect(await saveVisitNoteAction(BOOKING_A, "  Jantes très sales  ")).toEqual({ ok: true })
    expect((await getVisitReport(A, BOOKING_A))?.note).toBe("Jantes très sales")

    as(B)
    expect((await saveVisitNoteAction(BOOKING_A, "piraté")).ok).toBe(false)
    expect(await getVisitReport(B, BOOKING_A)).toBeNull()
    as(A)
    expect((await getVisitReport(A, BOOKING_A))?.note).toBe("Jantes très sales")
  })

  it("photo : chemin du bon tenant et de la bonne réservation seulement", async () => {
    // B tente d'enregistrer un chemin de A, ou un chemin à lui sur la réservation de A.
    as(B)
    expect((await recordVisitPhotoAction(BOOKING_A, "before", pathA)).ok).toBe(false)
    expect((await recordVisitPhotoAction(BOOKING_A, "before", `visit-photos/company-${B}/booking-${BOOKING_A}/x.jpg`)).ok).toBe(false)
    as(A)
    // Chemin d'une autre réservation, type inconnu, réservation de démonstration : refusés.
    expect((await recordVisitPhotoAction(BOOKING_A, "before", `visit-photos/company-${A}/booking-33/x.jpg`)).ok).toBe(false)
    expect((await recordVisitPhotoAction(BOOKING_A, "side" as never, pathA)).ok).toBe(false)
    expect((await recordVisitPhotoAction(33, "before", `visit-photos/company-${A}/booking-33/x.jpg`)).ok).toBe(false)

    expect(await recordVisitPhotoAction(BOOKING_A, "before", pathA)).toEqual({ ok: true })
    // Rejouée : pas de doublon.
    expect(await recordVisitPhotoAction(BOOKING_A, "before", pathA)).toEqual({ ok: true })
    expect((await getVisitReport(A, BOOKING_A))?.photos).toEqual([{ kind: "before", pathname: pathA }])
    expect(await hasVisitPhoto(A, pathA)).toBe(true)
    expect(await hasVisitPhoto(B, pathA)).toBe(false)
    expect((await beforePhotosFor(A, [BOOKING_A, BOOKING_B])).get(BOOKING_A)).toBe(pathA)
    expect((await beforePhotosFor(B, [BOOKING_A])).size).toBe(0)
    expect(await collectVisitPhotoPathnames(A)).toEqual([pathA])
    expect(await collectVisitPhotoPathnames(B)).toEqual([])
  })

  it("B ne supprime pas la photo de A ; A la supprime (base et fichier)", async () => {
    as(B)
    expect((await deleteVisitPhotoAction(BOOKING_A, pathA)).ok).toBe(false)
    expect(h.deleted).toEqual([])
    as(A)
    expect(await hasVisitPhoto(A, pathA)).toBe(true)
    expect(await deleteVisitPhotoAction(BOOKING_A, pathA)).toEqual({ ok: true })
    expect(h.deleted).toEqual([pathA])
    expect(await hasVisitPhoto(A, pathA)).toBe(false)
  })
})

describe("L105 — terminer et encaisser", () => {
  it("le tenant B ne termine pas la visite de A : aucune action appelée", async () => {
    as(B)
    const r = await finishVisitAction({ bookingId: BOOKING_A, collect: { method: "cash", amountCents: 1000 } })
    expect(r.ok).toBe(false)
    expect(h.calls).toEqual([])
  })

  it("démonstration et réservation annulée : refusées", async () => {
    expect((await finishVisitAction({ bookingId: 33, collect: null })).ok).toBe(false)
    expect((await finishVisitAction({ bookingId: 44, collect: null })).ok).toBe(false)
    expect(h.calls).toEqual([])
  })

  it("moyen de paiement inconnu refusé avant toute action", async () => {
    const r = await finishVisitAction({ bookingId: BOOKING_A, collect: { method: "stripe", amountCents: 1000 } })
    expect(r.ok).toBe(false)
    expect(h.calls).toEqual([])
  })

  it("termine, crée, émet puis encaisse au plus le solde ; un second appui n'encaisse rien de plus", async () => {
    const r = await finishVisitAction({ bookingId: BOOKING_A, collect: { method: "card", amountCents: 50_000 } })
    expect(r).toMatchObject({ ok: true, collectedCents: 12000 })
    expect(h.calls).toEqual([`status:${BOOKING_A}:completed`, `invoice:${BOOKING_A}`, expect.stringMatching(/^issue:/), expect.stringMatching(/^pay:\d+:12000:card$/)])

    h.calls = []
    const again = await finishVisitAction({ bookingId: BOOKING_A, collect: { method: "card", amountCents: 50_000 } })
    expect(again).toMatchObject({ ok: true, collectedCents: 0 })
    expect(h.calls.some((c) => c.startsWith("pay:"))).toBe(false)
    expect(h.calls.some((c) => c.startsWith("status:"))).toBe(false)
  })

  it("terminer sans encaisser : statut seulement, aucune facture", async () => {
    await pg.exec(`UPDATE bookings SET status = 'confirmed' WHERE id = ${BOOKING_B}`)
    as(B)
    const r = await finishVisitAction({ bookingId: BOOKING_B, collect: null })
    expect(r).toMatchObject({ ok: true, collectedCents: 0 })
    expect(h.calls).toEqual([`status:${BOOKING_B}:completed`])
  })
})
