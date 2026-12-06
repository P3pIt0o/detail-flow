/**
 * DetailFlow — Création d'un Checkout Stripe BILLING `mode=subscription`
 * (premier mois offert : trial 30 jours, moyen de paiement collecté).
 *
 * Tout est résolu côté serveur : companyId (contexte authentifié), Price ID
 * (resolveStripePriceIdForPlan), validation du Price chez Stripe, Customer.
 * Aucune activation de licence ici : seule la synchronisation webhook le fait.
 */

import type Stripe from "stripe"
import { OFFRE_UNIQUE } from "@/lib/pricing/offer-mode"
import {
  ALL_IN_PRICE_CONFIG,
  BillingConfigError,
  isBillingInterval,
  resolveAllInPriceId,
  resolveStripePriceIdForPlan,
  type BillingInterval,
} from "./config"
import {
  SubscriptionError,
  validateAllInSubscriptionPrice,
  assertCompanyEligibleForSubscription,
  assertSubscriptionOwner,
  assertValidSubscriptionCompanyId,
  buildSubscriptionCheckoutParams,
  getInvoiceSubscriptionId,
  isCompanyTrialEligible,
  isSubscriptionCheckoutSession,
  isSubscriptionPlan,
  validateSubscriptionPrice,
  isLaunchPriceEligible,
  type CompanyBillingState,
  type SubscriptionPlan,
  type SubscriptionStore,
} from "./subscription-core"

type EnvLike = Record<string, string | undefined>
type RequestOptions = { idempotencyKey?: string }

export interface SubscriptionCheckoutStripeClient {
  prices: { retrieve(id: string, params?: { expand?: string[] }): Promise<Stripe.Price> }
  customers: {
    create(params: Stripe.CustomerCreateParams, options?: RequestOptions): Promise<Stripe.Customer>
    retrieve(id: string): Promise<Stripe.Customer | Stripe.DeletedCustomer>
  }
  /** L138 — lu seulement pour savoir si un ancien abonnement a réellement été payé. */
  invoices: { list(params: Stripe.InvoiceListParams): Promise<{ data: Stripe.Invoice[]; has_more: boolean }> }
  checkout: {
    sessions: {
      create(params: Stripe.Checkout.SessionCreateParams, options?: RequestOptions): Promise<Stripe.Checkout.Session>
      list(params: Stripe.Checkout.SessionListParams): Promise<{ data: Stripe.Checkout.Session[] }>
      expire(id: string): Promise<Stripe.Checkout.Session>
    }
  }
}

export interface SubscriptionCheckoutDeps {
  stripe: SubscriptionCheckoutStripeClient
  store: SubscriptionStore
  env?: EnvLike
  now?: () => Date
  /** L112 — réglage `OFFRE_UNIQUE` (injectable pour les tests). */
  singleOffer?: boolean
}

export interface SubscriptionCheckoutInput {
  companyId: number
  role: string
  plan: unknown
  /** L112 — "month" (par défaut) ou "year" ; l'annuel n'existe que pour l'offre unique. */
  interval?: unknown
  successUrl: string
  cancelUrl: string
}

type CheckoutPrice = { priceId: string; interval: BillingInterval | undefined; allIn: boolean }

/**
 * Price à facturer, résolu UNIQUEMENT côté serveur :
 * - offre unique (ENTERPRISE + `OFFRE_UNIQUE`) : Price « DetailFlow » mensuel ou annuel ; variable absente → erreur
 *   claire, jamais de repli sur un ancien prix ;
 * - anciennes formules (outil de test Preview, ou `OFFRE_UNIQUE` à faux) : ancien Price mensuel, inchangé.
 */
function resolveCheckoutPrice(
  plan: SubscriptionPlan,
  rawInterval: unknown,
  env: EnvLike,
  singleOffer: boolean,
  launch: boolean,
): CheckoutPrice {
  const interval = rawInterval === undefined ? "month" : rawInterval
  if (!isBillingInterval(interval)) {
    throw new SubscriptionError("PLAN_NOT_SUBSCRIBABLE", "Cette périodicité n'est pas disponible.")
  }
  try {
    if (singleOffer && plan === ALL_IN_PRICE_CONFIG.month.licensePlan) {
      return { priceId: resolveAllInPriceId(interval, env, launch), interval, allIn: true }
    }
    if (interval !== "month") {
      throw new SubscriptionError("PLAN_NOT_SUBSCRIBABLE", "Cette formule n'existe qu'en mensuel.")
    }
    return { priceId: resolveStripePriceIdForPlan(plan, env), interval: undefined, allIn: false }
  } catch (error) {
    if (error instanceof BillingConfigError) throw new SubscriptionError("CONFIG", error.message)
    throw error
  }
}

