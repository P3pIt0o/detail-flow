/**
 * DetailFlow — Billing SaaS de la page « Mon abonnement DetailFlow ».
 *
 * Couche fine au-dessus du moteur existant (subscription-checkout / portal) :
 * - n'accepte du navigateur QUE le choix de formule, revalidé ici ;
 * - companyId / rôle / slug proviennent TOUJOURS du contexte serveur
 *   (requireCompanyMember) ;
 * - aucune activation de licence : seul le webhook Billing écrit la licence.
 *
 * Indépendant de Stripe Connect (paiements des detailers) : ce module n'importe
 * rien de lib/payments/** ni de lib/customer-subscriptions/**.
 */

import { OFFRE_UNIQUE } from "@/lib/pricing/offer-mode"
import { ALL_IN_OFFER_NAME } from "@/lib/pricing/plans"
import {
  BILLING_PLANS,
  getAllInPriceConfig,
  isAllInYearlyConfigured,
  isValidStripePriceId,
  resolveAllInIntervalForPriceId,
  type BillingInterval,
} from "./config"
import {
  createSubscriptionCheckout,
  resolveLaunchPriceEligibility,
  type SubscriptionCheckoutDeps,
  type SubscriptionCheckoutStripeClient,
} from "./subscription-checkout"
import {
  SubscriptionError,
  describeSubscriptionPlan,
  isLaunchPriceEligible,
  isSubscriptionPlan,
  type CompanyBillingState,
  type SubscriptionPlan,
  type SubscriptionReturnState,
} from "./subscription-core"
import {
  createSubscriptionPortalSession,
  resumePausedSubscription,
  type SubscriptionPortalDeps,
  type SubscriptionResumeDeps,
} from "./subscription-portal"
import { withTenant } from "../tenant-link"

/**
 * Formules souscriptibles en self-service depuis l'admin.
 * - L112 (`OFFRE_UNIQUE`) : ENTERPRISE uniquement = offre « DetailFlow » (mensuel ou annuel). Un nouvel achat
 *   d'une ancienne formule (PRO, BUSINESS) est refusé.
 * - Ancienne grille : PRO uniquement (Indépendant).
 * FREE n'est pas un abonnement Stripe ; les autres plans restent reconnus (webhook, abonnements existants, portail).
 */
export const LEGACY_SAAS_ADMIN_CHECKOUT_PLANS = ["PRO"] as const
export const SINGLE_OFFER_SAAS_ADMIN_CHECKOUT_PLANS = ["ENTERPRISE"] as const
export type SaasAdminCheckoutPlan =
  | (typeof LEGACY_SAAS_ADMIN_CHECKOUT_PLANS)[number]
  | (typeof SINGLE_OFFER_SAAS_ADMIN_CHECKOUT_PLANS)[number]

export function getSaasAdminCheckoutPlans(singleOffer: boolean = OFFRE_UNIQUE): readonly SaasAdminCheckoutPlan[] {
  return singleOffer ? SINGLE_OFFER_SAAS_ADMIN_CHECKOUT_PLANS : LEGACY_SAAS_ADMIN_CHECKOUT_PLANS
}

export const SAAS_ADMIN_CHECKOUT_PLANS: readonly SaasAdminCheckoutPlan[] = getSaasAdminCheckoutPlans()

/** Formules présentées sur la page avec l'ancienne grille (achetables ou « Bientôt disponible »). */
export const SAAS_ADMIN_DISPLAY_PLANS = ["PRO", "BUSINESS", "ENTERPRISE"] as const satisfies readonly SubscriptionPlan[]

export function isSaasAdminCheckoutPlan(value: unknown, singleOffer: boolean = OFFRE_UNIQUE): value is SaasAdminCheckoutPlan {
  return (getSaasAdminCheckoutPlans(singleOffer) as readonly unknown[]).includes(value)
}

export function parseSaasAdminCheckoutPlan(value: unknown, singleOffer: boolean = OFFRE_UNIQUE): SaasAdminCheckoutPlan {
  if (typeof value === "string" && isSaasAdminCheckoutPlan(value, singleOffer)) return value
  throw new SubscriptionError("PLAN_NOT_SUBSCRIBABLE", "Cette formule n'est pas disponible à la souscription.")
}

