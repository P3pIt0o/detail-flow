import type Stripe from "stripe"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { LOYALTY_COUPONS } from "@/lib/billing/loyalty-coupons"
import { SubscriptionError, buildSubscriptionStatePatch } from "@/lib/billing/subscription-core"
import { createSubscriptionPortalSession } from "@/lib/billing/subscription-portal"
import { handleSubscriptionWebhookEvent } from "@/lib/billing/subscription-webhook"
import { ALL_IN_FEATURES, PLAN_MATRIX } from "@/lib/licensing/registry"
import { ALL_IN_PLAN } from "@/lib/pricing/plans"

const ENV: Record<string, string> = {
  STRIPE_PRICE_INDEPENDANT_MONTHLY: "price_pro",
  STRIPE_PRICE_PERFORMANCE_MONTHLY: "price_business",
  STRIPE_PRICE_EQUIPE_MONTHLY: "price_equipe",
  STRIPE_PRICE_ALL_IN_MONTHLY: "price_allin_m",
  STRIPE_PRICE_ALL_IN_YEARLY: "price_allin_y",
  ...Object.fromEntries(LOYALTY_COUPONS.map((c) => [c.envName, c.couponId])),
}
const unix = (iso: string) => Math.floor(new Date(iso).getTime() / 1000)

