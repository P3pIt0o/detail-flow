import { readFileSync } from "node:fs"
import { join } from "node:path"
import type Stripe from "stripe"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  BillingConfigError,
  assertBillingPricesConfigured,
  isAllInYearlyConfigured,
  resolveAllInPriceId,
  resolvePlanForStripePriceId,
} from "@/lib/billing/config"
import {
  buildSubscriptionStatePatch,
  getInvoiceLoyaltyDiscountBps,
  isYearlySubscriptionInvoice,
  type CompanyBillingState,
  type SubscriptionStore,
} from "@/lib/billing/subscription-core"
import type { SubscriptionCheckoutStripeClient } from "@/lib/billing/subscription-checkout"
import { handleSubscriptionWebhookEvent, type SubscriptionWebhookDeps } from "@/lib/billing/subscription-webhook"
import {
  describeCurrentSaasPlanName,
  getAllInOfferDisplay,
  isLegacyPriceSubscriber,
  parseSaasAdminCheckoutInterval,
  startSaasAdminCheckout,
} from "@/lib/billing/saas-admin"
import {
  OFFER_CHANGE_EMAIL,
  buildOfferChangeEmailHtml,
  runOfferChangeEmail,
  selectOfferChangeRecipients,
  type OfferChangeCandidate,
} from "@/lib/email/offer-change"

/* ------------------------------ Stripe simulé ------------------------------ */

const ENV = {
  STRIPE_PRICE_INDEPENDANT_MONTHLY: "price_pro_legacy",
  STRIPE_PRICE_PERFORMANCE_MONTHLY: "price_business_legacy",
  STRIPE_PRICE_EQUIPE_MONTHLY: "price_enterprise_legacy",
  STRIPE_PRICE_ALL_IN_MONTHLY: "price_all_in_month",
  STRIPE_PRICE_ALL_IN_YEARLY: "price_all_in_year",
}
const ALL_IN_META = { app: "detailflow", billing_type: "subscription", license_plan: "ENTERPRISE", offer: "all_in" }

function allInPrice(interval: "month" | "year", over: Record<string, unknown> = {}): Stripe.Price {
  const id = interval === "month" ? ENV.STRIPE_PRICE_ALL_IN_MONTHLY : ENV.STRIPE_PRICE_ALL_IN_YEARLY
  return {
    id,
    object: "price",
    active: true,
    type: "recurring",
    currency: "eur",
    unit_amount: interval === "month" ? 3900 : 39000,
    lookup_key: interval === "month" ? "detailflow_all_in_monthly" : "detailflow_all_in_yearly",
    recurring: { interval, interval_count: 1 },
    metadata: { ...ALL_IN_META, billing_interval: interval },
    product: { id: "prod_all_in", object: "product", active: true, metadata: ALL_IN_META },
    ...over,
  } as unknown as Stripe.Price
}

const A = { id: 11, slug: "autocare" }
const B = { id: 22, slug: "detailflow" }
const owner = (tenant = A) => ({ role: "OWNER", tenant })
const ORIGIN = "https://preview.test"

function company(id: number, over: Partial<CompanyBillingState> = {}): CompanyBillingState {
  return {
    id,
    billingMode: "free",
    licensePlan: "FREE",
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    subscriptionStatus: null,
    subscriptionPriceId: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    continuousSubscriptionStartedAt: null,
    subscriptionCanceledAt: null,
    subscriptionStartedAt: null,
    ...over,
  }
}

function memoryStore(initial: CompanyBillingState[]) {
  const companies = new Map(initial.map((c) => [c.id, { ...c }]))
  const reads: number[] = []
  const processed = new Set<string>()
  const store = {
    async getCompany(id: number) {
      reads.push(id)
      const c = companies.get(id)
      return c ? { ...c } : null
    },
    async findCompanyBySubscriptionId(subId: string) {
      return [...companies.values()].find((c) => c.stripeSubscriptionId === subId) ?? null
    },
    async hasLifetimeLicense() {
      return false
    },
    async setStripeCustomerIdIfNull(id: number, customerId: string) {
      const c = companies.get(id)
      if (!c) return null
      c.stripeCustomerId ??= customerId
      return c.stripeCustomerId
    },
    async isEventProcessed(id: string) {
      return processed.has(id)
    },
    async markEventProcessed(id: string) {
      processed.add(id)
    },
  } as unknown as SubscriptionStore
  return { store, reads }
}