/**
 * L112 — périodicité demandée par le navigateur, revalidée ici : "month" par défaut ; "year" seulement pour l'offre
 * unique ET si son Price est configuré (sinon refus clair, avant tout appel Stripe).
 */
export function parseSaasAdminCheckoutInterval(
  value: unknown,
  env: Record<string, string | undefined> = process.env,
  singleOffer: boolean = OFFRE_UNIQUE,
): BillingInterval {
  if (value === undefined || value === null || value === "" || value === "month") return "month"
  if (value === "year" && singleOffer) {
    // Le tarif de l'entreprise n'est pas encore connu ici : le Checkout contrôle ensuite le Price exact.
    if (!isAllInYearlyConfigured(env, true) && !isAllInYearlyConfigured(env, false)) {
      throw new SubscriptionError("CONFIG", "L'offre annuelle n'est pas disponible pour le moment.")
    }
    return "year"
  }
  throw new SubscriptionError("PLAN_NOT_SUBSCRIBABLE", "Cette périodicité n'est pas disponible.")
}

/** Contexte serveur minimal (issu de requireCompanyMember, jamais du navigateur). */
export interface SaasAdminMember {
  role: string
  tenant: { id: number; slug: string }
}

export const SAAS_ADMIN_PATH = "/admin/abonnement"
export const SAAS_ADMIN_RETURN_PATH = "/admin/abonnement/retour"

export function buildSaasAdminUrls(slug: string) {
  return {
    page: withTenant(SAAS_ADMIN_PATH, slug),
    success: withTenant(SAAS_ADMIN_RETURN_PATH, slug),
    cancel: withTenant(`${SAAS_ADMIN_PATH}?annule=1`, slug),
    portalReturn: withTenant(SAAS_ADMIN_PATH, slug),
  }
}

function assertOwner(member: SaasAdminMember) {
  if (member.role !== "OWNER") {
    throw new SubscriptionError("NOT_OWNER", "Seul le propriétaire de l'entreprise peut gérer l'abonnement.")
  }
}

/** Démarre le Checkout SaaS : validation formule + rôle AVANT tout appel Stripe. */
export async function startSaasAdminCheckout(
  input: { member: SaasAdminMember; plan: unknown; interval?: unknown; origin: string },
  deps: SubscriptionCheckoutDeps,
): Promise<{ url: string }> {
  const singleOffer = deps.singleOffer ?? OFFRE_UNIQUE
  const plan = parseSaasAdminCheckoutPlan(input.plan, singleOffer)
  const interval = parseSaasAdminCheckoutInterval(input.interval, deps.env ?? process.env, singleOffer)
  assertOwner(input.member)
  const urls = buildSaasAdminUrls(input.member.tenant.slug)
  return createSubscriptionCheckout(
    {
      companyId: input.member.tenant.id,
      role: input.member.role,
      plan,
      interval,
      successUrl: `${input.origin}${urls.success}`,
      cancelUrl: `${input.origin}${urls.cancel}`,
    },
    deps,
  )
}

/** Ouvre le Customer Portal Stripe du tenant serveur (Customer vérifié par le moteur). */
export async function openSaasAdminPortal(
  input: { member: SaasAdminMember; origin: string },
  deps: SubscriptionPortalDeps,
): Promise<{ url: string }> {
  assertOwner(input.member)
  return createSubscriptionPortalSession(
    {
      companyId: input.member.tenant.id,
      role: input.member.role,
      returnUrl: `${input.origin}${buildSaasAdminUrls(input.member.tenant.slug).portalReturn}`,
    },
    deps,
  )
}

/** L89 — reprend l'abonnement en pause du tenant serveur. */
export async function resumeSaasAdminSubscription(
  input: { member: SaasAdminMember },
  deps: SubscriptionResumeDeps,
): Promise<{ invoiceUrl?: string }> {
  assertOwner(input.member)
  return resumePausedSubscription({ companyId: input.member.tenant.id, role: input.member.role }, deps)
}

/* ------------------------------- Affichage -------------------------------- */

export function getFreePlanDisplay() {
  return { name: BILLING_PLANS.FREE.commercialName, monthlyPriceCents: BILLING_PLANS.FREE.monthlyPriceCents }
}

