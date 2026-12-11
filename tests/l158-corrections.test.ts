import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  requireCompanyMember: vi.fn(),
  isCompanyMember: vi.fn(),
  query: vi.fn(),
  checkout: vi.fn(),
}))

vi.mock("@/lib/admin", () => ({ requireCompanyMember: mocks.requireCompanyMember }))
vi.mock("@/lib/push/store", () => ({ isCompanyMember: mocks.isCompanyMember }))
vi.mock("@/lib/db", () => ({ pool: { query: mocks.query } }))
vi.mock("@/app/admin/(dashboard)/abonnement/actions", () => ({ startSaasCheckoutAction: mocks.checkout }))

import { dismissLaunchOfferAction } from "@/app/admin/(dashboard)/launch-offer-actions"
import {
  LaunchOfferCountdown,
  LaunchOfferFooter,
  LaunchOfferPlans,
  startLaunchCheckout,
} from "@/components/admin/launch-offer-dialog"
import { buildLaunchOfferView } from "@/lib/billing/launch-offer"
import { findLaunchOfferCompany } from "@/lib/billing/launch-offer-store"
import {
  ALL_IN_MONTHLY_PRICE_CENTS,
  ALL_IN_REGULAR_MONTHLY_PRICE_CENTS,
  ALL_IN_REGULAR_YEARLY_PRICE_CENTS,
  ALL_IN_YEARLY_PRICE_CENTS,
  PRICING_COPY,
  formatPriceCents,
} from "@/lib/pricing/plans"

const offer = buildLaunchOfferView({
  monthlyCents: ALL_IN_MONTHLY_PRICE_CENTS,
  yearlyCents: ALL_IN_YEARLY_PRICE_CENTS,
  yearlyAvailable: true,
})

