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
  if (!configurationId) throw new SubscriptionError("INCOHERENT", "Portail de facturation non configuré.")
  const config = await deps.stripe.billingPortal.configurations.retrieve(configurationId)
  if (!config.active || config.features?.subscription_update?.enabled !== false) {
    throw new SubscriptionError("INCOHERENT", "Configuration du portail non conforme (inactive ou changement de formule autorisé).")
  }
  const session = await deps.stripe.billingPortal.sessions.create({
    configuration: configurationId,
    customer: company.stripeCustomerId,
    return_url: input.returnUrl,
  })
  return { url: session.url }
}