/** L112 : avec l'offre unique, tout abonnement payant (ancien ou nouveau) s'affiche « DetailFlow ». */
export function describeCurrentSaasPlanName(licensePlan: string | null, singleOffer: boolean = OFFRE_UNIQUE): string {
  if (isSubscriptionPlan(licensePlan)) {
    return singleOffer ? ALL_IN_OFFER_NAME : describeSubscriptionPlan(licensePlan as SubscriptionPlan).name
  }
  return getFreePlanDisplay().name
}

/**
 * L112 — abonné payant à un ANCIEN prix (tout Price autre que ceux de l'offre unique) : il garde son prix et
 * reçoit tous les droits. Lu uniquement depuis l'état en base synchronisé par le webhook.
 */
export function isLegacyPriceSubscriber(
  company: Pick<CompanyBillingState, "stripeSubscriptionId" | "subscriptionPriceId" | "licensePlan">,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!company.stripeSubscriptionId || !isSubscriptionPlan(company.licensePlan)) return false
  return resolveAllInIntervalForPriceId(company.subscriptionPriceId, env) === null
}

/** Affichage de l'offre unique dans « Mon abonnement » : le tarif que le Checkout facturera à cette entreprise. */
export function getAllInOfferDisplay(
  env: Record<string, string | undefined> = process.env,
  company: Pick<CompanyBillingState, "createdAt" | "subscriptionStartedAt"> | null = null,
  now: Date = new Date(),
  launch: boolean = isLaunchPriceEligible(company, now),
) {
  return {
    name: ALL_IN_OFFER_NAME,
    monthlyPriceCents: getAllInPriceConfig("month", launch).unitAmount,
    // L89 : sans Price mensuel configuré, l'offre s'affiche « Bientôt disponible ».
    monthlyAvailable: isValidStripePriceId(env[getAllInPriceConfig("month", launch).stripePriceEnv]?.trim()),
    yearlyPriceCents: getAllInPriceConfig("year", launch).unitAmount,
    yearlyAvailable: isAllInYearlyConfigured(env, launch),
  }
}

/** « Mon abonnement » : même règle de tarif que le Checkout ; `null` si elle est invérifiable (aucun prix affiché). */
export async function loadAllInOfferDisplay(
  env: Record<string, string | undefined>,
  company: CompanyBillingState | null,
  getStripeClient: () => Pick<SubscriptionCheckoutStripeClient, "customers" | "invoices">,
  now: Date = new Date(),
) {
  if (!company) return getAllInOfferDisplay(env, company, now)
  try {
    return getAllInOfferDisplay(env, company, now, await resolveLaunchPriceEligibility(company, now, getStripeClient))
  } catch (error) {
    if (error instanceof SubscriptionError) return null
    throw error
  }
}

export type SaasStatusBadge = { label: string; tone: "default" | "secondary" | "destructive" | "outline" }

export function describeSaasStatusBadges(
  company: Pick<CompanyBillingState, "subscriptionStatus" | "cancelAtPeriodEnd">,
): SaasStatusBadge[] {
  const badges: SaasStatusBadge[] = []
  switch (company.subscriptionStatus) {
    case "trialing":
      badges.push({ label: "Essai gratuit", tone: "secondary" })
      break
    case "active":
      badges.push({ label: "Actif", tone: "default" })
      break
    case "past_due":
    case "unpaid":
      badges.push({ label: "Paiement à régulariser", tone: "destructive" })
      break
    case "paused":
      badges.push({ label: "En pause", tone: "outline" })
      break
    default:
      if (company.subscriptionStatus) badges.push({ label: "Confirmation en cours", tone: "outline" })
  }
  if (company.cancelAtPeriodEnd) badges.push({ label: "Résiliation programmée", tone: "outline" })
  return badges
}

export function describeSaasPeriodEndLabel(
  company: Pick<CompanyBillingState, "subscriptionStatus" | "cancelAtPeriodEnd">,
): string {
  if (company.cancelAtPeriodEnd) return "Fin de l'abonnement"
  if (company.subscriptionStatus === "trialing") return "Fin de l'essai gratuit"
  return "Prochaine échéance"
}

/* ------------------------------ Page retour ------------------------------- */

export const RETURN_POLL_INTERVAL_MS = 2500
export const RETURN_POLL_MAX_ATTEMPTS = 12

export function shouldPollSubscriptionReturn(state: SubscriptionReturnState): boolean {
  return state === "pending"
}
