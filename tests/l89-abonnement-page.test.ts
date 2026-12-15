import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  role: "OWNER",
  price: null as { amountCents: number; interval: "month" | "year" } | null,
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: {} }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({ tenant: { id: 11, slug: "autocare" }, role: mocks.role }),
}))
vi.mock("@/lib/billing/subscription-server", () => ({
  createPgSubscriptionStore: () => ({
    getCompany: async () => ({
      id: 11,
      billingMode: "subscription",
      licensePlan: "FREE",
      stripeCustomerId: "cus_11",
      stripeSubscriptionId: "sub_11",
      subscriptionStatus: "paused",
      subscriptionPriceId: "price_month",
      currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
      cancelAtPeriodEnd: false,
    }),
  }),
}))
vi.mock("@/lib/billing/subscription-portal", () => ({ loadPausedSubscriptionPrice: async () => mocks.price }))
vi.mock("@/lib/payments/stripe-client", () => ({ getStripe: () => ({}) }))
// Déclaration de fonction : disponible dans les vi.mock, remontés en tête de fichier.
function stub(name: string) {
  return () => createElement("span", null, `[${name}]`)
}
vi.mock("@/components/admin/saas-billing/billing-buttons", () => ({
  SaasAllInOfferCard: stub("offre"),
  SaasCheckoutButton: stub("souscrire"),
  SaasPortalButton: stub("portail"),
  SaasResumeButton: stub("reprendre"),
}))

import SaasBillingPage from "@/app/admin/(dashboard)/abonnement/page"

const render = async () => renderToStaticMarkup(await SaasBillingPage({ searchParams: Promise.resolve({}) }))

beforeEach(() => {
  mocks.role = "OWNER"
  mocks.price = null
})

describe("L89 — page abonnement d'un essai en pause", () => {
  it.each([
    ["year", 39_000, "390", "par an"],
    ["month", 3_900, "39", "par mois"],
  ] as const)("propriétaire (%s) : montant, périodicité et bouton de reprise", async (interval, cents, amount, per) => {
    mocks.price = { amountCents: cents, interval }
    const html = await render()
    expect(html).toContain("Tarif de votre abonnement")
    expect(html).toContain(amount)
    expect(html).toContain(per)
    expect(html).toContain("[reprendre]")
    expect(html).toContain("[portail]")
  })

  it("tarif illisible : alerte, aucun bouton de reprise", async () => {
    const html = await render()
    expect(html).toContain("Impossible de vérifier votre tarif")
    expect(html).not.toContain("[reprendre]")
    expect(html).toContain("[portail]")
  })

  it("non-propriétaire : ni consigne de reprise ni bouton", async () => {
    mocks.role = "STAFF"
    mocks.price = { amountCents: 3_900, interval: "month" }
    const html = await render()
    expect(html).toContain("Votre essai gratuit est terminé.")
    expect(html).not.toContain("reprenez votre abonnement")
    expect(html).not.toContain("[reprendre]")
    expect(html).not.toContain("Tarif de votre abonnement")
  })
})
