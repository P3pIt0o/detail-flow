import { beforeEach, describe, expect, it, vi } from "vitest"
import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"

/** L93 — ce que les écrans montrent selon le rôle, le droit et le nombre de places. */
const s = vi.hoisted(() => ({ role: "OWNER", feature: true }))

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND")
  },
}))
vi.mock("@/lib/admin", () => ({
  getSession: async () => null,
  requireCompanyMember: async () => ({ role: s.role, isSuperAdmin: false, tenant: { id: 7 }, user: { id: "boss" } }),
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => s.feature }))
vi.mock("@/lib/licensing/server", () => ({ getLimit: async () => 3 }))
vi.mock("@/lib/team/invitations", () => ({
  ACCEPT_ERRORS: { invalide: "Lien invalide." },
  listTeam: async () => ({
    members: [{ userId: "emp", name: "Jean", email: "jean@exemple.fr", role: "EMPLOYEE" }],
    invitations: [],
  }),
  previewInvitation: async () => ({ companyName: "Atelier Martin", email: "lea@exemple.fr" }),
}))
vi.mock("@/app/admin/(dashboard)/equipe/actions", () => ({
  cancelInvitationAction: vi.fn(),
  inviteMemberAction: vi.fn(),
  removeMemberAction: vi.fn(),
}))
vi.mock("@/app/admin/invitation/[token]/actions", () => ({ acceptInvitationAction: { bind: () => () => {} } }))

// Fiche réservation : lectures simulées, composants d'action remplacés par un marqueur.
vi.mock("@/lib/admin/queries", () => ({
  getBookingDetail: async () => ({
    booking: {
      id: 5,
      reference: "R-5",
      status: "completed",
      customerName: "Camille",
      customerEmail: "c@exemple.fr",
      customerPhone: "0600000000",
      address: "1 rue A",
      date: "2026-01-05",
      startTime: "09:00",
      endTime: "10:00",
      totalDurationMin: 60,
      servicesCents: 5000,
      optionsCents: 0,
      travelFeeCents: 0,
      totalCents: 5000,
      depositCents: 0,
      billedDistanceKm: 0,
      notes: "Portail bleu",
    },
    items: [],
  }),
}))
vi.mock("@/lib/visits/store", () => ({ getVisitReport: async () => null }))
vi.mock("@/lib/invoice/queries", () => ({ getInvoiceByBookingId: async () => null }))
vi.mock("@/lib/booking/queries", () => ({
  getServices: async () => [],
  getVehicleTypes: async () => [],
  getOptions: async () => [],
}))
vi.mock("@/lib/payments/refunds", () => ({ getBookingRefundInfo: async () => ({ payments: [] }) }))
vi.mock("@/lib/payments/queries", () => ({ listPaymentsForBooking: async () => [] }))
vi.mock("@/lib/gift-cards/queries", () => ({ getBookingGiftSummary: async () => ({ cents: 0, items: [] }) }))
vi.mock("@/components/admin/booking-status-actions", () => ({ BookingStatusActions: () => "ACTION-STATUT" }))
vi.mock("@/components/admin/invoice-button", () => ({ InvoiceButton: () => "ACTION-FACTURE" }))
vi.mock("@/components/admin/booking-notes", () => ({ BookingNotes: () => "ACTION-NOTES" }))
vi.mock("@/components/admin/booking-edit-dialog", () => ({ BookingEditDialog: () => "ACTION-MODIFIER" }))
vi.mock("@/components/admin/booking-delete-button", () => ({ BookingDeleteButton: () => "ACTION-SUPPRIMER" }))
vi.mock("@/components/admin/refund-payment-dialog", () => ({ RefundPaymentDialog: () => null }))
vi.mock("@/components/flow/social/publish-visit-card", () => ({ PublishVisitCard: () => null }))

import TeamPage from "@/app/admin/(dashboard)/equipe/page"
import InvitationPage from "@/app/admin/invitation/[token]/page"
import ReservationPage from "@/app/admin/(dashboard)/reservations/[id]/page"
import { TeamPanel } from "@/components/admin/team-panel"
import { ClientProfileView } from "@/components/admin/client-profile-view"
import { AdminCalendar, AgendaProvider } from "@/components/admin/admin-calendar"

const html = (el: unknown) => renderToStaticMarkup(el as ReactElement)

beforeEach(() => Object.assign(s, { role: "OWNER", feature: true }))

