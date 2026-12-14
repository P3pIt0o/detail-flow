import { beforeEach, describe, expect, it, vi } from "vitest"

/** L94 — le Collaborateur refusé sur le rendez-vous d'un autre : fin de visite, facture, photos. */
const s = vi.hoisted(() => ({ canSee: false, writes: 0, rows: [] as unknown[] }))

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/admin", () => ({
  ALL_ROLES: ["OWNER", "ADMIN", "EMPLOYEE"],
  requireCompanyMember: async () => ({ tenant: { id: 1 }, role: "EMPLOYEE", isSuperAdmin: false, user: { id: "ua" } }),
}))
vi.mock("@/lib/team/staff", () => ({ canSeeBooking: async () => s.canSee }))
vi.mock("@/lib/db", () => {
  const chain: Record<string, unknown> = {}
  for (const m of ["select", "from", "where"]) chain[m] = () => chain
  chain.limit = async () => s.rows
  return { db: chain, pool: {} }
})
vi.mock("@/lib/auth", () => ({ auth: {} }))
vi.mock("@/lib/visits/store", () => ({
  ownedBooking: async () => ({ id: 101, status: "confirmed", isDemo: false }),
  saveVisitNote: async () => ++s.writes > 0,
  hasVisitPhoto: async () => true,
  addVisitPhoto: async () => true,
  claimPayment: async () => "ok",
  releasePayment: async () => {},
  removeVisitPhoto: async () => true,
  setVisitShareChoice: async () => true,
}))
// Le fichier existe : seule la garde peut répondre 404.
vi.mock("@vercel/blob", () => ({
  get: async () => ({ statusCode: 200, stream: null, blob: { contentType: "image/jpeg" } }),
  del: async () => {},
}))

import { saveVisitNoteAction, finishVisitAction } from "@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions"
import { createInvoiceFromBooking, issueInvoice } from "@/lib/invoice/actions"
import { GET } from "@/app/api/admin/visit-photo/media/route"

beforeEach(() => Object.assign(s, { canSee: false, writes: 0, rows: [] }))

const photo = () =>
  GET({ nextUrl: new URL("https://x.test/api?p=visit-photos/company-1/booking-101/before-a.jpg") } as never)

describe("L94 — rendez-vous d'un autre collaborateur", () => {
  it("fin de visite : introuvable, rien d'écrit", async () => {
    expect(await saveVisitNoteAction(101, "x")).toMatchObject({ ok: false, error: "Réservation introuvable." })
    expect(await finishVisitAction({ bookingId: 101, collect: null })).toMatchObject({ ok: false })
    expect(s.writes).toBe(0)
  })

  it("facture : ni création ni émission ; une facture sans rendez-vous n'est jamais émise", async () => {
    expect(await createInvoiceFromBooking(101)).toMatchObject({ ok: false, error: "Réservation introuvable." })
    s.rows = [{ bookingId: 101 }]
    expect(await issueInvoice(5)).toMatchObject({ ok: false, error: "Facture introuvable." })
    s.canSee = true
    s.rows = [{ bookingId: null }]
    expect(await issueInvoice(5)).toMatchObject({ ok: false, error: "Facture introuvable." })
  })

  it("photo : 404, alors que la sienne est servie", async () => {
    expect((await photo()).status).toBe(404)
    s.canSee = true
    expect((await photo()).status).toBe(200)
  })
})
