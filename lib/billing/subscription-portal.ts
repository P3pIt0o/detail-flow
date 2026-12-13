/**
 * DetailFlow — Session Stripe Customer Portal (Billing uniquement).
 * OWNER uniquement ; le Customer doit appartenir au tenant authentifié.
 * Les changements de formule ne sont PAS supposés activés dans le Portal :
 * ils passeront par l'UX DetailFlow.
 */

import type Stripe from "stripe"
import { assertCustomerBelongsToCompany, type SubscriptionCheckoutStripeClient } from "./subscription-checkout"
import {
  SubscriptionError,
  assertSubscriptionOwner,
  assertValidSubscriptionCompanyId,
  stripeRefId,
  type SubscriptionStore,
} from "./subscription-core"

export interface SubscriptionPortalDeps {
  stripe: Pick<SubscriptionCheckoutStripeClient, "customers"> & {
    billingPortal: {
      configurations: { retrieve(id: string): Promise<Stripe.BillingPortal.Configuration> }
      sessions: { create(params: Stripe.BillingPortal.SessionCreateParams): Promise<Stripe.BillingPortal.Session> } }
  }
  store: Pick<SubscriptionStore, "getCompany">
  env?: Record<string, string | undefined>
}

/** Le détail va au journal ; le client (message affiché tel quel) reçoit un contact. */
function portalUnavailable(detail: string): SubscriptionError {
  console.error(`[billing-portal] ${detail}`)
  return new SubscriptionError(
    "INCOHERENT",
    "La gestion de l'abonnement est momentanément indisponible. Écrivez-nous à contact@detailflow.fr.",
  )
}

export async function createSubscriptionPortalSession(
  input: { companyId: number; role: string; returnUrl: string },
  deps: SubscriptionPortalDeps,
): Promise<{ url: string }> {
  assertValidSubscriptionCompanyId(input.companyId)
  assertSubscriptionOwner(input.role)
  const company = await deps.store.getCompany(input.companyId)
  if (!company) throw new SubscriptionError("TENANT_NOT_FOUND", "Entreprise introuvable.")
  if (!company.stripeCustomerId) {
    throw new SubscriptionError("NO_CUSTOMER", "Aucun compte de facturation Stripe pour cette entreprise.")
  }
  await assertCustomerBelongsToCompany(company.stripeCustomerId, company.id, deps.stripe)
  // L88 : configuration du portail imposée par le code, vérifiée avant chaque session (échec sûr).
  const configurationId = (deps.env ?? process.env).STRIPE_BILLING_PORTAL_CONFIGURATION_ID?.trim()
  if (!configurationId) throw portalUnavailable("STRIPE_BILLING_PORTAL_CONFIGURATION_ID absente")
  const config = await deps.stripe.billingPortal.configurations.retrieve(configurationId)
  const f = config.features
  // Ni changement de formule, ni résiliation immédiate (L101) ; carte, factures et résiliation doivent rester possibles.
  if (
    !config.active ||
    f?.subscription_update?.enabled !== false ||
    f.subscription_cancel?.enabled !== true ||
    f.subscription_cancel.mode !== "at_period_end" ||
    f.payment_method_update?.enabled !== true ||
    f.invoice_history?.enabled !== true
  ) {
    throw portalUnavailable(`configuration ${configurationId} non conforme`)
  }
  const session = await deps.stripe.billingPortal.sessions.create({
    configuration: configurationId,
    customer: company.stripeCustomerId,
    return_url: input.returnUrl,
  })
  return { url: session.url }
}

export interface SubscriptionResumeDeps {
  stripe: Pick<SubscriptionCheckoutStripeClient, "customers"> & {
    subscriptions: {
      retrieve(id: string, params?: Stripe.SubscriptionRetrieveParams): Promise<Stripe.Subscription>
      resume(
        id: string,
        params: Stripe.SubscriptionResumeParams,
        options: { idempotencyKey: string },
      ): Promise<Stripe.Subscription>
    }
  }
  store: Pick<SubscriptionStore, "getCompany" | "hasLifetimeLicense">
  now?: () => Date
}

/** Facture de reprise encore à régler (3-D Secure, carte refusée) : page de paiement Stripe. */
function openInvoiceUrl(invoice: Stripe.Subscription["latest_invoice"]): string | undefined {
  if (!invoice || typeof invoice === "string" || invoice.status !== "open") return undefined
  return invoice.hosted_invoice_url ?? undefined
}