describe("L93 — droit perdu : le gérant peut toujours retirer", () => {
  it("page Équipe sans le droit : « Retirer » présent, aucun formulaire d'invitation", async () => {
    s.feature = false
    const out = html(await TeamPage())
    expect(out).toContain("Retirer")
    expect(out).not.toContain('type="email"')
  })

  it("le menu garde « Équipe » tant qu'il reste un collaborateur", () => {
    expect(readFileSync("app/admin/(dashboard)/layout.tsx", "utf8")).toContain("|| (await hasEmployees(ctx.tenant.id))")
  })
})

describe("L93 — places et invitation", () => {
  const members = [1, 2, 3].map((n) => ({ userId: `u${n}`, name: `M${n}`, email: `m${n}@exemple.fr`, role: "EMPLOYEE" }))
  const panel = (n: number) =>
    html(createElement(TeamPanel, { members: members.slice(0, n), invitations: [], currentUserId: "boss", canInvite: true, limit: 3 }))

  it("compteur, et envoi bloqué à la limite seulement", () => {
    expect(panel(2)).toContain("2 / 3 places")
    expect(panel(2)).not.toContain('disabled=""')
    expect(panel(3)).toContain('disabled=""')
    expect(panel(3)).toContain("Limite de votre licence atteinte")
  })

  it("la page d'invitation nomme l'entreprise et l'adresse invitée", async () => {
    const out = html(await InvitationPage({ params: Promise.resolve({ token: "abc" }), searchParams: Promise.resolve({}) }))
    expect(out).toContain("Atelier Martin")
    expect(out).toContain("lea@exemple.fr")
  })
})

describe("L93 — Collaborateur : aucune action ni facture menant à un 404", () => {
  const reservation = async () =>
    html(await ReservationPage({ params: Promise.resolve({ id: "5" }), searchParams: Promise.resolve({}) }))
  const actions = ["ACTION-STATUT", "ACTION-FACTURE", "ACTION-NOTES", "ACTION-MODIFIER", "ACTION-SUPPRIMER"]

  it("fiche réservation : actions du gérant masquées, fin de visite et notes lisibles", async () => {
    const boss = await reservation()
    for (const a of actions) expect(boss).toContain(a)
    s.role = "EMPLOYEE"
    const emp = await reservation()
    for (const a of actions) expect(emp).not.toContain(a)
    expect(emp).toContain("/fin-de-visite")
    expect(emp).toContain("Portail bleu")
  })

  it("fiche client : ni « Modifier » ni lien de facture", () => {
    const profile = {
      clientId: 1,
      hasManualRecord: true,
      name: "Camille",
      source: "manual",
      email: null,
      phone: null,
      stats: { bookingsCount: 0, completedCount: 0, reservedCents: 0, collectedNetCents: 0 },
      timeline: [{ key: "f3", kind: "invoice", label: "Facture 3", href: "/admin/factures/3", day: null }],
      invoices: [{ id: 3, documentType: "invoice", number: "3", day: null, status: "paid", totalCents: 5000 }],
      photos: [],
      vehicles: [],
    }
    const view = (canManage: boolean) =>
      html(createElement(ClientProfileView, { profile: profile as never, tenantParam: null, tenantSlug: "a", canManage }))
    expect(view(true)).toContain("/admin/factures/3")
    expect(view(true)).toContain("/admin/clients/1/modifier")
    expect(view(false)).not.toContain("/admin/factures/")
    expect(view(false)).not.toContain("/modifier")
    expect(view(true)).toContain("Prendre rendez-vous")
    expect(view(false)).not.toContain("Prendre rendez-vous")
    expect(view(false)).not.toContain("/admin/reservations/nouveau")
  })
})

describe("L93 — agenda : un créneau libre n'ouvre « Nouveau RDV » que pour le gérant", () => {
  const agenda = { today: "2026-01-05", from: "2026-01-01", to: "2026-01-31", days: { "2026-01-05": { slots: ["09:00"] } }, myAvailability: null }
  // Sans jour demandé : vue semaine ; avec : vue jour.
  const view = (canManage: boolean, initialDate: string | null) =>
    html(
      createElement(AgendaProvider, {
        value: agenda as never,
        children: createElement(AdminCalendar, { bookings: [], canManage, initialDate }),
      }),
    )

  it.each([null, "2026-01-05"])("jour demandé : %s", (day) => {
    expect(view(true, day)).toContain("/admin/reservations/nouveau")
    expect(view(false, day)).not.toContain("/admin/reservations/nouveau")
    expect(view(false, day)).toContain("Libre")
  })
})