function checkoutStripe(
  price: (id: string) => Stripe.Price,
  opts: { customerCompanyId?: string; open?: Stripe.Checkout.Session[] } = {},
) {
  const created: Array<{ params: Stripe.Checkout.SessionCreateParams; key?: string }> = []
  const raw = {
    prices: { retrieve: vi.fn(async (id: string) => price(id)) },
    customers: {
      create: vi.fn(async () => ({ id: `cus_${opts.customerCompanyId ?? A.id}` })),
      retrieve: vi.fn(async (id: string) => ({ id, metadata: { company_id: opts.customerCompanyId ?? String(A.id) } })),
    },
    checkout: {
      sessions: {
        list: vi.fn(async () => ({ data: opts.open ?? [] })),
        expire: vi.fn(async () => ({})),
        create: vi.fn(async (params: Stripe.Checkout.SessionCreateParams, o?: { idempotencyKey?: string }) => {
          created.push({ params, key: o?.idempotencyKey })
          return { id: "cs_new", url: "https://checkout.stripe.test/cs_new" }
        }),
      },
    },
  }
  return { stripe: raw as unknown as SubscriptionCheckoutStripeClient, raw, created }
}

const byId = (id: string) => (id === ENV.STRIPE_PRICE_ALL_IN_YEARLY ? allInPrice("year") : allInPrice("month"))

beforeEach(() => {
  // L138 : période de lancement (les prix après la bascule sont testés dans l138-lancement.test.ts).
  vi.useFakeTimers({ now: new Date("2026-12-01T12:00:00Z"), toFake: ["Date"] })
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(console, "log").mockImplementation(() => {})
})

/* -------------------------------- Checkout -------------------------------- */

