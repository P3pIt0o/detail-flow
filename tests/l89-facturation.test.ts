import type Stripe from "stripe"
import { PgDialect } from "drizzle-orm/pg-core"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ company: {} as Record<string, unknown>, sms: { balance: 0, key: null as string | null } }))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [mocks.company] }) }) }),
    insert: () => ({ values: () => ({ onConflictDoNothing: async () => {} }) }),
    update: () => ({
      set: (v: { balance: never; monthlyGrantKey: string }) => ({
        where: (cond: never) => ({
          returning: async () => {
            const dialect = new PgDialect()
            expect(dialect.sqlToQuery(cond).sql).toContain("IS DISTINCT FROM")
            if (mocks.sms.key === v.monthlyGrantKey) return []
            mocks.sms.key = v.monthlyGrantKey
            mocks.sms.balance += dialect.sqlToQuery(v.balance).params.at(-1) as number
            return [{ id: 1 }]
          },
        }),
      }),
    }),
  },
}))

import { buildLaunchOfferFromDisplay } from "@/lib/billing/launch-offer"
import { getAllInOfferDisplay,resumeSaasAdminSubscription, startSaasAdminCheckout } from "@/lib/billing/saas-admin"
import { loadPausedSubscriptionPrice, type SubscriptionResumeDeps } from "@/lib/billing/subscription-portal"
import type { SubscriptionCheckoutStripeClient } from "@/lib/billing/subscription-checkout"
import type { CompanyBillingState, SubscriptionStatePatch, SubscriptionStore } from "@/lib/billing/subscription-core"
import { handleSubscriptionWebhookEvent, type SubscriptionWebhookDeps } from "@/lib/billing/subscription-webhook"
import { ensureMonthlySmsGrant } from "@/lib/sms/credits"

const LAUNCH = new Date("2026-12-01T00:00:00Z")
const AFTER = new Date("2027-02-15T00:00:00Z")
const ENV = { STRIPE_PRICE_ALL_IN_MONTHLY: "price_month", STRIPE_PRICE_ALL_IN_MONTHLY_49: "price_month_49" }
const A = { id: 11, slug: "autocare" }
const owner = { role: "OWNER", tenant: A }

const company = (id: number, over: Partial<CompanyBillingState> = {}): CompanyBillingState => ({
  id,
  billingMode: "subscription",
  licensePlan: "FREE",
  stripeCustomerId: `cus_${id}`,
  stripeSubscriptionId: `sub_${id}`,
  subscriptionStatus: "paused",
  subscriptionPriceId: "price_month",
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  continuousSubscriptionStartedAt: null,
  subscriptionCanceledAt: null,
  subscriptionStartedAt: LAUNCH,
  createdAt: LAUNCH,
  ...over,
})

const subscription = (over: Record<string, unknown> = {}) =>
  ({
    id: "sub_11",
    status: "paused",
    customer: "cus_11",
    default_payment_method: null,
    default_source: null,
    cancel_at_period_end: false,
    cancel_at: null,
    metadata: { app: "detailflow", billing_type: "subscription", company_id: "11", license_plan: "ENTERPRISE" },
    items: { data: [{ price: { id: "price_month" }, current_period_end: 1_900_000_000 }] },
    ...over,
  }) as unknown as Stripe.Subscription

