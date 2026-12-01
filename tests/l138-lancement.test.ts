import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type Stripe from "stripe"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  LAUNCH_PRICE_ENDS_AT,
  getCommercialPlansAt,
  isLaunchPeriod,
} from "@/lib/pricing/plans"
import { BillingConfigError, assertBillingPricesConfigured, resolveAllInPriceId, resolvePlanForStripePriceId } from "@/lib/billing/config"
import {
  buildSubscriptionStatePatch,
  isLaunchPriceEligible,
  isYearlySubscriptionInvoice,
  type CompanyBillingState,
  type SubscriptionStore,
} from "@/lib/billing/subscription-core"
import type { SubscriptionCheckoutStripeClient } from "@/lib/billing/subscription-checkout"
import { getAllInOfferDisplay, isLegacyPriceSubscriber, startSaasAdminCheckout } from "@/lib/billing/saas-admin"
import { getLandingFaq } from "@/components/marketing/v4/faq-data"
import { Pricing } from "@/components/marketing/v4/pricing"
import { OfferCountdown, formatCountdown, shouldReloadAtDeadline } from "@/components/marketing/v4/offer-clock"
import { FlowSection } from "@/components/marketing/v4/flow-section"
import { dynamic, generateMetadata } from "@/app/marketing/layout"

const EVE = new Date("2027-01-30T12:00:00Z")
const LAST_MINUTE = new Date("2027-01-31T22:59:00Z") // 31/01 23 h 59 à Paris
const AFTER = new Date("2027-01-31T23:00:00Z") // 01/02 0 h 00 à Paris
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/&#x27;/g, "'")

const ENV = {
  STRIPE_PRICE_INDEPENDANT_MONTHLY: "price_pro_legacy",
  STRIPE_PRICE_PERFORMANCE_MONTHLY: "price_business_legacy",
  STRIPE_PRICE_EQUIPE_MONTHLY: "price_enterprise_legacy",
  STRIPE_PRICE_ALL_IN_MONTHLY: "price_launch_month",
  STRIPE_PRICE_ALL_IN_YEARLY: "price_launch_year",
  STRIPE_PRICE_ALL_IN_MONTHLY_49: "price_regular_month",
  STRIPE_PRICE_ALL_IN_YEARLY_490: "price_regular_year",
}
const AMOUNTS: Record<string, [number, "month" | "year"]> = {
  price_launch_month: [3900, "month"],
  price_launch_year: [39000, "year"],
  price_regular_month: [4900, "month"],
  price_regular_year: [49000, "year"],
}
const stripePrice = (id: string, amount = AMOUNTS[id][0]) =>
  ({
    id,
    active: true,
    type: "recurring",
    currency: "eur",
    unit_amount: amount,
    recurring: { interval: AMOUNTS[id][1], interval_count: 1 },
    product: { id: "prod_all_in", active: true },
  }) as unknown as Stripe.Price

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
    createdAt: new Date("2027-03-01T00:00:00Z"),
    ...over,
  }
}

