import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

/** L94, boucle 5 — liens de facture en fin de visite et fiche client limitée, par le comportement. */
const s = vi.hoisted(() => ({ states: [] as unknown[], role: "EMPLOYEE" }))

// États imposés aux premiers `useState` de l'écran (rendu statique : impossible de « cliquer »).
vi.mock("react", async (orig) => {
  const react = await orig<typeof import("react")>()
  return {
    ...react,
    useState: (init: unknown) => {
      const forced = s.states.shift()
      return forced === undefined ? react.useState(init) : [forced, () => {}]
    },
  }
})
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), notFound: () => { throw new Error("NEXT_NOT_FOUND") } }))
vi.mock("@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions", () => ({}))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => [async () => true, null] }))
vi.mock("@/lib/admin", () => ({
  ALL_ROLES: ["OWNER", "ADMIN", "EMPLOYEE"],
  requireCompanyMember: async () => ({ tenant: { id: 1, slug: "a" }, role: s.role, isSuperAdmin: false, user: { id: "ua" } }),
}))
vi.mock("@/lib/admin/client-profile", () => ({ getClientProfileByClientId: async () => ({ email: null, phone: null }) }))
vi.mock("@/lib/team/staff", () => ({ visibleBookingIds: async () => new Set([100]) }))
vi.mock("@/components/admin/client-profile-view", () => ({ ClientProfileView: () => null }))
vi.mock("@/components/admin/automations/client-journal", () => ({ ClientAutomationJournal: () => null }))

import ClientDetailPage from "@/app/admin/(dashboard)/clients/[id]/page"
import { VisitFlow } from "@/components/admin/visit/visit-flow"

const flow = (canOpenInvoice: boolean, states: unknown[]) => {
  s.states = states
  return renderToStaticMarkup(
    createElement(VisitFlow, {
      bookingId: 1, companyId: 1, tenant: null, title: "Camille", status: "confirmed", backHref: "/admin", photos: [], note: "",
      reportReady: true, remainingCents: 1000, remainingKnown: true, paidInFull: false, message: "", sameServices: "", canOpenInvoice,
    }),
  )
}
// Ordre des états : photos, note, noteState, method, amount, error, done, failed.
const u = undefined
const finished = [u, u, u, u, u, u, { invoiceId: 3, collectedCents: 1000 }]
const refused = [u, u, u, u, u, "Refus", u, { invoiceId: 3, error: "Refus" }]

describe("L94 — liens de facture en fin de visite", () => {
  it.each([["visite terminée", finished], ["encaissement refusé", refused]])("%s : lien pour le gérant, pas pour le Collaborateur", (_n, states) => {
    expect(flow(true, [...states])).toContain('href="/admin/factures/3"')
    expect(flow(false, [...states])).not.toContain("/admin/factures/3")
  })
})

describe("L94 — page « Fiche client »", () => {
  const employeeProp = async () => {
    const page = (await ClientDetailPage({ params: Promise.resolve({ id: "3" }), searchParams: Promise.resolve({}) })) as unknown as {
      props: { children: [{ props: { employee?: unknown } }, unknown] }
    }
    return { employee: page.props.children[0].props.employee, journal: page.props.children[1] }
  }

  it("Collaborateur : limité à ses rendez-vous, sans journal ; gérant : complet", async () => {
    expect(await employeeProp()).toEqual({ employee: { bookingIds: new Set([100]) }, journal: false })
    s.role = "OWNER"
    const owner = await employeeProp()
    expect(owner.employee).toBeUndefined()
    expect(owner.journal).toBeTruthy()
  })
})