describe("L112 — Checkout de l'offre unique (Stripe simulé)", () => {
  it("nouvel abonné mensuel : Price 39 €, essai 30 jours, intervalle dans les métadonnées et la clé d'idempotence", async () => {
    const { store } = memoryStore([company(A.id)])
    const { stripe, created, raw } = checkoutStripe(byId)
    const res = await startSaasAdminCheckout({ member: owner(), plan: "ENTERPRISE", origin: ORIGIN }, { stripe, store, env: ENV })
    expect(res.url).toContain("checkout.stripe.test")
    expect(raw.prices.retrieve).toHaveBeenCalledWith("price_all_in_month", { expand: ["product"] })
    expect(created).toHaveLength(1)
    const { params, key } = created[0]
    expect(params.line_items).toEqual([{ price: "price_all_in_month", quantity: 1 }])
    expect(params.metadata).toMatchObject({ company_id: String(A.id), license_plan: "ENTERPRISE", billing_interval: "month" })
    expect(params.subscription_data).toMatchObject({ trial_period_days: 30, metadata: { billing_interval: "month" } })
    expect(key).toMatch(/^detailflow-subscription-checkout-11-ENTERPRISE-month-price_all_in_month-\d+$/)
  })

  it("nouvel abonné annuel : Price 390 €, intervalle « year », essai 30 jours comme le mensuel", async () => {
    const { store } = memoryStore([company(A.id)])
    const { stripe, created } = checkoutStripe(byId)
    await startSaasAdminCheckout({ member: owner(), plan: "ENTERPRISE", interval: "year", origin: ORIGIN }, { stripe, store, env: ENV })
    expect(created[0].params.line_items).toEqual([{ price: "price_all_in_year", quantity: 1 }])
    expect(created[0].params.metadata).toMatchObject({ billing_interval: "year" })
    expect(created[0].params.subscription_data).toMatchObject({ trial_period_days: 30 })
    expect(created[0].key).toMatch(/-ENTERPRISE-year-price_all_in_year-\d+$/)
  })

  it.each([
    ["mauvais montant", { unit_amount: 3900 }],
    ["mauvaise devise", { currency: "usd" }],
    ["mauvais intervalle", { recurring: { interval: "month", interval_count: 1 } }],
    ["mauvais interval_count", { recurring: { interval: "year", interval_count: 2 } }],
    ["Price non récurrent", { type: "one_time", recurring: null }],
    ["Price inactif", { active: false }],
    ["Product inactif", { product: { id: "prod_x", object: "product", active: false } }],
    ["Product supprimé", { product: { id: "prod_x", object: "product", deleted: true } }],
    ["Product non chargé", { product: "prod_x" }],
  ])("Price annuel refusé : %s (aucune session créée)", async (_label, over) => {
    const { store } = memoryStore([company(A.id)])
    const { stripe, raw } = checkoutStripe(() => allInPrice("year", over))
    await expect(
      startSaasAdminCheckout({ member: owner(), plan: "ENTERPRISE", interval: "year", origin: ORIGIN }, { stripe, store, env: ENV }),
    ).rejects.toMatchObject({ code: "PRICE_INVALID" })
    expect(raw.checkout.sessions.create).not.toHaveBeenCalled()
  })

  it.each(["month", "year"] as const)("D11 — Price créé à la main (%s), sans lookup_key ni métadonnées : accepté", async (interval) => {
    const { store } = memoryStore([company(A.id)])
    const bare = allInPrice(interval, { lookup_key: null, metadata: {}, product: { id: "prod_manual", object: "product", active: true, metadata: {} } })
    const { stripe, created } = checkoutStripe(() => bare)
    await startSaasAdminCheckout({ member: owner(), plan: "ENTERPRISE", interval, origin: ORIGIN }, { stripe, store, env: ENV })
    expect(created[0].params.line_items).toEqual([{ price: bare.id, quantity: 1 }])
  })

  it("variable annuelle absente : offre annuelle masquée et refusée AVANT tout appel Stripe", async () => {
    const env = { ...ENV, STRIPE_PRICE_ALL_IN_YEARLY: "" }
    expect(isAllInYearlyConfigured(env)).toBe(false)
    expect(getAllInOfferDisplay(env).yearlyAvailable).toBe(false)
    expect(getAllInOfferDisplay(ENV).yearlyAvailable).toBe(true)
    const { store, reads } = memoryStore([company(A.id)])
    const { stripe, raw } = checkoutStripe(byId)
    await expect(
      startSaasAdminCheckout({ member: owner(), plan: "ENTERPRISE", interval: "year", origin: ORIGIN }, { stripe, store, env }),
    ).rejects.toMatchObject({ code: "CONFIG", message: "L'offre annuelle n'est pas disponible pour le moment." })
    expect(raw.prices.retrieve).not.toHaveBeenCalled()
    expect(reads).toHaveLength(0)
  })

  it("variable mensuelle absente : erreur claire, aucun repli sur un ancien prix", async () => {
    const env = { ...ENV, STRIPE_PRICE_ALL_IN_MONTHLY: "" }
    const { store } = memoryStore([company(A.id)])
    const { stripe, raw } = checkoutStripe(byId)
    await expect(
      startSaasAdminCheckout({ member: owner(), plan: "ENTERPRISE", origin: ORIGIN }, { stripe, store, env }),
    ).rejects.toMatchObject({ code: "CONFIG", message: expect.stringContaining("STRIPE_PRICE_ALL_IN_MONTHLY") })
    expect(raw.prices.retrieve).not.toHaveBeenCalled()
    expect(() => resolveAllInPriceId("month", env)).toThrow(BillingConfigError)
    expect(() => resolveAllInPriceId("month", { ...ENV, STRIPE_PRICE_ALL_IN_MONTHLY: "prod_123" })).toThrow(/price_/)
  })

  it.each(["PRO", "BUSINESS", "FREE", "FOUNDER", "pro", "", null, undefined, { plan: "ENTERPRISE" }])(
    "nouvel achat d'une ancienne formule ou valeur invalide (%s) refusé avant tout appel Stripe",
    async (plan) => {
      const { store, reads } = memoryStore([company(A.id)])
      const { stripe, raw } = checkoutStripe(byId)
      await expect(
        startSaasAdminCheckout({ member: owner(), plan, origin: ORIGIN }, { stripe, store, env: ENV }),
      ).rejects.toMatchObject({ code: "PLAN_NOT_SUBSCRIBABLE" })
      expect(raw.prices.retrieve).not.toHaveBeenCalled()
      expect(reads).toHaveLength(0)
    },
  )

  it.each(["week", "YEAR", 12, { interval: "year" }])("périodicité invalide (%s) refusée", (interval) => {
    expect(() => parseSaasAdminCheckoutInterval(interval, ENV)).toThrow(/périodicité/)
  })

  it("ancienne grille : l'annuel n'existe pas", () => {
    expect(() => parseSaasAdminCheckoutInterval("year", ENV, false)).toThrow(/périodicité/)
  })

  it("mensuel → annuel → mensuel dans la même minute : la clé change, jamais l'URL d'une session expirée", async () => {
    const openYearly = {
      id: "cs_open_year",
      url: "https://checkout.stripe.test/cs_open_year",
      mode: "subscription",
      metadata: { app: "detailflow", billing_type: "subscription", company_id: String(A.id), license_plan: "ENTERPRISE", trial_eligible: "true", billing_interval: "year" },
    } as unknown as Stripe.Checkout.Session
    const now = () => new Date("2026-12-01T10:00:10Z")
    const first = checkoutStripe(byId)
    await startSaasAdminCheckout(
      { member: owner(), plan: "ENTERPRISE", origin: ORIGIN },
      { stripe: first.stripe, store: memoryStore([company(A.id)]).store, env: ENV, now },
    )
    const back = checkoutStripe(byId, { open: [openYearly] })
    await startSaasAdminCheckout(
      { member: owner(), plan: "ENTERPRISE", origin: ORIGIN },
      { stripe: back.stripe, store: memoryStore([company(A.id)]).store, env: ENV, now },
    )
    expect(back.raw.checkout.sessions.expire).toHaveBeenCalledWith("cs_open_year")
    expect(back.created[0].key).not.toBe(first.created[0].key)
    expect(back.created[0].key).toContain("cs_open_year")
  })

  it("session ouverte mensuelle NON réutilisée pour l'annuel (expirée), réutilisée pour le mensuel", async () => {
    const openMonthly = {
      id: "cs_open_month",
      url: "https://checkout.stripe.test/cs_open_month",
      mode: "subscription",
      metadata: { app: "detailflow", billing_type: "subscription", company_id: String(A.id), license_plan: "ENTERPRISE", trial_eligible: "true", billing_interval: "month", price_id: "price_all_in_month" },
    } as unknown as Stripe.Checkout.Session

    const yearly = memoryStore([company(A.id)])
    const s1 = checkoutStripe(byId, { open: [openMonthly] })
    const r1 = await startSaasAdminCheckout(
      { member: owner(), plan: "ENTERPRISE", interval: "year", origin: ORIGIN },
      { stripe: s1.stripe, store: yearly.store, env: ENV },
    )
    expect(s1.raw.checkout.sessions.expire).toHaveBeenCalledWith("cs_open_month")
    expect(r1.url).toBe("https://checkout.stripe.test/cs_new")

    const monthly = memoryStore([company(A.id)])
    const s2 = checkoutStripe(byId, { open: [openMonthly] })
    const r2 = await startSaasAdminCheckout(
      { member: owner(), plan: "ENTERPRISE", interval: "month", origin: ORIGIN },
      { stripe: s2.stripe, store: monthly.store, env: ENV },
    )
    expect(r2.url).toBe("https://checkout.stripe.test/cs_open_month")
    expect(s2.raw.checkout.sessions.create).not.toHaveBeenCalled()
  })

  it("tenant A ne peut pas utiliser le Customer Stripe du tenant B", async () => {
    const { store } = memoryStore([company(A.id, { stripeCustomerId: "cus_B" }), company(B.id)])
    const { stripe, raw } = checkoutStripe(byId, { customerCompanyId: String(B.id) })
    await expect(
      startSaasAdminCheckout({ member: owner(), plan: "ENTERPRISE", origin: ORIGIN }, { stripe, store, env: ENV }),
    ).rejects.toMatchObject({ code: "CUSTOMER_MISMATCH" })
    expect(raw.checkout.sessions.create).not.toHaveBeenCalled()
  })

  it("seul le propriétaire peut acheter", async () => {
    const { store } = memoryStore([company(A.id)])
    const { stripe, raw } = checkoutStripe(byId)
    await expect(
      startSaasAdminCheckout({ member: { role: "ADMIN", tenant: A }, plan: "ENTERPRISE", origin: ORIGIN }, { stripe, store, env: ENV }),
    ).rejects.toMatchObject({ code: "NOT_OWNER" })
    expect(raw.checkout.sessions.create).not.toHaveBeenCalled()
  })
})