function checkout(
  companies: CompanyBillingState[],
  opts: { open?: unknown[]; price?: (id: string) => Stripe.Price } = {},
) {
  const reads: number[] = []
  const created: Array<{ params: Stripe.Checkout.SessionCreateParams; key?: string }> = []
  const store = {
    async getCompany(id: number) {
      reads.push(id)
      return companies.find((c) => c.id === id) ?? null
    },
    async hasLifetimeLicense() {
      return false
    },
    async setStripeCustomerIdIfNull(_id: number, customerId: string) {
      return customerId
    },
  } as unknown as SubscriptionStore
  const raw = {
    // Ancien abonnement réellement payé (lu seulement après la bascule, entreprise inscrite avant).
    invoices: {
      list: vi.fn(async () => ({
        data: [{ id: "in_1", amount_paid: 3900, parent: { subscription_details: { subscription: "sub_old" } } }],
        has_more: false,
      })),
    },
    prices: { retrieve: vi.fn(async (id: string) => (opts.price ?? stripePrice)(id)) },
    customers: {
      create: vi.fn(async () => ({ id: "cus_11" })),
      retrieve: vi.fn(async (id: string) => ({ id, metadata: { company_id: "11" } })),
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
  const run = (now: Date, interval?: "month" | "year", env: Record<string, string> = ENV) =>
    startSaasAdminCheckout(
      { member: { role: "OWNER", tenant: { id: 11, slug: "a" } }, plan: "ENTERPRISE", interval, origin: "https://preview.test" },
      { stripe: raw as unknown as SubscriptionCheckoutStripeClient, store, env, now: () => now },
    )
  return { run, raw, created, reads }
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe("L138 — date de bascule (heure de Paris)", () => {
  it("31/01 à 23 h 59 : lancement ; 01/02 à 0 h 00 : prix normal", () => {
    expect(LAUNCH_PRICE_ENDS_AT.toISOString()).toBe("2027-01-31T23:00:00.000Z")
    expect(isLaunchPeriod(EVE)).toBe(true)
    expect(isLaunchPeriod(LAST_MINUTE)).toBe(true)
    expect(isLaunchPeriod(new Date("2027-01-31T22:59:59.999Z"))).toBe(true)
    expect(isLaunchPeriod(AFTER)).toBe(false)
  })

  it.each([
    [LAST_MINUTE, "39 €", "390 €"],
    [AFTER, "49 €", "490 €"],
  ])("grille au %s : %s / %s", (at, monthly, yearly) => {
    const plan = getCommercialPlansAt(at).find((p) => p.id === "detailflow")!
    expect(plan.price).toBe(monthly)
    expect(plan.yearly?.price).toBe(yearly)
  })

  it("minuteur : jours, heures, minutes, secondes ; rien après la date", () => {
    expect(formatCountdown(((61 * 24 + 4) * 3600 + 12 * 60 + 9) * 1000)).toBe("61 j 04 h 12 min 09 s")
    expect(formatCountdown(60_000)).toBe("0 j 00 h 01 min 00 s")
    const clock = (now: Date) =>
      html(
        createElement(OfferCountdown, { endsAtMs: LAUNCH_PRICE_ENDS_AT.getTime(), nowMs: now.getTime() }, "Prix garanti"),
      )
    expect(clock(LAST_MINUTE)).toContain("0 j 00 h 01 min 00 s")
    expect(clock(LAST_MINUTE)).toContain("Prix garanti")
    expect(clock(AFTER)).toBe("")
  })

  it("section tarifs avant la date : deux minuteurs, 39 €, garantie et prix suivant", () => {
    vi.useFakeTimers({ now: EVE })
    const out = html(createElement(Pricing))
    expect(out.match(/role="timer"/g)).toHaveLength(2)
    expect(out).toContain("39 €")
    expect(out).toContain("Prix garanti à vie si vous vous inscrivez avant le 31 janvier")
    expect(out).toContain("Ensuite 49 €/mois pour les nouvelles inscriptions")
  })

  it("section tarifs le 01/02 : plus de minuteur, 49 €, plus de 39 €", () => {
    vi.useFakeTimers({ now: AFTER })
    const out = html(createElement(Pricing))
    expect(out).not.toContain('role="timer"')
    expect(out).toContain("49 €")
    expect(out).not.toMatch(/39 €|Prix garanti|Ensuite 49/)
  })

  it.each([
    ["passage à zéro pendant la visite", 800, -200, true],
    ["déjà passé au chargement", null, -200, false],
    ["après le rechargement demandé", -200, -1200, false],
    ["encore en cours", 2000, 1000, false],
  ] as const)("rechargement : %s → %s", (_label, previous, left, expected) => {
    expect(shouldReloadAtDeadline(previous, left)).toBe(expected)
  })

  it("FAQ et titre Google suivent la date ; page calculée à chaque visite", () => {
    for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value)
    expect(JSON.stringify(getLandingFaq(EVE))).toContain("39 €/mois")
    const later = JSON.stringify(getLandingFaq(AFTER))
    expect(later).toContain("49 €/mois")
    expect(later).toContain("490 €")
    expect(later).not.toContain("39 €")
    vi.useFakeTimers({ now: AFTER })
    expect(JSON.stringify(generateMetadata())).toContain("49 €/mois tout compris")
    expect(dynamic).toBe("force-dynamic")
  })
})

describe("L138 — prix facturé au Checkout (Stripe simulé)", () => {
  const early = new Date("2027-01-10T00:00:00Z")

  it.each([
    ["avant la date", EVE, {}, "month", "price_launch_month"],
    ["avant la date, annuel", EVE, {}, "year", "price_launch_year"],
    ["inscrit après la date", AFTER, {}, "month", "price_regular_month"],
    ["inscrit après la date, annuel", AFTER, {}, "year", "price_regular_year"],
    ["inscrit avant, jamais abonné", AFTER, { createdAt: early }, "month", "price_launch_month"],
    ["inscrit avant, jamais abonné, annuel", AFTER, { createdAt: early }, "year", "price_launch_year"],
    ["réabonnement après résiliation d'un abonnement payé", AFTER, { createdAt: early, subscriptionStartedAt: early, stripeCustomerId: "cus_11" }, "month", "price_regular_month"],
    ["date d'inscription inconnue", AFTER, { createdAt: null }, "month", "price_regular_month"],
  ] as const)("%s → %s", async (_label, now, over, interval, expected) => {
    const c = checkout([company(11, over)])
    await c.run(now, interval)
    expect(c.created[0].params.line_items).toEqual([{ price: expected, quantity: 1 }])
    expect(c.created[0].key).toContain(`-${interval}-${expected}-`)
  })

  it("tenant A/B : la date d'inscription du tenant B ne change rien pour A", async () => {
    const c = checkout([company(11), company(22, { createdAt: early })])
    await c.run(AFTER)
    expect(c.reads).toEqual([11])
    expect(c.created[0].params.line_items).toEqual([{ price: "price_regular_month", quantity: 1 }])
    expect(c.created[0].params.metadata).toMatchObject({ company_id: "11" })
  })

  it.each([
    ["month", "STRIPE_PRICE_ALL_IN_MONTHLY_49", /STRIPE_PRICE_ALL_IN_MONTHLY_49/],
    ["year", "STRIPE_PRICE_ALL_IN_YEARLY_490", /offre annuelle n'est pas disponible/],
  ] as const)("variable %s d'après la date absente : erreur claire, aucun repli sur 39 €", async (interval, name, message) => {
    const c = checkout([company(11)])
    await expect(c.run(AFTER, interval, { ...ENV, [name]: "" })).rejects.toMatchObject({
      code: "CONFIG",
      message: expect.stringMatching(message),
    })
    expect(c.raw.prices.retrieve).not.toHaveBeenCalled()
    expect(c.raw.checkout.sessions.create).not.toHaveBeenCalled()
  })

  it("montant Stripe incohérent (39 € sur la variable à 49 €) : refusé", async () => {
    const c = checkout([company(11)], { price: (id) => stripePrice(id, 3900) })
    await expect(c.run(AFTER)).rejects.toMatchObject({ code: "PRICE_INVALID" })
    expect(c.raw.checkout.sessions.create).not.toHaveBeenCalled()
  })

  it("session ouverte à l'ancien prix : expirée, jamais réutilisée après la date", async () => {
    const stale = {
      id: "cs_39",
      url: "https://checkout.stripe.test/cs_39",
      mode: "subscription",
      metadata: {
        app: "detailflow", billing_type: "subscription", company_id: "11", license_plan: "ENTERPRISE",
        trial_eligible: "true", billing_interval: "month", price_id: "price_launch_month",
      },
    }
    const c = checkout([company(11)], { open: [stale] })
    const res = await c.run(AFTER)
    expect(c.raw.checkout.sessions.expire).toHaveBeenCalledWith("cs_39")
    expect(res.url).toBe("https://checkout.stripe.test/cs_new")
    expect(c.created[0].params.metadata).toMatchObject({ price_id: "price_regular_month" })
  })

  it("« Mon abonnement » : prix et annuel selon l'entreprise", () => {
    expect(getAllInOfferDisplay(ENV, company(11), AFTER)).toMatchObject({ monthlyPriceCents: 4900, yearlyPriceCents: 49000 })
    expect(getAllInOfferDisplay(ENV, company(11, { createdAt: early }), AFTER)).toMatchObject({
      monthlyPriceCents: 3900,
      yearlyPriceCents: 39000,
    })
    expect(getAllInOfferDisplay({ ...ENV, STRIPE_PRICE_ALL_IN_YEARLY_490: "" }, company(11), AFTER).yearlyAvailable).toBe(false)
    expect(isLaunchPriceEligible(null, AFTER)).toBe(false)
  })

  it("la date d'inscription est lue en base, filtrée par entreprise", () => {
    const server = readFileSync(join(process.cwd(), "lib/billing/subscription-server.ts"), "utf8")
    expect(server).toMatch(/COMPANY_COLUMNS = `[^`]*"createdAt"/)
  })
})

describe("L138 — webhook : les sept Prices reconnus", () => {
  it.each([
    ["price_launch_month", "ENTERPRISE"],
    ["price_launch_year", "ENTERPRISE"],
    ["price_regular_month", "ENTERPRISE"],
    ["price_regular_year", "ENTERPRISE"],
    ["price_pro_legacy", "PRO"],
    ["price_business_legacy", "BUSINESS"],
    ["price_enterprise_legacy", "ENTERPRISE"],
  ])("%s → %s", (id, plan) => {
    expect(resolvePlanForStripePriceId(id, ENV)).toBe(plan)
    const sub = { id: "sub_1", status: "active", items: { data: [{ price: { id } }] } } as unknown as Stripe.Subscription
    expect(buildSubscriptionStatePatch(sub, ENV)).toMatchObject({ licensePlan: plan, subscriptionPriceId: id })
  })

  it("annuel à 490 € : pas de remise fidélité ; abonné à 49 € ≠ ancien prix", () => {
    const inv = { parent: null, lines: { data: [] } } as unknown as Stripe.Invoice
    expect(isYearlySubscriptionInvoice(inv, { subscriptionPriceId: "price_regular_year" }, ENV)).toBe(true)
    const sub = { stripeSubscriptionId: "sub_1", licensePlan: "ENTERPRISE", subscriptionPriceId: "price_regular_month" }
    expect(isLegacyPriceSubscriber(sub, ENV)).toBe(false)
  })

  it("variables d'après la date : facultatives, jamais partagées ni mal formées ; documentées vides", () => {
    expect(() => assertBillingPricesConfigured({ ...ENV, STRIPE_PRICE_ALL_IN_MONTHLY_49: "" })).not.toThrow()
    expect(() => assertBillingPricesConfigured({ ...ENV, STRIPE_PRICE_ALL_IN_MONTHLY_49: "price_launch_month" })).toThrow(/dupliqués/)
    expect(() => assertBillingPricesConfigured({ ...ENV, STRIPE_PRICE_ALL_IN_YEARLY_490: "prod_x" })).toThrow(/mal formés/)
    expect(() => resolveAllInPriceId("month", {}, false)).toThrow(BillingConfigError)
    const example = readFileSync(join(process.cwd(), ".env.example"), "utf8")
    expect(example).toMatch(/^STRIPE_PRICE_ALL_IN_MONTHLY_49=""$/m)
    expect(example).toMatch(/^STRIPE_PRICE_ALL_IN_YEARLY_490=""$/m)
  })
})

describe("L138 — section Flow", () => {
  const out = html(createElement(FlowSection))

  it.each([
    "Pendant que vous travaillez, Flow remplit votre agenda.",
    "Votre assistant intégré à DetailFlow. Il apprend votre façon de travailler et vous dit chaque matin quoi faire pour gagner des clients.",
    "Il s'adapte à vous",
    "Chaque matin, 1 à 3 actions choisies pour votre activité. Ce que vous acceptez ou refusez, Flow le retient : plus vous l'utilisez, plus il vise juste.",
    "Il vous écoute",
    "Après chaque prestation, il vous demande comment ça s'est passé. Une remarque, un client difficile, une durée sous-estimée : il en tient compte pour la suite.",
    "Il vous trouve des clients pros",
    "Garages, concessions, loueurs autour de chez vous : Flow vous dit qui contacter et prépare le message. Vous n'avez plus qu'à l'envoyer.",
    "Vos clients reviennent",
    "Entretien qui approche : vos clients reçoivent un message de votre part au bon moment.",
    "Votre Instagram ne dort plus",
    "Vos photos de prestations deviennent des publications prêtes à partir.",
    "Essayer Flow 30 jours gratuitement",
  ])("texte exact : %s", (text) => {
    expect(out).toContain(text)
  })

  it("aucune promesse « beau temps » (le code ne connaît que la pluie forte et le gel)", () => {
    expect(out).not.toMatch(/beau temps/i)
  })

  it("bouton vers l'inscription, aucun emoji, aucune mention d'IA", () => {
    expect(out).toContain('href="/demarrer?plan=PRO"')
    expect(out).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(out.replace(/<[^>]+>/g, " ")).not.toMatch(/\bIA\b|intelligence artificielle|Claude|GPT/)
  })

  it("placée juste après le haut de page", () => {
    const page = readFileSync(join(process.cwd(), "app/marketing/page.tsx"), "utf8")
    expect(page).toMatch(/<Hero \/>\s*<FlowSection \/>/)
  })

  it("carte payante : Flow en première ligne ; livrés listés comme inclus", () => {
    const plan = getCommercialPlansAt(EVE).find((p) => p.id === "detailflow")!
    expect(plan.highlights[0]).toBe("Flow, votre assistant qui trouve vos clients")
    expect(plan.highlights.join(" ")).toMatch(/domaine personnalisé/i)
    expect(plan.highlights.join(" ")).toMatch(/tournée/i)
    expect(plan.highlights.join(" ")).toMatch(/point du jour/i)
    expect(plan.highlights.join(" ")).toMatch(/boutique partenaires/i)
    expect(plan.includedFeatures).toEqual(expect.arrayContaining(["flow", "custom_domain"]))
    expect(plan.upcomingFeatures.join(" ")).not.toMatch(/Tournée|Domaine/)
    expect(plan.upcomingFeatures).toContain("Campagnes pub et automatisations")
  })
})
