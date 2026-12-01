import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type Stripe from "stripe"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { isYearlySubscriptionInvoice, type CompanyBillingState, type SubscriptionStore } from "@/lib/billing/subscription-core"
import type { SubscriptionCheckoutStripeClient } from "@/lib/billing/subscription-checkout"
import { loadAllInOfferDisplay, startSaasAdminCheckout } from "@/lib/billing/saas-admin"
import { getLandingFaq } from "@/components/marketing/v4/faq-data"
import { FlowSection } from "@/components/marketing/v4/flow-section"
import { Website } from "@/components/marketing/v4/website"
import { ConditionsContent } from "@/components/legal/conditions-content"

const EARLY = new Date("2027-01-10T00:00:00Z")
const AFTER = new Date("2027-02-15T00:00:00Z")
const ENV = {
  STRIPE_PRICE_ALL_IN_MONTHLY: "price_launch_month",
  STRIPE_PRICE_ALL_IN_YEARLY: "price_launch_year",
  STRIPE_PRICE_ALL_IN_MONTHLY_49: "price_regular_month",
  STRIPE_PRICE_ALL_IN_YEARLY_490: "price_regular_year",
}
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/&#x27;/g, "'")
const source = (path: string) => readFileSync(join(process.cwd(), path), "utf8")

/** Entreprise inscrite avant la bascule, avec un abonnement déjà démarré puis terminé. */
const company = (id: number, over: Partial<CompanyBillingState> = {}): CompanyBillingState => ({
  id,
  billingMode: "free",
  licensePlan: "FREE",
  stripeCustomerId: `cus_${id}`,
  stripeSubscriptionId: null,
  subscriptionStatus: "canceled",
  subscriptionPriceId: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  continuousSubscriptionStartedAt: null,
  subscriptionCanceledAt: EARLY,
  subscriptionStartedAt: EARLY,
  createdAt: EARLY,
  ...over,
})

const invoice = (amount: number, subscription: string | null = "sub_old", id = "in_1") =>
  ({
    id,
    amount_paid: amount,
    parent: subscription ? { subscription_details: { subscription } } : null,
  }) as unknown as Stripe.Invoice

function stripeMock(pages: Record<string, Stripe.Invoice[][]>) {
  const created: Stripe.Checkout.SessionCreateParams[] = []
  const list = vi.fn(async (params: Stripe.InvoiceListParams) => {
    const all = pages[params.customer as string] ?? [[]]
    const index = params.starting_after ? all.findIndex((p) => p.at(-1)?.id === params.starting_after) + 1 : 0
    return { data: all[index] ?? [], has_more: index < all.length - 1 }
  })
  const raw = {
    invoices: { list },
    prices: {
      retrieve: vi.fn(async (id: string) => ({
        id,
        active: true,
        type: "recurring",
        currency: "eur",
        unit_amount: id === "price_launch_month" ? 3900 : 4900,
        recurring: { interval: "month", interval_count: 1 },
        product: { id: "prod_all_in", active: true },
      })),
    },
    customers: {
      create: vi.fn(),
      retrieve: vi.fn(async (id: string) => ({ id, metadata: { company_id: id.slice(4) } })),
    },
    checkout: {
      sessions: {
        list: vi.fn(async () => ({ data: [] })),
        expire: vi.fn(),
        create: vi.fn(async (params: Stripe.Checkout.SessionCreateParams) => {
          created.push(params)
          return { id: "cs_new", url: "https://checkout.stripe.test/cs_new" }
        }),
      },
    },
  }
  return { raw, stripe: raw as unknown as SubscriptionCheckoutStripeClient, list, created }
}