/** Customer rattaché au tenant : vérifié s'il existe, créé une seule fois sinon. */
export async function ensureSubscriptionCustomer(
  company: CompanyBillingState,
  deps: Pick<SubscriptionCheckoutDeps, "stripe" | "store">,
): Promise<string> {
  if (company.stripeCustomerId) {
    await assertCustomerBelongsToCompany(company.stripeCustomerId, company.id, deps.stripe)
    return company.stripeCustomerId
  }
  const created = await deps.stripe.customers.create(
    { metadata: { app: "detailflow", company_id: String(company.id) } },
    { idempotencyKey: `detailflow-customer-${company.id}` },
  )
  const stored = await deps.store.setStripeCustomerIdIfNull(company.id, created.id)
  if (!stored) throw new SubscriptionError("NO_CUSTOMER", "Customer Stripe non enregistré pour ce tenant.")
  if (stored !== created.id) {
    console.error(`[billing-subscription] Customer ${created.id} orphelin : tenant ${company.id} déjà lié à ${stored}.`)
    await assertCustomerBelongsToCompany(stored, company.id, deps.stripe)
  }
  return stored
}

export async function assertCustomerBelongsToCompany(
  customerId: string,
  companyId: number,
  stripe: Pick<SubscriptionCheckoutStripeClient, "customers">,
): Promise<void> {
  const customer = await stripe.customers.retrieve(customerId)
  if (("deleted" in customer && customer.deleted) || (customer as Stripe.Customer).metadata?.company_id !== String(companyId)) {
    throw new SubscriptionError("CUSTOMER_MISMATCH", "Le Customer Stripe ne correspond pas à cette entreprise.")
  }
}

/** Une facture d'abonnement payée de montant > 0 sur ce Customer (les factures d'essai valent 0 €). */
async function hasPaidSubscriptionInvoice(
  customerId: string,
  stripe: Pick<SubscriptionCheckoutStripeClient, "invoices">,
): Promise<boolean> {
  let startingAfter: string | undefined
  for (;;) {
    const page = await stripe.invoices.list({
      customer: customerId,
      status: "paid",
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    })
    if (page.data.some((invoice) => invoice.amount_paid > 0 && getInvoiceSubscriptionId(invoice))) return true
    startingAfter = page.data.at(-1)?.id
    if (!page.has_more || !startingAfter) return false
  }
}

/**
 * L138 — tarif de l'entreprise (même réponse pour le Checkout et « Mon abonnement »). Stripe n'est interrogé que
 * pour une entreprise inscrite avant la bascule qui a déjà démarré un abonnement. Erreur Stripe : jamais de prix deviné.
 */
export async function resolveLaunchPriceEligibility(
  company: CompanyBillingState,
  now: Date,
  getStripeClient: () => Pick<SubscriptionCheckoutStripeClient, "customers" | "invoices">,
): Promise<boolean> {
  // Seul cas où l'historique de paiement change la réponse : éligible s'il est vide, pas sinon.
  if (isLaunchPriceEligible(company, now) || !isLaunchPriceEligible(company, now, false)) {
    return isLaunchPriceEligible(company, now)
  }
  if (!company.stripeCustomerId) return true
  try {
    const stripe = getStripeClient()
    await assertCustomerBelongsToCompany(company.stripeCustomerId, company.id, stripe)
    return isLaunchPriceEligible(company, now, await hasPaidSubscriptionInvoice(company.stripeCustomerId, stripe))
  } catch (error) {
    if (error instanceof SubscriptionError) throw error
    console.error("[billing-subscription] historique de facturation illisible", error)
    throw new SubscriptionError(
      "HISTORY_UNAVAILABLE",
      "Impossible de vérifier votre tarif pour le moment. Réessayez dans un instant.",
    )
  }
}

