import { describe, expect, it, vi } from "vitest"
import type { ReactElement } from "react"

/**
 * L195 — l'aperçu de « Mon lien » reçoit les badges « Mise en avant » : il
 * montre les mêmes que /r/<slug>.
 */
const { queried } = vi.hoisted(() => ({ queried: [] as number[] }))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({
    tenant: { id: 7, slug: "demo", name: "Démo", status: "ACTIVE", customSiteKey: null, siteContent: null },
  }),
}))
vi.mock("@/lib/booking/queries", () => ({
  getServices: async (companyId: number) => {
    queried.push(companyId)
    return [
      { id: 1, name: "Un", highlightKind: "custom", highlightLabel: "*Le plus populaire" },
      { id: 2, name: "Deux", highlightKind: "most_booked", highlightLabel: null },
      { id: 3, name: "Trois", highlightKind: null, highlightLabel: null },
    ]
  },
  getCategories: async () => [],
  getVehicleTypes: async () => [],
  getServicePrices: async () => [],
  getSettings: async () => ({}),
}))
vi.mock("@/lib/booking/location", () => ({ getLocationConfig: async () => ({}) }))
vi.mock("@/lib/booking/location-shared", async (original) => ({
  ...(await original<typeof import("@/lib/booking/location-shared")>()),
  toPublicLocation: () => ({}),
}))
vi.mock("@/lib/booking-link/view", async (original) => ({
  ...(await original<typeof import("@/lib/booking-link/view")>()),
  linkPlaceLabel: () => null,
  linkPlaceChips: () => [],
}))
vi.mock("@/components/admin/booking-link/booking-link-editor", () => ({ BookingLinkEditor: () => null }))

import MonLienPage from "@/app/admin/(dashboard)/mon-lien/page"

describe("L195 — badges dans l'aperçu de « Mon lien »", () => {
  it("transmet le type et le libellé du badge, pour le seul tenant connecté", async () => {
    const element = (await MonLienPage()) as ReactElement<{
      services: { highlightKind?: string | null; highlightLabel?: string | null }[]
    }>
    expect(element.props.services.map((s) => [s.highlightKind, s.highlightLabel])).toEqual([
      ["custom", "*Le plus populaire"],
      ["most_booked", null],
      [null, null],
    ])
    expect(queried).toEqual([7])
  })
})