/* ---------------------- Anciens abonnés et webhook ------------------------ */

function subscription(priceId: string, over: Record<string, unknown> = {}): Stripe.Subscription {
  return {
    id: "sub_1",
    status: "active",
    customer: "cus_11",
    cancel_at_period_end: false,
    cancel_at: null,
    metadata: { app: "detailflow", billing_type: "subscription", company_id: "11", license_plan: "PRO" },
    items: { data: [{ price: { id: priceId }, current_period_end: 1_900_000_000 }] },
    ...over,
  } as unknown as Stripe.Subscription
}

describe("L112 — ancien abonné : prix inchangé, tous les droits", () => {
  it("le Price à 19,90 € reste reconnu (PRO) ; les Prices de l'offre donnent ENTERPRISE", () => {
    expect(resolvePlanForStripePriceId("price_pro_legacy", ENV)).toBe("PRO")
    expect(resolvePlanForStripePriceId("price_business_legacy", ENV)).toBe("BUSINESS")
    expect(resolvePlanForStripePriceId("price_enterprise_legacy", ENV)).toBe("ENTERPRISE")
    expect(resolvePlanForStripePriceId("price_all_in_month", ENV)).toBe("ENTERPRISE")
    expect(resolvePlanForStripePriceId("price_all_in_year", ENV)).toBe("ENTERPRISE")
    expect(() => resolvePlanForStripePriceId("price_inconnu", ENV)).toThrow(BillingConfigError)
  })

  it("renouvellement d'un ancien abonné : licence PRO conservée avec son Price (aucun changement Stripe)", () => {
    const patch = buildSubscriptionStatePatch(subscription("price_pro_legacy"), ENV)
    expect(patch).toMatchObject({ licensePlan: "PRO", subscriptionPriceId: "price_pro_legacy", billingMode: "subscription" })
  })

  it("« Mon abonnement » : DetailFlow + « vous gardez votre prix » pour l'ancien abonné seulement", () => {
    const legacy = company(A.id, { stripeSubscriptionId: "sub_1", licensePlan: "PRO", subscriptionPriceId: "price_pro_legacy" })
    const fresh = company(A.id, { stripeSubscriptionId: "sub_2", licensePlan: "ENTERPRISE", subscriptionPriceId: "price_all_in_year" })
    expect(describeCurrentSaasPlanName("PRO")).toBe("DetailFlow")
    expect(describeCurrentSaasPlanName("BUSINESS")).toBe("DetailFlow")
    expect(describeCurrentSaasPlanName("FREE")).toBe("Essentiel")
    expect(describeCurrentSaasPlanName("PRO", false)).toBe("Indépendant")
    expect(isLegacyPriceSubscriber(legacy, ENV)).toBe(true)
    expect(isLegacyPriceSubscriber(fresh, ENV)).toBe(false)
    expect(isLegacyPriceSubscriber(company(A.id), ENV)).toBe(false)
    const page = readFileSync(join(process.cwd(), "app/admin/(dashboard)/abonnement/page.tsx"), "utf8")
    expect(page).toContain("Vous gardez votre prix actuel et profitez de toute l&apos;offre.")
  })
})