function resumeDeps(
  opts: {
    companies?: CompanyBillingState[]
    sub?: Stripe.Subscription
    card?: string | null
    customerCompanyId?: string
    lifetimeLicense?: boolean
  } = {},
) {
  const companies = opts.companies ?? [company(11)]
  const resume = vi.fn(async () => subscription({ status: "active" }))
  const applySubscriptionState = vi.fn()
  const deps = {
    stripe: {
      customers: {
        retrieve: vi.fn(async (id: string) => ({
          id,
          metadata: { company_id: opts.customerCompanyId ?? id.slice(4) },
          invoice_settings: { default_payment_method: opts.card === undefined ? "pm_1" : opts.card },
        })),
      },
      subscriptions: { retrieve: vi.fn(async () => opts.sub ?? subscription()), resume },
    },
    store: {
      getCompany: async (id: number) => companies.find((c) => c.id === id) ?? null,
      hasLifetimeLicense: async () => opts.lifetimeLicense ?? false,
      applySubscriptionState,
    },
    now: () => new Date("2026-12-13T10:00:30Z"),
  }
  return { deps: deps as unknown as SubscriptionResumeDeps, resume, applySubscriptionState }
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(console, "log").mockImplementation(() => {})
})

describe("L89 — offre « Bientôt disponible » sans Price mensuel", () => {
  it.each([
    ["lancement", LAUNCH, "STRIPE_PRICE_ALL_IN_MONTHLY"],
    ["normal", AFTER, "STRIPE_PRICE_ALL_IN_MONTHLY_49"],
  ] as const)("tarif %s : absent → indisponible, présent → disponible", (_label, now, variable) => {
    const c = company(11, { createdAt: now, subscriptionStartedAt: null })
    expect(getAllInOfferDisplay({ ...ENV, [variable]: "" }, c, now).monthlyAvailable).toBe(false)
    expect(getAllInOfferDisplay({ ...ENV, [variable]: "prod_1" }, c, now).monthlyAvailable).toBe(false)
    // Annuel absent : sans effet sur le mensuel.
    expect(getAllInOfferDisplay(ENV, c, now)).toMatchObject({ monthlyAvailable: true, yearlyAvailable: false })
  })
})

describe("L89 — fenêtre « offre de lancement » sans Price mensuel", () => {
  it("absent : aucune fenêtre ; présent : fenêtre affichée", () => {
    const c = company(11, { createdAt: LAUNCH, subscriptionStartedAt: null })
    const sans = getAllInOfferDisplay({ ...ENV, STRIPE_PRICE_ALL_IN_MONTHLY: "" }, c, LAUNCH)
    expect(buildLaunchOfferFromDisplay(sans)).toBeNull()
    expect(buildLaunchOfferFromDisplay(getAllInOfferDisplay(ENV, c, LAUNCH))).not.toBeNull()
  })
})