const run = (stripe: SubscriptionCheckoutStripeClient, companies: CompanyBillingState[]) =>
  startSaasAdminCheckout(
    { member: { role: "OWNER", tenant: { id: 11, slug: "a" } }, plan: "ENTERPRISE", origin: "https://preview.test" },
    {
      stripe,
      env: ENV,
      now: () => AFTER,
      store: {
        getCompany: async (id: number) => companies.find((c) => c.id === id) ?? null,
        hasLifetimeLicense: async () => false,
      } as unknown as SubscriptionStore,
    },
  )

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe("L138 — prix de lancement perdu seulement après un abonnement réellement payé", () => {
  it.each([
    ["essai jamais payé (factures à 0 €)", [[invoice(0)]], "price_launch_month", 3900],
    ["aucune facture", [[]], "price_launch_month", 3900],
    ["payé puis résilié", [[invoice(3900)]], "price_regular_month", 4900],
    ["achat hors abonnement (pack SMS) seulement", [[invoice(990, null)]], "price_launch_month", 3900],
    ["facture payée en 2ᵉ page", [[invoice(0, "sub_old", "in_a")], [invoice(1990, "sub_old", "in_b")]], "price_regular_month", 4900],
  ])("%s → %s ; « Mon abonnement » identique", async (_label, pages, priceId, cents) => {
    const mock = stripeMock({ cus_11: pages })
    await run(mock.stripe, [company(11)])
    expect(mock.created[0].line_items).toEqual([{ price: priceId, quantity: 1 }])
    expect(mock.list).toHaveBeenCalledWith(expect.objectContaining({ customer: "cus_11", status: "paid" }))
    await expect(loadAllInOfferDisplay(ENV, company(11), () => mock.stripe, AFTER)).resolves.toMatchObject({
      monthlyPriceCents: cents,
    })
  })

  it("erreur Stripe : erreur claire au Checkout, aucun prix deviné nulle part", async () => {
    const mock = stripeMock({})
    mock.list.mockRejectedValue(new Error("stripe down"))
    await expect(run(mock.stripe, [company(11)])).rejects.toMatchObject({
      code: "HISTORY_UNAVAILABLE",
      message: expect.stringMatching(/Réessayez/),
    })
    expect(mock.raw.checkout.sessions.create).not.toHaveBeenCalled()
    await expect(loadAllInOfferDisplay(ENV, company(11), () => mock.stripe, AFTER)).resolves.toBeNull()
  })

  it("tenant A/B : seules les factures du Customer de A comptent", async () => {
    const mock = stripeMock({ cus_22: [[invoice(3900)]] })
    await run(mock.stripe, [company(11), company(22)])
    expect(mock.list.mock.calls.map(([p]) => p.customer)).toEqual(["cus_11"])
    expect(mock.created[0].line_items).toEqual([{ price: "price_launch_month", quantity: 1 }])
  })

  it("Customer d'une autre entreprise : refusé, ses factures ne sont jamais lues", async () => {
    const mock = stripeMock({ cus_22: [[]] })
    await expect(run(mock.stripe, [company(11, { stripeCustomerId: "cus_22" })])).rejects.toMatchObject({
      code: "CUSTOMER_MISMATCH",
    })
    expect(mock.list).not.toHaveBeenCalled()
  })

  it("inscrit après la bascule : aucune lecture de factures", async () => {
    const mock = stripeMock({})
    await run(mock.stripe, [company(11, { createdAt: AFTER })])
    expect(mock.list).not.toHaveBeenCalled()
    expect(mock.created[0].line_items).toEqual([{ price: "price_regular_month", quantity: 1 }])
  })
})

describe("L138 — facture annuelle : le Price des lignes prime sur la métadonnée", () => {
  const inv = (price: string | null) =>
    ({
      parent: { subscription_details: { metadata: { billing_interval: "year" } } },
      lines: { data: price ? [{ pricing: { price_details: { price } } }] : [] },
    }) as unknown as Stripe.Invoice
  const stored = { subscriptionPriceId: "price_launch_year" }

  it("annuel → mensuel via le portail : fidélité de nouveau due", () => {
    expect(isYearlySubscriptionInvoice(inv("price_launch_month"), stored, ENV)).toBe(false)
  })

  it("sans Price reconnu sur les lignes : la métadonnée sert de repli", () => {
    expect(isYearlySubscriptionInvoice(inv(null), { subscriptionPriceId: null }, ENV)).toBe(true)
  })
})

describe("L138 — corrections des textes", () => {
  it("B1 : les paramètres transmettent le mode de facturation (Lifetime : aucun SMS annoncé)", () => {
    expect(source("app/admin/(dashboard)/parametres/page.tsx")).toContain(
      "monthlyIncludedSms(tenant.licensePlan, tenant.billingMode)",
    )
  })

  it("M1 : la section Flow se présente comme un aperçu illustratif", () => {
    expect(html(createElement(FlowSection))).toContain("Aperçu illustratif")
  })

  it("M2 : cinq colonnes sur grand écran", () => {
    expect(html(createElement(FlowSection))).toContain("xl:grid-cols-5")
  })

  it("M3 : la section « Site internet » annonce le domaine depuis l'espace", () => {
    const out = html(createElement(Website))
    expect(out).toContain("vous reliez depuis votre espace un sous-domaine")
    expect(out).not.toContain("avec notre accompagnement")
  })

  it("M5 : « tant que vous restez abonné » dans la FAQ et les conditions, jusqu'à la bascule seulement", () => {
    vi.useFakeTimers({ now: EARLY })
    expect(JSON.stringify(getLandingFaq(EARLY))).toContain("tant que vous restez abonné")
    expect(html(createElement(ConditionsContent))).toContain("tant que vous restez abonné")
    vi.setSystemTime(AFTER)
    expect(JSON.stringify(getLandingFaq(AFTER))).not.toContain("tant que vous restez abonné")
    expect(html(createElement(ConditionsContent))).not.toContain("tant que vous restez abonné")
  })

  it("prix annuel masqué dans la FAQ et les conditions sans Price annuel", () => {
    vi.useFakeTimers({ now: EARLY })
    vi.stubEnv("STRIPE_PRICE_ALL_IN_YEARLY", "")
    expect(JSON.stringify(getLandingFaq(EARLY))).not.toMatch(/390 €|payer à l'année/)
    expect(html(createElement(ConditionsContent))).not.toContain("390 €")
    vi.stubEnv("STRIPE_PRICE_ALL_IN_YEARLY", "price_launch_year")
    expect(JSON.stringify(getLandingFaq(EARLY))).toContain("390 €")
    expect(html(createElement(ConditionsContent))).toContain("390 €")
  })

  it("« Mon abonnement » : « S'abonner » si l'essai est utilisé, lien « Nous contacter »", () => {
    expect(source("components/admin/saas-billing/billing-buttons.tsx")).toContain("S'abonner")
    expect(source("app/admin/(dashboard)/abonnement/page.tsx")).toContain("ALL_IN_PLAN.contactNote")
  })
})