function sub(priceId: string): Stripe.Subscription {
  return {
    id: "sub_1",
    status: "active",
    customer: "cus_7",
    cancel_at_period_end: false,
    ended_at: null,
    canceled_at: null,
    metadata: { app: "detailflow", billing_type: "subscription", company_id: "7", license_plan: "ENTERPRISE" },
    items: { data: [{ price: { id: priceId }, current_period_end: unix("2026-11-01T00:00:00Z") }] },
  } as unknown as Stripe.Subscription
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

describe("L88 — liste blanche des Prices", () => {
  it("Price Équipe refusé même avec la variable renseignée", () => {
    expect(() => buildSubscriptionStatePatch(sub("price_equipe"), ENV)).toThrowError(
      expect.objectContaining({ code: "UNKNOWN_PRICE" }),
    )
  })
  it("Price Équipe déjà lié : unpaid → FREE, retour active → droits, avec alerte", () => {
    const unpaid = { ...sub("price_equipe"), status: "unpaid" } as Stripe.Subscription
    expect(buildSubscriptionStatePatch(unpaid, ENV, new Date(), "price_equipe").licensePlan).toBe("FREE")
    expect(buildSubscriptionStatePatch(sub("price_equipe"), ENV, new Date(), "price_equipe").licensePlan).toBe("ENTERPRISE")
    expect(console.warn).toHaveBeenCalledTimes(2)
  })
  it("entreprise liée à un autre Price : bascule vers Équipe refusée", () => {
    expect(() => buildSubscriptionStatePatch(sub("price_equipe"), ENV, new Date(), "price_allin_m")).toThrow(SubscriptionError)
  })
  it("Price inconnu refusé", () => {
    expect(() => buildSubscriptionStatePatch(sub("price_x"), ENV)).toThrow(SubscriptionError)
  })
  it("Prices ALL_IN → droits", () => {
    for (const id of ["price_allin_m", "price_allin_y"]) {
      expect(buildSubscriptionStatePatch(sub(id), ENV).licensePlan).toBe("ENTERPRISE")
    }
  })
  it("PRO/BUSINESS historiques → droits conservés + alerte", () => {
    expect(buildSubscriptionStatePatch(sub("price_pro"), ENV).licensePlan).toBe("PRO")
    expect(buildSubscriptionStatePatch(sub("price_business"), ENV).licensePlan).toBe("BUSINESS")
    expect(console.warn).toHaveBeenCalledTimes(2)
  })
})

describe("L88 — portail", () => {
  const store = {
    getCompany: async (id: number) => (id === 7 ? ({ id: 7, stripeCustomerId: "cus_7" } as never) : null),
  }
  function stripe(config: unknown, customerCompany = "7") {
    return {
      customers: { retrieve: vi.fn(async () => ({ id: "cus_7", metadata: { company_id: customerCompany } })), create: vi.fn() },
      billingPortal: {
        configurations: { retrieve: vi.fn(async () => config) },
        sessions: { create: vi.fn(async () => ({ url: "https://billing.stripe.test/p" })) },
      },
    }
  }
  const features = {
    subscription_update: { enabled: false },
    subscription_cancel: { enabled: true, mode: "at_period_end" },
    payment_method_update: { enabled: true },
    invoice_history: { enabled: true },
  }
  const good = { active: true, features }
  const run = (s: ReturnType<typeof stripe>, env: Record<string, string> | undefined, role = "OWNER") =>
    createSubscriptionPortalSession(
      { companyId: 7, role, returnUrl: "https://x.test/b" },
      { stripe: s as never, store, env: env ?? {} },
    )
  const ENVP = { STRIPE_BILLING_PORTAL_CONFIGURATION_ID: "bpc_1" }

  it("configuration conforme → session avec la configuration imposée", async () => {
    const s = stripe(good)
    expect((await run(s, ENVP)).url).toContain("billing.stripe.test")
    expect(s.billingPortal.sessions.create).toHaveBeenCalledWith(expect.objectContaining({ configuration: "bpc_1" }))
  })
  it("sans variable / inactive / changement de formule autorisé → refus", async () => {
    await expect(run(stripe(good), undefined)).rejects.toBeInstanceOf(SubscriptionError)
    await expect(run(stripe({ ...good, active: false }), ENVP)).rejects.toBeInstanceOf(SubscriptionError)
    const open = { active: true, features: { subscription_update: { enabled: true } } }
    const s = stripe(open)
    await expect(run(s, ENVP)).rejects.toBeInstanceOf(SubscriptionError)
    expect(s.billingPortal.sessions.create).not.toHaveBeenCalled()
  })
  it.each([
    ["changement de formule autorisé", { subscription_update: { enabled: true } }],
    ["sans résiliation",{ subscription_cancel: { enabled: false, mode: "at_period_end" } }],
    ["résiliation immédiate", { subscription_cancel: { enabled: true, mode: "immediately" } }],
    ["sans changement de carte", { payment_method_update: { enabled: false } }],
    ["sans factures", { invoice_history: { enabled: false } }],
  ])("configuration %s → refus, message neutre avec contact", async (_label, patch) => {
    const s = stripe({ active: true, features: { ...features, ...patch } })
    await expect(run(s, ENVP)).rejects.toThrow(/contact@detailflow\.fr/)
    expect(s.billingPortal.sessions.create).not.toHaveBeenCalled()
  })
  it("non-OWNER et Customer d'un autre tenant refusés", async () => {
    await expect(run(stripe(good), ENVP, "ADMIN")).rejects.toBeInstanceOf(SubscriptionError)
    const s = stripe(good, "8")
    await expect(run(s, ENVP)).rejects.toBeDefined()
    expect(s.billingPortal.sessions.create).not.toHaveBeenCalled()
  })
})

describe("L88 — facture de prorata et webhook", () => {
  const company = {
    id: 7,
    stripeCustomerId: "cus_7",
    stripeSubscriptionId: "sub_1",
    subscriptionPriceId: "price_allin_m",
    continuousSubscriptionStartedAt: new Date("2025-01-01T00:00:00Z"), // palier > 0 en 2026
  }
  function inv(reason: string, status = "draft") {
    return {
      id: "in_1",
      customer: "cus_7",
      status,
      auto_advance: true,
      billing_reason: reason,
      discounts: [],
      period_end: unix("2026-10-01T00:00:00Z"),
      lines: { data: [{ period: { start: unix("2026-10-01T00:00:00Z") } }] },
      parent: { subscription_details: { subscription: "sub_1", metadata: { app: "detailflow", company_id: "7" } } },
    } as unknown as Stripe.Invoice
  }
  function deps(invoice: Stripe.Invoice) {
    const seen = new Set<string>()
    const stripe = {
      subscriptions: { retrieve: vi.fn(async () => sub("price_allin_m")), cancel: vi.fn() },
      invoices: { retrieve: vi.fn(async () => invoice), update: vi.fn(async () => invoice) },
      coupons: { retrieve: vi.fn() },
    }
    const store = {
      getCompany: async () => company,
      findCompanyBySubscriptionId: async () => company,
      hasLifetimeLicense: async () => false,
      isEventProcessed: async (id: string) => seen.has(id),
      markEventProcessed: async (id: string) => void seen.add(id),
      applySubscriptionState: vi.fn(async () => true),
      startContinuousSubscriptionIfNull: vi.fn(async () => true),
      setStripeCustomerIdIfNull: async () => "cus_7",
    }
    return { stripe, store, env: ENV } as never as Parameters<typeof handleSubscriptionWebhookEvent>[1] & {
      stripe: typeof stripe
      store: typeof store
    }
  }
  const evt = (id: string, invoice: Stripe.Invoice) =>
    ({ id, type: "invoice.created", created: unix("2026-10-01T01:00:00Z"), data: { object: invoice } }) as unknown as Stripe.Event

  for (const reason of ["subscription_cycle", "subscription_update"]) {
    it(`${reason} en brouillon : coupon du palier appliqué`, async () => {
      const d = deps(inv(reason))
      d.stripe.coupons.retrieve.mockImplementation((async (id: string) => {
        const spec = LOYALTY_COUPONS.find((c) => c.couponId === id)!
        const metadata = { app: "detailflow", kind: "loyalty", discount_bps: String(spec.discountBps) }
        return { id, valid: true, percent_off: spec.percentOff, duration: "forever", metadata }
      }) as never)
      d.stripe.invoices.update.mockImplementation((async (_id: string, params: { discounts?: unknown[] }) => ({
        ...inv(reason),
        auto_advance: true,
        discounts: (params.discounts as { coupon: string }[] | undefined)?.map((d) => ({ source: { coupon: d.coupon } })) ?? [],
      })) as never)
      const res = await handleSubscriptionWebhookEvent(evt("e2", inv(reason)), d)
      expect(res.body).toMatchObject({ loyalty: "applied" })
      expect(d.stripe.invoices.update).toHaveBeenLastCalledWith(
        "in_1",
        expect.objectContaining({ discounts: [{ coupon: (res.body as { couponId: string }).couponId }] }),
        expect.anything(),
      )
    })
  }
  it("subscription_update déjà finalisée → 200 sans coupon ni modification", async () => {
    const d = deps(inv("subscription_update", "open"))
    const res = await handleSubscriptionWebhookEvent(evt("e1", inv("subscription_update", "open")), d)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ loyalty: "none", reason: "subscription_update" })
    expect(d.stripe.coupons.retrieve).not.toHaveBeenCalled()
    expect(d.stripe.invoices.update).not.toHaveBeenCalled()
  })
  it("abonné Équipe déjà lié : unpaid synchronisé en FREE par le webhook", async () => {
    const d = deps(inv("subscription_cycle"))
    const unpaid = { ...sub("price_equipe"), status: "unpaid" } as Stripe.Subscription
    d.stripe.subscriptions.retrieve.mockResolvedValue(unpaid)
    d.store.findCompanyBySubscriptionId = (async () => ({ ...company, subscriptionPriceId: "price_equipe" })) as never
    const e = { id: "e6", type: "customer.subscription.updated", created: 1, data: { object: unpaid } } as unknown as Stripe.Event
    await handleSubscriptionWebhookEvent(e, d)
    expect(d.store.applySubscriptionState).toHaveBeenCalledWith(7, "sub_1", expect.objectContaining({ licensePlan: "FREE" }))
  })
  it("palier 0 : aucune remise", async () => {
    const d = deps(inv("subscription_cycle"))
    const recent = { ...company, continuousSubscriptionStartedAt: new Date("2026-09-15T00:00:00Z") }
    d.store.findCompanyBySubscriptionId = (async () => recent) as never
    const res = await handleSubscriptionWebhookEvent(evt("e5", inv("subscription_cycle")), d)
    expect(res.body).toMatchObject({ loyalty: "none", discountBps: 0 })
    expect(d.stripe.invoices.update).not.toHaveBeenCalled()
  })
  it("événement rejoué sans double effet ; Price Équipe rejeté en 200", async () => {
    const d = deps(inv("subscription_cycle"))
    const s = (d as never as { stripe: { subscriptions: { retrieve: ReturnType<typeof vi.fn> } } }).stripe
    s.subscriptions.retrieve.mockResolvedValue(sub("price_equipe"))
    const e = { id: "e3", type: "customer.subscription.updated", created: 1, data: { object: sub("price_equipe") } } as unknown as Stripe.Event
    const first = await handleSubscriptionWebhookEvent(e, d)
    expect(first.body).toMatchObject({ rejected: "UNKNOWN_PRICE" })
    s.subscriptions.retrieve.mockResolvedValue(sub("price_allin_m"))
    const e2 = { ...e, id: "e4" } as Stripe.Event
    await handleSubscriptionWebhookEvent(e2, d)
    const again = await handleSubscriptionWebhookEvent(e2, d)
    expect(again.body).toMatchObject({ duplicate: true })
    const store = (d as never as { store: { applySubscriptionState: ReturnType<typeof vi.fn> } }).store
    expect(store.applySubscriptionState).toHaveBeenCalledTimes(1)
  })
})

describe("L88 — invariants d'affichage", () => {
  it("inclus ⊂ droits ALL_IN", () => {
    const included: readonly string[] = ALL_IN_PLAN.includedFeatures
    for (const f of included) expect(ALL_IN_FEATURES as readonly string[]).toContain(f)
    expect(included.length).toBeGreaterThan(0)
  })
  it("FREE n'a pas les droits ALL_IN", () => {
    expect(PLAN_MATRIX.FREE.features.e_invoicing).toBeFalsy()
    expect(PLAN_MATRIX.ENTERPRISE.features.e_invoicing).toBeTruthy()
  })
})