/** L89 — montant et périodicité de l'abonnement en pause, affichés avant le prélèvement ; `null` si illisibles. */
export async function loadPausedSubscriptionPrice(
  company: { stripeCustomerId: string | null; stripeSubscriptionId: string | null },
  getClient: () => SubscriptionResumeDeps["stripe"],
): Promise<{ amountCents: number; interval: "month" | "year" } | null> {
  if (!company.stripeCustomerId || !company.stripeSubscriptionId) return null
  try {
    const subscription = await getClient().subscriptions.retrieve(company.stripeSubscriptionId)
    if (stripeRefId(subscription.customer) !== company.stripeCustomerId) return null
    const price = subscription.items.data[0]?.price
    const interval = price?.recurring?.interval
    if (price?.unit_amount == null || (interval !== "month" && interval !== "year")) return null
    return { amountCents: price.unit_amount, interval: interval === "year" ? "year" : "month" }
  } catch (error) {
    console.error("[billing-resume] tarif illisible:", error instanceof Error ? error.message : error)
    return null
  }
}

/**
 * L89 — reprend un abonnement mis en pause par Stripe (essai terminé sans carte) : prélèvement immédiat.
 * Aucun droit n'est écrit ici : seul le webhook rend la licence.
 * `invoiceUrl` : une facture reste à payer, le navigateur doit y aller.
 */
export async function resumePausedSubscription(
  input: { companyId: number; role: string },
  deps: SubscriptionResumeDeps,
): Promise<{ invoiceUrl?: string }> {
  assertValidSubscriptionCompanyId(input.companyId)
  assertSubscriptionOwner(input.role)
  const company = await deps.store.getCompany(input.companyId)
  if (!company) throw new SubscriptionError("TENANT_NOT_FOUND", "Entreprise introuvable.")
  if (company.billingMode === "lifetime" || (await deps.store.hasLifetimeLicense(company.id))) {
    throw new SubscriptionError("LIFETIME_TENANT", "Votre entreprise dispose déjà d'une licence Lifetime.")
  }
  const notPaused = () =>
    new SubscriptionError(
      "INCOHERENT",
      "Votre abonnement n'est pas en pause. S'il vient de reprendre, vos accès reviennent dans quelques instants.",
    )
  if (!company.stripeCustomerId || !company.stripeSubscriptionId) throw notPaused()
  await assertCustomerBelongsToCompany(company.stripeCustomerId, company.id, deps.stripe)
  const subscription = await deps.stripe.subscriptions.retrieve(company.stripeSubscriptionId, {
    expand: ["latest_invoice"],
  })
  if (stripeRefId(subscription.customer) !== company.stripeCustomerId) {
    throw new SubscriptionError("CUSTOMER_MISMATCH", "Cet abonnement ne correspond pas à votre entreprise.")
  }
  if (subscription.status !== "paused") throw notPaused()
  if (subscription.cancel_at_period_end || subscription.cancel_at) {
    throw new SubscriptionError(
      "INCOHERENT",
      "Une résiliation est programmée sur cet abonnement. Annulez-la avec « Gérer ma facturation » avant de reprendre.",
    )
  }
  // Jamais de second `resume` tant qu'une facture reste payable : risque de double prélèvement.
  const latest = subscription.latest_invoice
  if (latest && typeof latest !== "string" && latest.status === "open") {
    const pending = openInvoiceUrl(latest)
    if (pending) return { invoiceUrl: pending }
    throw new SubscriptionError(
      "INCOHERENT",
      "Une facture est en attente de paiement. Réglez-la avec « Gérer ma facturation ».",
    )
  }

  const customer = (await deps.stripe.customers.retrieve(company.stripeCustomerId)) as Stripe.Customer
  const paymentMethod =
    stripeRefId(subscription.default_payment_method) ??
    stripeRefId(subscription.default_source) ??
    stripeRefId(customer.invoice_settings?.default_payment_method) ??
    stripeRefId(customer.default_source)
  if (!paymentMethod) {
    throw new SubscriptionError("INCOHERENT", "Ajoutez d'abord un moyen de paiement avec « Gérer ma facturation ».")
  }

  // La minute dans la clé : un double clic ne prélève qu'une fois, un nouvel essai après un refus reste possible.
  const minute = Math.floor((deps.now?.() ?? new Date()).getTime() / 60_000)
  const resumed = await deps.stripe.subscriptions.resume(
    subscription.id,
    { billing_cycle_anchor: "now", expand: ["latest_invoice"] },
    { idempotencyKey: `detailflow-resume-${subscription.id}-${paymentMethod}-${minute}` },
  )
  if (resumed.status === "active") return {}
  const invoiceUrl = openInvoiceUrl(resumed.latest_invoice)
  if (invoiceUrl) return { invoiceUrl }
  throw new SubscriptionError(
    "INCOHERENT",
    "Le paiement n'a pas abouti. Vérifiez votre moyen de paiement avec « Gérer ma facturation ».",
  )
}