const html = (element: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(element).replaceAll("&#x27;", "'")

describe("L158 — mode Annuel : prix suivant et économie annuels", () => {
  const monthlySaving = formatPriceCents((ALL_IN_REGULAR_MONTHLY_PRICE_CENTS - ALL_IN_MONTHLY_PRICE_CENTS) * 12)
  const yearlySaving = formatPriceCents(ALL_IN_REGULAR_YEARLY_PRICE_CENTS - ALL_IN_YEARLY_PRICE_CENTS)
  const render = (interval: "month" | "year") =>
    html(createElement(LaunchOfferPlans, { offer, interval, onIntervalChange: () => {}, reduce: true }))

  it("Mensuel : prix suivant mensuel et économie sur 12 mois", () => {
    const out = render("month")
    expect(out).toContain(formatPriceCents(ALL_IN_REGULAR_MONTHLY_PRICE_CENTS))
    expect(out).toContain(`${monthlySaving} économisés par an`)
    expect(out).not.toContain(formatPriceCents(ALL_IN_REGULAR_YEARLY_PRICE_CENTS))
  })
  it("Annuel : prix suivant annuel et écart annuel réel, jamais l'économie mensuelle", () => {
    const out = render("year")
    expect(out).toContain(formatPriceCents(ALL_IN_REGULAR_YEARLY_PRICE_CENTS))
    expect(out).toContain(`${yearlySaving} économisés par an`)
    expect(out).not.toContain(monthlySaving)
    expect(out).not.toContain(formatPriceCents(ALL_IN_REGULAR_MONTHLY_PRICE_CENTS))
  })
  it("économie annuelle masquée si ≤ 0", () => {
    const view = buildLaunchOfferView({
      monthlyCents: ALL_IN_MONTHLY_PRICE_CENTS,
      yearlyCents: ALL_IN_REGULAR_YEARLY_PRICE_CENTS,
      yearlyAvailable: true,
    })
    expect(view.annualSavingCents).toBeNull()
    const out = html(
      createElement(LaunchOfferPlans, { offer: view, interval: "year", onIntervalChange: () => {}, reduce: true }),
    )
    expect(out).not.toContain("économisés")
    expect(out).toContain(view.condition)
  })
  it("textes de l'aperçu : « 2 mois offerts » dans la bascule, « Garanti à vie » sur la carte", () => {
    const out = render("month")
    expect(out).toContain(`> · ${offer.yearlyNote}</span>`)
    expect(out).toContain("Garanti à vie")
    expect(out).toContain("Pour les nouvelles inscriptions")
  })
})

describe("L158 — compte à rebours en tuiles", () => {
  it("trois tuiles JOURS / H / MIN", () => {
    const out = html(
      createElement(LaunchOfferCountdown, {
        label: offer.countdownLabel,
        remainingMs: (2 * 1440 + 3 * 60 + 4) * 60_000,
        reduce: true,
      }),
    )
    for (const text of [offer.countdownLabel, "Jours", ">H<", ">Min<", ">02<", ">03<", ">04<"]) {
      expect(out).toContain(text)
    }
  })
})

describe("L158 — bouton d'achat selon le rôle", () => {
  const render = (isOwner: boolean, interval: "month" | "year") =>
    html(
      createElement(LaunchOfferFooter, { offer, interval, isOwner, pending: false, error: null, onSubscribe: () => {} }),
    )

  it("propriétaire : bouton avec la périodicité et mention hors taxes", () => {
    expect(render(true, "month")).toContain(`M'abonner à ${offer.monthlyLabel} / mois`)
    expect(render(true, "year")).toContain(`M'abonner à ${offer.yearlyLabel} / an`)
    expect(render(true, "month")).toContain(PRICING_COPY.note)
  })
  it("autre membre : aucun bouton", () => {
    const out = render(false, "month")
    expect(out).not.toContain("<button")
    expect(out).toContain("Le propriétaire peut souscrire.")
  })
})

describe("L158 — démarrage du paiement", () => {
  // Accolades obligatoires : une fonction renvoyée par beforeEach est rappelée en nettoyage par Vitest.
  beforeEach(() => {
    mocks.checkout.mockReset()
  })

  it("redirige en cas de succès", async () => {
    mocks.checkout.mockResolvedValue({ ok: true, url: "https://checkout.example" })
    const assign = vi.fn()
    expect(await startLaunchCheckout("year", assign)).toBeNull()
    expect(mocks.checkout).toHaveBeenCalledWith("ENTERPRISE", "year")
    expect(assign).toHaveBeenCalledWith("https://checkout.example")
  })
  it("coupure réseau : message, aucune exception, aucune redirection", async () => {
    mocks.checkout.mockRejectedValue(new Error("network"))
    const assign = vi.fn()
    expect(await startLaunchCheckout("month", assign)).toContain("Réessayez")
    expect(assign).not.toHaveBeenCalled()
  })
})

describe("L158 — seules les entreprises que le paiement accepte voient la fenêtre", () => {
  const free = {
    id: 7,
    billingMode: "subscription",
    licensePlan: "STARTER",
    stripeSubscriptionId: null,
    subscriptionStatus: null,
  }
  const store = (company: object | null, lifetime = false) => ({
    getCompany: vi.fn(async () => company as never),
    hasLifetimeLicense: vi.fn(async () => lifetime),
  })

  it("non abonné : renvoyée, lue avec le seul companyId du tenant", async () => {
    const s = store(free)
    expect(await findLaunchOfferCompany(7, s)).toBe(free)
    expect(s.getCompany).toHaveBeenCalledWith(7)
    expect(s.hasLifetimeLicense).toHaveBeenCalledWith(7)
  })
  it.each([
    ["Lifetime (billingMode)", { ...free, billingMode: "lifetime" }, false],
    ["Lifetime (licence)", free, true],
    ["Fondateur", { ...free, licensePlan: "FOUNDER" }, false],
    ["abonné Stripe", { ...free, stripeSubscriptionId: "sub_test" }, false],
    ["statut d'abonnement ouvert", { ...free, subscriptionStatus: "active" }, false],
  ])("%s : jamais", async (_label, company, lifetime) => {
    expect(await findLaunchOfferCompany(7, store(company, lifetime))).toBeNull()
  })
  it("entreprise introuvable : jamais", async () => {
    expect(await findLaunchOfferCompany(7, store(null))).toBeNull()
  })
})

describe("L158 — action de fermeture exécutée", () => {
  beforeEach(() => {
    mocks.query.mockReset().mockResolvedValue({ rows: [] })
    mocks.requireCompanyMember.mockReset().mockResolvedValue({ tenant: { id: 7 }, user: { id: "u1" } })
    mocks.isCompanyMember.mockReset()
  })

  it("membre : écrit avec l'entreprise et l'utilisateur de la session", async () => {
    mocks.isCompanyMember.mockResolvedValue(true)
    expect(await dismissLaunchOfferAction()).toEqual({ ok: true })
    expect(mocks.query).toHaveBeenCalledTimes(1)
    expect(mocks.query.mock.calls[0][1]).toEqual([7, "u1"])
  })
  it("super-admin non membre : n'écrit rien", async () => {
    mocks.isCompanyMember.mockResolvedValue(false)
    expect(await dismissLaunchOfferAction()).toEqual({ ok: false })
    expect(mocks.query).not.toHaveBeenCalled()
  })
})