function invoice(over: Record<string, unknown> = {}): Stripe.Invoice {
  const start = Math.floor(new Date("2026-06-15T10:00:00Z").getTime() / 1000)
  return {
    id: "in_1",
    object: "invoice",
    status: "draft",
    customer: "cus_11",
    auto_advance: true,
    discounts: [],
    period_end: start,
    lines: { data: [{ period: { start } }] },
    parent: {
      subscription_details: {
        subscription: "sub_1",
        metadata: { app: "detailflow", billing_type: "subscription", company_id: "11", license_plan: "ENTERPRISE" },
      },
    },
    ...over,
  } as unknown as Stripe.Invoice
}

describe("L112 — remise fidélité : inchangée en mensuel, jamais sur une facture annuelle", () => {
  const STARTED = new Date("2024-01-15T10:00:00Z") // ~29 mois d'ancienneté → palier non nul

  it("ancien abonné mensuel : la remise fidélité reste due (règle inchangée)", () => {
    const inv = invoice()
    const legacy = company(A.id, { subscriptionPriceId: "price_pro_legacy" })
    expect(isYearlySubscriptionInvoice(inv, legacy, ENV)).toBe(false)
    expect(getInvoiceLoyaltyDiscountBps(STARTED, inv)).toBeGreaterThan(0)
  })

  it.each([
    ["métadonnées d'abonnement", invoice({ parent: { subscription_details: { subscription: "sub_1", metadata: { app: "detailflow", billing_type: "subscription", company_id: "11", license_plan: "ENTERPRISE", billing_interval: "year" } } } }), null],
    ["Price annuel sur la ligne", invoice({ lines: { data: [{ period: { start: 1_780_000_000 }, pricing: { price_details: { price: "price_all_in_year" } } }] } }), null],
    ["Price annuel enregistré pour le tenant", invoice(), "price_all_in_year"],
  ])("facture annuelle (%s) : aucune remise, aucun appel Stripe", async (_label, inv, storedPrice) => {
    const { store } = memoryStore([
      company(A.id, {
        stripeCustomerId: "cus_11",
        stripeSubscriptionId: "sub_1",
        licensePlan: "ENTERPRISE",
        subscriptionPriceId: storedPrice,
        continuousSubscriptionStartedAt: STARTED,
      }),
    ])
    const stripe = {
      subscriptions: { retrieve: vi.fn(), cancel: vi.fn() },
      invoices: { retrieve: vi.fn(), update: vi.fn() },
      coupons: { retrieve: vi.fn() },
    }
    const deps = { stripe, store, env: ENV } as unknown as SubscriptionWebhookDeps
    const event = { id: "evt_1", type: "invoice.created", created: 1_780_000_000, data: { object: inv } } as unknown as Stripe.Event
    const res = await handleSubscriptionWebhookEvent(event, deps)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ loyalty: "none", reason: "yearly", discountBps: 0 })
    expect(stripe.invoices.retrieve).not.toHaveBeenCalled()
    expect(stripe.invoices.update).not.toHaveBeenCalled()
  })
})

