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
