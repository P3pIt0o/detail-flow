import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

/** L94, boucle 3 — encaissement du Collaborateur et affichages selon le rôle. */
const s = vi.hoisted(() => ({ role: "EMPLOYEE", canSee: true, invoice: {} as Record<string, unknown>, inserted: [] as Record<string, unknown>[] }))

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("@/lib/admin", () => ({
  ALL_ROLES: ["OWNER", "ADMIN", "EMPLOYEE"],
  requireCompanyMember: async () => ({ tenant: { id: 1 }, role: s.role, isSuperAdmin: false, user: { id: "ua" } }),
}))
vi.mock("@/lib/team/staff", () => ({ canSeeBooking: async () => s.canSee }))
vi.mock("@/lib/db", () => {
  const chain: Record<string, unknown> = {}
  for (const m of ["select", "from", "where", "limit"]) chain[m] = () => chain
  chain.for = async () => [s.invoice]
  chain.then = (ok: (v: unknown) => unknown) => Promise.resolve([s.invoice]).then(ok)
  chain.insert = () => ({
    values: (v: Record<string, unknown>) => {
      s.inserted.push(v)
      // La suite (journal, solde) n'est pas l'objet du test.
      return { returning: async () => Promise.reject(new Error("stop")), then: (ok: (x: unknown) => unknown) => Promise.resolve().then(ok) }
    },
  })
  chain.transaction = async (fn: (tx: unknown) => unknown) => fn(chain)
  return { db: chain, pool: {} }
})
vi.mock("@/lib/auth", () => ({ auth: {} }))
vi.mock("@/components/ui/dialog", () => {
  const Box = ({ children }: { children?: ReactNode }) => createElement("div", null, children)
  return { Dialog: Box, DialogContent: Box, DialogHeader: Box, DialogTitle: Box, DialogDescription: Box }
})
vi.mock("@/app/admin/(dashboard)/actions", () => ({ updateBookingStatus: async () => ({ ok: true }) }))
vi.mock("@/app/admin/(dashboard)/equipe/actions", () =>
  Object.fromEntries(
    ["addStaff", "changeBookingStaff", "linkStaffAccount", "addStaffTimeOff", "removeStaffTimeOff", "saveStaffHours", "saveStaffServices", "setStaffActive"].map((n) => [`${n}Action`, async () => null]),
  ),
)
vi.mock("@/components/admin/invoice-button", () => ({ InvoiceButton: () => createElement("button", null, "Créer la facture") }))
vi.mock("@/components/admin/quote-attachments-gallery", () => ({ QuoteAttachmentsGallery: () => null }))
vi.mock("@/components/admin/visit/visit-photo-gallery", () => ({ VisitPhotoGallery: () => null }))

import { addInvoicePayment } from "@/lib/invoice/actions"
import { BookingDetailDialog } from "@/components/admin/booking-detail-dialog"
import { BookingStaffForm, TeamStaffPanel } from "@/components/admin/team-staff-panel"
import { ClientProfileView } from "@/components/admin/client-profile-view"

const render = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/[  ]/g, " ")

beforeEach(() => {
  s.role = "EMPLOYEE"
  s.inserted = []
  s.canSee = true
  s.invoice = { id: 5, companyId: 1, bookingId: 100, status: "issued", documentType: "invoice", balanceCents: 5000 }
})

const pay = (over: Partial<Parameters<typeof addInvoicePayment>[0]> = {}) =>
  addInvoicePayment({ invoiceId: 5, amountCents: 5000, method: "cash", paidAt: "2030-01-07", ...over })

describe("L94 — encaissement par un Collaborateur", () => {
  it("facture sans rendez-vous : introuvable, rien d'écrit", async () => {
    s.invoice.bookingId = null
    expect(await pay()).toEqual({ ok: false, error: "Facture introuvable." })
    expect(s.inserted).toEqual([])
  })

  it("rendez-vous d'un collègue : introuvable, rien d'écrit", async () => {
    s.canSee = false
    expect(await pay()).toEqual({ ok: false, error: "Facture introuvable." })
    expect(s.inserted).toEqual([])
  })

  it("au-delà du solde, moyen ou date invalides : refusés, rien d'écrit", async () => {
    expect(await pay({ amountCents: 5001 })).toMatchObject({ ok: false, error: "Le montant dépasse le solde de la facture." })
    expect(await pay({ method: "Carte cadeau" })).toMatchObject({ ok: false, error: "Moyen de paiement invalide." })
    expect(await pay({ paidAt: "2030-02-30" })).toMatchObject({ ok: false, error: "Date de paiement invalide." })
    expect(await pay({ paidAt: "hier" })).toMatchObject({ ok: false, error: "Date de paiement invalide." })
    expect(s.inserted).toEqual([])
  })

  it("le solde exact est accepté ; le gérant n'est pas plafonné", async () => {
    await expect(pay()).rejects.toThrow("stop")
    s.role = "OWNER"
    await expect(pay({ amountCents: 9000 })).rejects.toThrow("stop")
    expect(s.inserted.map((r) => r.amountCents)).toEqual([5000, 9000])
  })
})