describe("L89 — reprise d'un abonnement en pause", () => {
  it("OWNER + pause + carte : un seul appel resume avec clé d'idempotence, aucune écriture de licence", async () => {
    const { deps, resume, applySubscriptionState } = resumeDeps()
    await resumeSaasAdminSubscription({ member: owner }, deps)
    expect(resume).toHaveBeenCalledTimes(1)
    expect(resume).toHaveBeenCalledWith(
      "sub_11",
      { billing_cycle_anchor: "now", expand: ["latest_invoice"] },
      { idempotencyKey: expect.stringMatching(/^detailflow-resume-sub_11-pm_1-\d+$/) },
    )
    expect(applySubscriptionState).not.toHaveBeenCalled()
  })

  it("carte portée par l'abonnement seulement : acceptée", async () => {
    const { deps, resume } = resumeDeps({ card: null, sub: subscription({ default_payment_method: "pm_sub" }) })
    await resumeSaasAdminSubscription({ member: owner }, deps)
    expect(resume).toHaveBeenCalledTimes(1)
  })

  it("paiement refusé (toujours en pause) : erreur, pas de faux succès", async () => {
    const { deps, resume } = resumeDeps()
    resume.mockResolvedValueOnce(subscription())
    await expect(resumeSaasAdminSubscription({ member: owner }, deps)).rejects.toThrow(/paiement n'a pas abouti/)
  })

  const openInvoice = { id: "in_1", status: "open", hosted_invoice_url: "https://invoice.test/in_1" }

  it("facture de reprise déjà ouverte : renvoi vers la facture, jamais de second resume", async () => {
    const { deps, resume } = resumeDeps({ sub: subscription({ latest_invoice: openInvoice }) })
    await expect(resumeSaasAdminSubscription({ member: owner }, deps)).resolves.toEqual({
      invoiceUrl: openInvoice.hosted_invoice_url,
    })
    expect(resume).not.toHaveBeenCalled()
  })

  it("facture ouverte sans page de paiement : refus, jamais de second resume", async () => {
    const { deps, resume } = resumeDeps({ sub: subscription({ latest_invoice: { id: "in_1", status: "open" } }) })
    await expect(resumeSaasAdminSubscription({ member: owner }, deps)).rejects.toThrow(/facture est en attente/)
    expect(resume).not.toHaveBeenCalled()
  })

  it.each(["paused", "past_due"])("paiement à confirmer (%s) : renvoi vers la facture, pas de succès", async (status) => {
    const { deps, resume } = resumeDeps()
    resume.mockResolvedValueOnce(subscription({ status, latest_invoice: openInvoice }))
    await expect(resumeSaasAdminSubscription({ member: owner }, deps)).resolves.toEqual({
      invoiceUrl: openInvoice.hosted_invoice_url,
    })
  })

  it("montant et périodicité lus sur le Price de l'abonnement ; illisible ou étranger → null", async () => {
    const price = { unit_amount: 39_000, recurring: { interval: "year" } }
    const { deps } = resumeDeps({ sub: subscription({ items: { data: [{ price }] } }) })
    await expect(loadPausedSubscriptionPrice(company(11), () => deps.stripe)).resolves.toEqual({
      amountCents: 39_000,
      interval: "year",
    })
    await expect(loadPausedSubscriptionPrice(company(22), () => deps.stripe)).resolves.toBeNull()
    await expect(
      loadPausedSubscriptionPrice(company(11), () => {
        throw new Error("Stripe indisponible")
      }),
    ).resolves.toBeNull()
  })

  it.each([
    ["résiliation en fin de période", { sub: subscription({ cancel_at_period_end: true }) }, /résiliation est programmée/],
    ["résiliation datée", { sub: subscription({ cancel_at: 1_900_000_000 }) }, /résiliation est programmée/],
    ["sans carte", { card: null }, /moyen de paiement/],
    ["statut Stripe actif", { sub: subscription({ status: "active" }) }, /pas en pause/],
    ["Lifetime", { companies: [company(11, { billingMode: "lifetime" })] }, /Lifetime/],
    ["licence Lifetime allouée", { lifetimeLicense: true }, /Lifetime/],
    ["sans abonnement", { companies: [company(11, { stripeSubscriptionId: null })] }, /pas en pause/],
    ["tenant B : Customer étranger", { customerCompanyId: "22" }, /ne correspond pas/],
    ["tenant B : abonnement étranger", { sub: subscription({ customer: "cus_22" }) }, /ne correspond pas/],
  ])("refus : %s", async (_label, opts, message) => {
    const { deps, resume } = resumeDeps(opts)
    await expect(resumeSaasAdminSubscription({ member: owner }, deps)).rejects.toThrow(message)
    expect(resume).not.toHaveBeenCalled()
  })

  it("non-OWNER refusé avant tout appel", async () => {
    const { deps, resume } = resumeDeps()
    await expect(resumeSaasAdminSubscription({ member: { role: "ADMIN", tenant: A } }, deps)).rejects.toMatchObject({
      code: "NOT_OWNER",
    })
    expect(resume).not.toHaveBeenCalled()
  })

  it("webhook : paused → active rend les droits, même événement deux fois → un seul effet", async () => {
    const patches: SubscriptionStatePatch[] = []
    const processed = new Set<string>()
    const store = {
      isEventProcessed: async (id: string) => processed.has(id),
      markEventProcessed: async (id: string) => void processed.add(id),
      findCompanyBySubscriptionId: async () => company(11),
      applySubscriptionState: async (_c: number, _s: string, patch: SubscriptionStatePatch) => patches.push(patch) > 0,
    } as unknown as SubscriptionStore
    const deps = {
      stripe: { subscriptions: { retrieve: async () => subscription({ status: "active" }) } },
      store,
      env: ENV,
    } as unknown as SubscriptionWebhookDeps
    const event = {
      id: "evt_resume",
      type: "customer.subscription.updated",
      created: 1,
      data: { object: subscription() },
    } as unknown as Stripe.Event
    await handleSubscriptionWebhookEvent(event, deps)
    const again = await handleSubscriptionWebhookEvent(event, deps)
    expect(again.body).toMatchObject({ duplicate: true })
    expect(patches).toHaveLength(1)
    expect(patches[0]).toMatchObject({ licensePlan: "ENTERPRISE", subscriptionStatus: "active" })
  })
})

describe("L89 — retour à Essentiel puis réabonnement", () => {
  const checkout = (over: Partial<CompanyBillingState>, lifetime = false) => {
    const create = vi.fn(async (_params: Stripe.Checkout.SessionCreateParams) => ({ id: "cs_1", url: "https://c.test" }))
    const stripe = {
      prices: {
        retrieve: async (id: string) => ({
          id,
          active: true,
          type: "recurring",
          currency: "eur",
          unit_amount: 3900,
          recurring: { interval: "month", interval_count: 1 },
          product: { id: "prod", active: true },
        }),
      },
      customers: { retrieve: async (id: string) => ({ id, metadata: { company_id: "11" } }) },
      checkout: { sessions: { list: async () => ({ data: [] }), expire: vi.fn(), create } },
    } as unknown as SubscriptionCheckoutStripeClient
    const current = company(11, { stripeSubscriptionId: null, subscriptionStatus: "canceled", billingMode: "free", ...over })
    const store = { getCompany: async () => current, hasLifetimeLicense: async () => lifetime } as unknown as SubscriptionStore
    const run = () =>
      startSaasAdminCheckout(
        { member: owner, plan: "ENTERPRISE", origin: "https://p.test" },
        { stripe, store, env: ENV, now: () => LAUNCH },
      )
    return { run, create, current }
  }

  it("pas de second essai", async () => {
    const { run, create } = checkout({})
    await run()
    expect(create.mock.calls[0][0].subscription_data).not.toHaveProperty("trial_period_days")
  })

  it("Lifetime : souscription refusée, droits intacts", async () => {
    const { run, create, current } = checkout({ billingMode: "lifetime", licensePlan: "BUSINESS" })
    await expect(run()).rejects.toMatchObject({ code: "LIFETIME_TENANT" })
    expect(create).not.toHaveBeenCalled()
    expect(current).toMatchObject({ billingMode: "lifetime", licensePlan: "BUSINESS" })
  })
})

describe("L89 — SMS au passage gratuit → payant et retour", () => {
  const grant = (licensePlan: string, billingMode: string) => {
    mocks.company = { plan: licensePlan, billingMode, timezone: "Europe/Paris" }
    return ensureMonthlySmsGrant(11, LAUNCH)
  }

  it("essai : 30 une fois ; retour gratuit puis payant le même mois : ni second crédit ni reprise", async () => {
    mocks.sms = { balance: 0, key: null }
    expect(await grant("FREE", "free")).toBe(false)
    expect(await grant("ENTERPRISE", "subscription")).toBe(true)
    expect(await grant("FREE", "free")).toBe(false)
    expect(await grant("ENTERPRISE", "subscription")).toBe(false)
    expect(mocks.sms.balance).toBe(30)
  })

  it("Lifetime : 0", async () => {
    mocks.sms = { balance: 0, key: null }
    expect(await grant("BUSINESS", "lifetime")).toBe(false)
    expect(mocks.sms.balance).toBe(0)
  })
})