export async function createSubscriptionCheckout(
  input: SubscriptionCheckoutInput,
  deps: SubscriptionCheckoutDeps,
): Promise<{ url: string; sessionId: string; reused: boolean }> {
  const env = deps.env ?? process.env
  const now = deps.now?.() ?? new Date()
  assertValidSubscriptionCompanyId(input.companyId)
  assertSubscriptionOwner(input.role)
  if (!isSubscriptionPlan(input.plan)) {
    throw new SubscriptionError("PLAN_NOT_SUBSCRIBABLE", "Cette formule ne peut pas faire l'objet d'un abonnement.")
  }
  const plan: SubscriptionPlan = input.plan

  const company = await deps.store.getCompany(input.companyId)
  if (!company) throw new SubscriptionError("TENANT_NOT_FOUND", "Entreprise introuvable.")
  assertCompanyEligibleForSubscription(company, { hasLifetimeLicense: await deps.store.hasLifetimeLicense(company.id) })

  // L138 : tarif choisi ici, d'après la date et l'entreprise lue en base.
  const singleOffer = deps.singleOffer ?? OFFRE_UNIQUE
  // Les anciennes formules n'ont qu'un tarif : pas de lecture d'historique pour elles.
  const launch =
    singleOffer && plan === ALL_IN_PRICE_CONFIG.month.licensePlan
      ? await resolveLaunchPriceEligibility(company, now, () => deps.stripe)
      : isLaunchPriceEligible(company, now)
  const { priceId, interval, allIn } = resolveCheckoutPrice(plan, input.interval, env, singleOffer, launch)
  const price = await deps.stripe.prices.retrieve(priceId, { expand: ["product"] })
  if (allIn && interval) validateAllInSubscriptionPrice(price, interval, priceId, launch)
  else validateSubscriptionPrice(price, plan, priceId)

  const customerId = await ensureSubscriptionCustomer(company, deps)

  const trialEligible = isCompanyTrialEligible(company)
  const expectedTrialFlag = trialEligible ? "true" : "false"

  // Double clic / onglets : une session ouverte du même plan, du même Price (même intervalle, L112) ET de même
  // type d'essai est réutilisée ; toutes les autres (autre plan, autre intervalle, trial_eligible absent ou
  // différent) sont expirées (un seul Checkout abonnement ouvert).
  const open = await deps.stripe.checkout.sessions.list({ customer: customerId, status: "open", limit: 10 })
  // La session expirée la plus récente entre dans la clé d'idempotence : sans elle, mensuel → annuel → mensuel dans la
  // même minute rejouerait la première réponse Stripe (URL d'une session expirée entre-temps).
  let expiredSessionId: string | undefined
  for (const session of open.data) {
    if (!isSubscriptionCheckoutSession(session)) continue
    const sameInterval = (session.metadata?.billing_interval ?? undefined) === interval
    // L138 : une session ouverte à un autre prix (avant la bascule) n'est jamais réutilisée.
    const samePrice = !allIn || session.metadata?.price_id === priceId
    if (
      session.metadata?.license_plan === plan &&
      sameInterval &&
      samePrice &&
      session.metadata?.trial_eligible === expectedTrialFlag &&
      session.url
    ) {
      return { url: session.url, sessionId: session.id, reused: true }
    }
    await deps.stripe.checkout.sessions.expire(session.id)
    expiredSessionId ??= session.id
  }

  const params = buildSubscriptionCheckoutParams({
    companyId: company.id,
    plan,
    customerId,
    priceId,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
    trialEligible,
    interval,
  })
  if (allIn) params.metadata = { ...params.metadata, price_id: priceId }
  const minuteBucket = Math.floor(now.getTime() / 60_000)
  // L112 : l'intervalle fait partie de la clé (mensuel puis annuel dans la même minute = deux sessions distinctes).
  // L138 : le prix aussi (même minute de part et d'autre de la bascule).
  const intervalKey = interval ? `-${interval}-${priceId}` : ""
  const afterKey = expiredSessionId ? `-after-${expiredSessionId}` : ""
  const session = await deps.stripe.checkout.sessions.create(params, {
    idempotencyKey: `detailflow-subscription-checkout-${company.id}-${plan}${intervalKey}-${minuteBucket}${afterKey}`,
  })
  if (!session.url) throw new SubscriptionError("CHECKOUT_URL_MISSING", "Stripe n'a pas renvoyé d'URL de paiement.")
  return { url: session.url, sessionId: session.id, reused: false }
}