/* ------------------------- Configuration et setup ------------------------- */

describe("L112 — configuration et script de setup", () => {
  it("anciennes variables toujours obligatoires ; Prices de l'offre facultatifs mais jamais mal formés ni partagés", () => {
    expect(() => assertBillingPricesConfigured(ENV)).not.toThrow()
    const { STRIPE_PRICE_ALL_IN_MONTHLY: _m, STRIPE_PRICE_ALL_IN_YEARLY: _y, ...legacyOnly } = ENV
    expect(() => assertBillingPricesConfigured(legacyOnly)).not.toThrow()
    expect(() => assertBillingPricesConfigured({ ...ENV, STRIPE_PRICE_INDEPENDANT_MONTHLY: "" })).toThrow(/manquantes/)
    expect(() => assertBillingPricesConfigured({ ...ENV, STRIPE_PRICE_ALL_IN_YEARLY: "prod_x" })).toThrow(/mal formés/)
    expect(() => assertBillingPricesConfigured({ ...ENV, STRIPE_PRICE_ALL_IN_MONTHLY: "price_pro_legacy" })).toThrow(/dupliqués/)
  })

  it("D11 — le script de setup ne crée aucun Product ni Price pour l'offre unique", () => {
    const script = readFileSync(join(process.cwd(), "scripts/setup-stripe-billing-products.ts"), "utf8")
    expect(script).not.toMatch(/ALL_IN|AllIn|all_in/)
    expect(script).not.toMatch(/prices\.update|products\.update|subscriptions\./)
    expect(script).not.toMatch(/price_[A-Za-z0-9]{8,}/)
  })

  it(".env.example documente les deux variables (valeurs vides)", () => {
    const env = readFileSync(join(process.cwd(), ".env.example"), "utf8")
    expect(env).toMatch(/^STRIPE_PRICE_ALL_IN_MONTHLY=""$/m)
    expect(env).toMatch(/^STRIPE_PRICE_ALL_IN_YEARLY=""$/m)
  })
})