const booking = {
  id: 100, reference: "DF-1", customerName: "Camille", status: "confirmed", date: "2030-01-07",
  startTime: "10:00", endTime: "11:00", totalDurationMin: 60, vehicles: 1, totalCents: 12000, staffId: 2,
}
const dialog = (over: Record<string, unknown>) =>
  render(createElement(BookingDetailDialog, { booking, open: true, onOpenChange: () => {}, ...over } as never))

describe("L94 — fenêtre d'un rendez-vous", () => {
  it("gérant : statut et changement de collaborateur", () => {
    const html = dialog({ staff: [{ id: 1, name: "Ana" }, { id: 2, name: "Bob" }] })
    expect(html).toContain("Annuler")
    expect(html).toContain("Changer")
    expect(html).toContain("Bob")
  })

  it("Collaborateur : ni statut ni facture, mais l'accès à la fin de visite", () => {
    const html = dialog({ employee: true })
    expect(html).not.toContain("Annuler")
    expect(html).not.toContain("Changer")
    expect(html).toContain("Terminé")
    expect(dialog({ employee: true, booking: { ...booking, status: "completed" } })).not.toContain("Créer la facture")
  })
})

describe("L94 — page Équipe et sélecteur", () => {
  const panel = createElement(TeamStaffPanel, {
    staff: [{ id: 1, name: "Ana", userId: null, active: true, hours: [], timeOff: [], serviceIds: [] }],
    services: [],
    accounts: [{ userId: "u1", name: "Léo" }],
  })

  it("avertit dès le premier agenda et permet de lier un compte", () => {
    const html = render(panel)
    expect(html).toContain("Dès le premier agenda, seules les personnes ayant un agenda reçoivent des rendez-vous : créez aussi le vôtre.")
    expect(html).toContain("Lier un compte")
  })

  it("rendez-vous d'un agenda désactivé : « Sans attribution », jamais le premier actif", () => {
    const html = render(createElement(BookingStaffForm, { bookingId: 1, staff: [{ id: 1, name: "Ana" }], currentId: 9 }))
    expect(html).toMatch(/<option value="" selected="">Sans attribution/)
  })
})

const entry = (kind: string, id: number, label: string, amountCents: number | null = 7700) => ({
  key: `${kind}-${id}`, day: "2030-01-07", sortTs: id, kind, label, status: null, amountCents, vehicle: null, href: `/admin/reservations/${id}`,
})
const profile = {
  companyId: 1, clientId: 3, anchorBookingId: null, name: "Camille", email: null, phone: null, address: null,
  notes: null, customerType: null, hasManualRecord: true, source: "both", needsReview: false, photos: [], vehicles: [],
  stats: { bookingsCount: 2, completedCount: 0, lastCompletedDay: null, daysSinceLastCompleted: null, reservedCents: 33300, collectedNetCents: 44400 },
  invoices: [{ id: 8, number: "F-8", documentType: "invoice", status: "paid", totalCents: 55500, day: "2030-01-07" }],
  timeline: [entry("booking", 100, "Réservation A"), entry("booking", 101, "Réservation B"), entry("payment", 100, "Paiement encaissé")],
}
const view = (employee?: { bookingIds: Set<number> | null }) =>
  render(createElement(ClientProfileView, { profile, tenantParam: null, tenantSlug: "a", employee } as never))

describe("L94 — fiche client vue par un Collaborateur", () => {
  it("gérant : inchangée", () => {
    const html = view()
    for (const t of ["Réservation B", "Encaissé net", "F-8", "Modifier"]) expect(html).toContain(t)
  })

  it("Collaborateur : ses rendez-vous, sans montants, factures ni modification", () => {
    const html = view({ bookingIds: new Set([100]) })
    expect(html).toContain("Réservation A")
    for (const t of ["Réservation B", "Paiement encaissé", "Montant réservé", "Encaissé net", "F-8", "Modifier", "€"]) expect(html).not.toContain(t)
  })
})