/* --------------------------- E-mail aux abonnés --------------------------- */

const candidate = (over: Partial<OfferChangeCandidate> = {}): OfferChangeCandidate => ({
  companyId: 1,
  companyName: "Auto Propre",
  ownerEmail: "pro@example.test",
  billingMode: "subscription",
  licensePlan: "PRO",
  stripeSubscriptionId: "sub_1",
  subscriptionStatus: "active",
  onAllInPrice: false,
  ...over,
})

describe("L112 — e-mail aux abonnés actuels", () => {
  const rows = [
    candidate({ companyId: 1 }),
    candidate({ companyId: 2, licensePlan: "BUSINESS", subscriptionStatus: "trialing" }),
    candidate({ companyId: 3, licensePlan: "FREE", billingMode: "free", stripeSubscriptionId: null }),
    candidate({ companyId: 4, billingMode: "lifetime", licensePlan: "BUSINESS" }),
    candidate({ companyId: 5, licensePlan: "ENTERPRISE", onAllInPrice: true }),
    candidate({ companyId: 6, subscriptionStatus: "canceled" }),
    candidate({ companyId: 7, ownerEmail: null }),
    candidate({ companyId: 8, licensePlan: "FOUNDER" }),
    candidate({ companyId: 1, ownerEmail: "doublon@example.test" }),
  ]

  it("ne cible que les abonnés payants actuels à un ancien prix (un e-mail par entreprise)", () => {
    expect(selectOfferChangeRecipients(rows)).toEqual([
      { companyId: 1, to: "pro@example.test" },
      { companyId: 2, to: "pro@example.test" },
    ])
  })

  it("simulation par défaut : aucun envoi", async () => {
    const send = vi.fn(async () => ({ ok: true }))
    const report = await runOfferChangeEmail({ rows, dryRun: true, send })
    expect(report).toEqual({ mode: "simulation", targeted: 2, sent: 0, failed: [] })
    expect(send).not.toHaveBeenCalled()
    const script = readFileSync(join(process.cwd(), "scripts/send-offer-change-email.ts"), "utf8")
    expect(script).toMatch(/const dryRun = !process\.argv\.includes\("--send"\)/)
    expect(script).not.toMatch(/\.(insert|update|delete)\(/)
  })

  it("envoi explicite : un message par destinataire, échecs comptés", async () => {
    const send = vi.fn(async ({ to }: { to: string }) => ({ ok: to !== "pro@example.test" || send.mock.calls.length === 1 }))
    const report = await runOfferChangeEmail({ rows, dryRun: false, send })
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[0][0]).toMatchObject({ subject: OFFER_CHANGE_EMAIL.subject })
    expect(report.sent + report.failed.length).toBe(2)
  })

  it("texte validé (aperçu), signé « L'équipe DetailFlow », sans mention technique", () => {
    expect(OFFER_CHANGE_EMAIL.subject).toBe("Votre abonnement DetailFlow s'enrichit, au même prix")
    const html = buildOfferChangeEmailHtml()
    expect(html).toContain("<strong>votre prix ne change pas</strong>")
    expect(html).toContain("30 SMS offerts chaque mois")
    expect(html).toContain("Vous n'avez rien à faire.")
    expect(html).toContain("L'équipe DetailFlow")
    expect(html).not.toMatch(/Claude|\bIA\b|agent|http/i)
  })
})
