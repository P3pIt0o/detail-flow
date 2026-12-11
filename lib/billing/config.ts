/**
 * DetailFlow — Couche de configuration STRIPE BILLING (abonnements mensuels).
 *
 * RÔLE : faire le lien, en un seul endroit, entre :
 *   - le plan technique de licence (`LicensePlan`)  — À QUOI le tenant a droit
 *   - le nom commercial public                       — ce que voit le client
 *   - le prix mensuel (en centimes)                  — montant facturé
 *   - le nom de la variable d'environnement Stripe   — où lire le Price ID réel
 *   - gratuit vs payant                              — présence d'un abonnement
 *
 * IMPORTANT — séparations strictes :
 *   1. `billingMode` (COMMENT on paie) ≠ `licensePlan` (À QUOI on a droit).
 *      Ce fichier ne dérive JAMAIS l'un depuis l'autre.
 *   2. Stripe BILLING (abonnement du detailer à DetailFlow) ≠ Stripe CONNECT
 *      (paiements encaissés par le detailer auprès de ses clients).
 *      Ce fichier ne référence AUCUNE donnée Connect (stripeAccountId,
 *      application_fee_amount, commissions…). Ne rien importer de lib/payments.
 *
 * CE FICHIER NE FAIT AUCUN APPEL STRIPE. Il ne lit que des noms de variables et,
 * pour les resolvers d'exécution, la valeur `price_...` déjà présente dans
 * l'environnement serveur. Les Price IDs réels ne sont jamais codés en dur.
 *
 * Fichier PUR (aucun import serveur/DB) : importable par les tests, le futur
 * Checkout (S2.x) et le futur webhook Billing. Les Price IDs proviennent de
 * variables NON `NEXT_PUBLIC_*` : ils ne sont donc jamais exposés au client.
 */

import type { LicensePlan } from "@/lib/licensing/types"
import {
  ALL_IN_MONTHLY_PRICE_CENTS,
  ALL_IN_OFFER_NAME,
  ALL_IN_REGULAR_MONTHLY_PRICE_CENTS,
  ALL_IN_REGULAR_YEARLY_PRICE_CENTS,
  ALL_IN_YEARLY_PRICE_CENTS,
  getLegacyCommercialPlanByLicensePlan,
} from "@/lib/pricing/plans"

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

/** Seuls ces plans techniques ont une configuration commerciale d'abonnement. */
export type BillingLicensePlan = Extract<LicensePlan, "FREE" | "PRO" | "BUSINESS" | "ENTERPRISE">

/** Intervalle de facturation récurrent. Anciennes formules : mensuel ; offre unique (L112) : mensuel ou annuel. */
export type BillingInterval = "month" | "year"

export type BillingPlanConfig = {
  /** Plan technique du moteur de licences. */
  readonly licensePlan: BillingLicensePlan
  /** Nom commercial public affiché au client. */
  readonly commercialName: string
  /** Prix mensuel en centimes d'euro (0 pour le plan gratuit). */
  readonly monthlyPriceCents: number
  /** Devise ISO (minuscule, format attendu par Stripe). */
  readonly currency: "eur"
  /** Intervalle récurrent, ou `null` pour le plan gratuit (aucun abonnement). */
  readonly interval: BillingInterval | null
  /**
   * Nom de la variable d'environnement contenant le Price ID Stripe
   * (`price_...`). `null` pour le plan gratuit (aucun Price récurrent).
   * On stocke le NOM de la variable, jamais la valeur — voir resolvers.
   */
  readonly stripePriceEnv: string | null
  /**
   * `lookup_key` Stripe stable, utilisé par le script de setup pour retrouver
   * un Price existant et rester idempotent. `null` pour le plan gratuit.
   */
  readonly lookupKey: string | null
  /** `true` si le plan implique un abonnement Stripe payant. */
  readonly isPaid: boolean
}

/* -------------------------------------------------------------------------- */
/*  Noms de variables d'environnement (source unique)                         */
/* -------------------------------------------------------------------------- */

/**
 * Erreur dédiée aux problèmes de configuration Billing : variable manquante,
 * plan/price inconnu, Price ID mal formé, ou unicité violée. Permet aux
 * appelants de la distinguer clairement d'une erreur réseau/Stripe.
 */
export class BillingConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "BillingConfigError"
  }
}

/**
 * Un Price ID Stripe valide est une chaîne non vide commençant par `price_`.
 * Rejette explicitement `prod_...`, une clé (`sk_...`), une valeur vide ou tout
 * format inconnu. Ne fait AUCUN appel réseau — simple contrôle de forme.
 */
export function isValidStripePriceId(value: unknown): value is string {
  return typeof value === "string" && value.trim().startsWith("price_")
}

export const STRIPE_PRICE_ENV = {
  PRO: "STRIPE_PRICE_INDEPENDANT_MONTHLY",
  BUSINESS: "STRIPE_PRICE_PERFORMANCE_MONTHLY",
  ENTERPRISE: "STRIPE_PRICE_EQUIPE_MONTHLY",
  /** L112 — offre unique « DetailFlow ». */
  ALL_IN_MONTHLY: "STRIPE_PRICE_ALL_IN_MONTHLY",
  ALL_IN_YEARLY: "STRIPE_PRICE_ALL_IN_YEARLY",
  /** L138 — inscriptions à partir de la bascule (`LAUNCH_PRICE_ENDS_AT`). */
  ALL_IN_MONTHLY_REGULAR: "STRIPE_PRICE_ALL_IN_MONTHLY_49",
  ALL_IN_YEARLY_REGULAR: "STRIPE_PRICE_ALL_IN_YEARLY_490",
} as const

/**
 * Variables d'env Price des ANCIENNES formules : toujours obligatoires (sinon les renouvellements des anciens
 * abonnés ne sont plus reconnus par le webhook). Les deux Prices de l'offre unique sont contrôlés à part.
 */
export const REQUIRED_STRIPE_PRICE_ENVS: readonly string[] = [
  STRIPE_PRICE_ENV.PRO,
  STRIPE_PRICE_ENV.BUSINESS,
  STRIPE_PRICE_ENV.ENTERPRISE,
] as const

/* -------------------------------------------------------------------------- */
/*  Configuration commerciale (source de vérité Billing)                      */
/* -------------------------------------------------------------------------- */

/**
 * Mapping LicensePlan → configuration d'abonnement Stripe Billing.
 *
 * NB : les plans `ESSENTIAL` et `FOUNDER` du moteur de licences ne font PAS
 * partie de la grille d'abonnement mensuel et n'ont donc pas d'entrée ici.
 * `getBillingPlanConfig` renvoie `null` pour eux (aucun fallback silencieux).
 */
/**
 * Métadonnées PROPRES À STRIPE de chaque plan. Le nom commercial et le prix
 * mensuel ne sont PAS dupliqués ici : ils proviennent de la source unique
 * `lib/pricing/plans.ts` (voir `buildBillingPlanConfig`). Cette couche ne
 * conserve que ce qui est spécifique à la facturation Stripe.
 */
type StripeBillingMeta = Pick<BillingPlanConfig, "currency" | "interval" | "stripePriceEnv" | "lookupKey" | "isPaid">

const STRIPE_BILLING_META: Readonly<Record<BillingLicensePlan, StripeBillingMeta>> = {
  FREE: { currency: "eur", interval: null, stripePriceEnv: null, lookupKey: null, isPaid: false },
  PRO: {
    currency: "eur",
    interval: "month",
    stripePriceEnv: STRIPE_PRICE_ENV.PRO,
    lookupKey: "detailflow_independant_monthly",
    isPaid: true,
  },
  BUSINESS: {
    currency: "eur",
    interval: "month",
    stripePriceEnv: STRIPE_PRICE_ENV.BUSINESS,
    lookupKey: "detailflow_performance_monthly",
    isPaid: true,
  },
  ENTERPRISE: {
    currency: "eur",
    interval: "month",
    stripePriceEnv: STRIPE_PRICE_ENV.ENTERPRISE,
    lookupKey: "detailflow_equipe_monthly",
    isPaid: true,
  },
} as const

/**
 * Fusionne la source commerciale unique (nom public + prix mensuel en centimes,
 * définis dans `lib/pricing/plans.ts`) avec les métadonnées Stripe ci-dessus.
 * Fail-closed : si aucune offre commerciale n'existe pour le plan, on lève une
 * erreur explicite au chargement plutôt que d'inventer un nom/prix.
 */
function buildBillingPlanConfig(plan: BillingLicensePlan): BillingPlanConfig {
  // L112 : toujours l'ANCIENNE offre (nom + montant) — ce sont les anciens Prices Stripe, gardés par les abonnés.
  const commercial = getLegacyCommercialPlanByLicensePlan(plan)
  if (!commercial) {
    throw new BillingConfigError(
      `Aucune offre commerciale (lib/pricing/plans.ts) pour le plan « ${plan} » : nom/prix introuvables.`,
    )
  }
  return {
    licensePlan: plan,
    commercialName: commercial.name,
    monthlyPriceCents: commercial.monthlyPriceCents,
    ...STRIPE_BILLING_META[plan],
  }
}

export const BILLING_PLANS: Readonly<Record<BillingLicensePlan, BillingPlanConfig>> = {
  FREE: buildBillingPlanConfig("FREE"),
  PRO: buildBillingPlanConfig("PRO"),
  BUSINESS: buildBillingPlanConfig("BUSINESS"),
  ENTERPRISE: buildBillingPlanConfig("ENTERPRISE"),
} as const

/** Les seuls plans payants nécessitant un Product/Price Stripe (ordre stable). */
export const PAID_BILLING_PLANS: readonly BillingLicensePlan[] = ["PRO", "BUSINESS", "ENTERPRISE"] as const

/* -------------------------------------------------------------------------- */
/*  Helpers purs (aucun accès environnement)                                  */
/* -------------------------------------------------------------------------- */

export function isBillingLicensePlan(plan: unknown): plan is BillingLicensePlan {
  return plan === "FREE" || plan === "PRO" || plan === "BUSINESS" || plan === "ENTERPRISE"
}

/**
 * Configuration Billing d'un plan, ou `null` si le plan n'a pas d'abonnement
 * modélisé (ESSENTIAL, FOUNDER, ou valeur inconnue). JAMAIS d'exception ni de
 * fallback : l'appelant décide explicitement quoi faire d'un `null`.
 */
export function getBillingPlanConfig(plan: LicensePlan): BillingPlanConfig | null {
  return isBillingLicensePlan(plan) ? BILLING_PLANS[plan] : null
}

/** Nom de la variable d'env Price d'un plan (pur), ou `null` si gratuit/inconnu. */
export function getStripePriceEnvForPlan(plan: LicensePlan): string | null {
  return getBillingPlanConfig(plan)?.stripePriceEnv ?? null
}

/* -------------------------------------------------------------------------- */
/*  Resolvers d'exécution (lecture de l'environnement serveur)                */
/* -------------------------------------------------------------------------- */
/*
 * Ces fonctions lisent des Price IDs (`price_...`) depuis process.env. Elles
 * ne sont appelées que côté serveur (Checkout / webhook des lots suivants) et
 * ne renvoient jamais de valeur par défaut : une configuration incomplète ou
 * un identifiant inconnu lève une erreur explicite. Le navigateur ne décide
 * JAMAIS d'un plan, d'un montant ou d'un Price ID.
 */

type EnvLike = Record<string, string | undefined>

function readEnv(env: EnvLike, name: string): string | null {
  const value = env[name]
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
}

/**
 * PLAN → PRICE ID. Résout le Price ID Stripe d'un plan PAYANT.
 *
 * - FREE (ou plan sans abonnement) → erreur : aucun Price attendu, jamais de
 *   fallback vers un Price arbitraire.
 * - Variable d'environnement absente → erreur explicite (jamais silencieux).
 */
export function resolveStripePriceIdForPlan(plan: LicensePlan, env: EnvLike = process.env): string {
  const config = getBillingPlanConfig(plan)
  if (!config) {
    throw new BillingConfigError(`Plan « ${plan} » sans configuration d'abonnement : aucun Price Stripe.`)
  }
  if (!config.isPaid || !config.stripePriceEnv) {
    throw new BillingConfigError(
      `Plan « ${plan} » (${config.commercialName}) est gratuit : aucun Price Stripe à résoudre.`,
    )
  }
  const priceId = readEnv(env, config.stripePriceEnv)
  if (!priceId) {
    throw new BillingConfigError(
      `Variable d'environnement « ${config.stripePriceEnv} » manquante pour le plan « ${plan} » (${config.commercialName}).`,
    )
  }
  if (!isValidStripePriceId(priceId)) {
    throw new BillingConfigError(
      `Variable « ${config.stripePriceEnv} » = « ${priceId} » n'est pas un Price ID Stripe valide (doit commencer par « price_ »).`,
    )
  }
  return priceId
}

/**
 * PRICE ID → PLAN (resolver inverse, utilisé plus tard par le webhook Billing).
 *
 * Construit la table inverse à partir des variables d'environnement présentes
 * puis résout le plan. Un Price ID inconnu → erreur explicite. JAMAIS de plan
 * par défaut (ni FREE, ni BUSINESS).
 */
export function resolvePlanForStripePriceId(priceId: string, env: EnvLike = process.env): BillingLicensePlan {
  const normalized = typeof priceId === "string" ? priceId.trim() : ""
  if (!normalized) {
    throw new BillingConfigError("Price ID vide : impossible de résoudre un plan.")
  }
  for (const plan of PAID_BILLING_PLANS) {
    const envName = BILLING_PLANS[plan].stripePriceEnv
    if (envName && readEnv(env, envName) === normalized) {
      return plan
    }
  }
  // L112 : les Prices de l'offre unique (lancement et suivants) donnent les droits du plan ENTERPRISE.
  if (resolveAllInIntervalForPriceId(normalized, env)) return ALL_IN_PRICE_CONFIG.month.licensePlan
  throw new BillingConfigError(`Price ID « ${normalized} » inconnu : aucun plan DetailFlow correspondant.`)
}

/**
 * Validation stricte au démarrage d'un flux Billing : toutes les variables
 * Price payantes doivent être présentes. Lève une erreur listant les manquantes
 * (jamais de démarrage partiel silencieux). N'est PAS appelée au chargement de
 * l'app : uniquement à l'entrée d'un flux qui en dépend (Checkout, futurs lots).
 */
export function assertBillingPricesConfigured(env: EnvLike = process.env): void {
  const missing: string[] = []
  const invalid: string[] = []
  const present: Array<{ name: string; value: string }> = []

  for (const name of REQUIRED_STRIPE_PRICE_ENVS) {
    const value = readEnv(env, name)
    if (value === null) {
      missing.push(name)
    } else if (!isValidStripePriceId(value)) {
      invalid.push(name)
    } else {
      present.push({ name, value })
    }
  }
  // L112 : Prices de l'offre unique, facultatifs ici (contrôlés au Checkout) mais jamais mal formés ni partagés.
  for (const { stripePriceEnv: name } of allInPriceConfigs()) {
    const value = readEnv(env, name)
    if (value === null) continue
    if (!isValidStripePriceId(value)) invalid.push(name)
    else present.push({ name, value })
  }

  if (missing.length > 0) {
    throw new BillingConfigError(`Configuration Stripe Billing incomplète — variables manquantes : ${missing.join(", ")}.`)
  }
  if (invalid.length > 0) {
    throw new BillingConfigError(
      `Configuration Stripe Billing invalide — Price IDs mal formés (doivent commencer par « price_ ») : ${invalid.join(", ")}.`,
    )
  }

  // Chaque plan payant DOIT pointer vers un Price ID DISTINCT (jamais partagé).
  const seen = new Map<string, string>()
  for (const { name, value } of present) {
    const previous = seen.get(value)
    if (previous) {
      throw new BillingConfigError(
        `Price IDs Stripe dupliqués : « ${previous} » et « ${name} » partagent le même identifiant « ${value} ».`,
      )
    }
    seen.set(value, name)
  }
}

/* -------------------------------------------------------------------------- */
/*  L112 — Offre unique « DetailFlow » (39 €/mois, 390 €/an)                  */
/* -------------------------------------------------------------------------- */

export const ALL_IN_INTERVALS: readonly BillingInterval[] = ["month", "year"] as const

export type AllInPriceConfig = {
  readonly licensePlan: "ENTERPRISE"
  readonly commercialName: string
  readonly interval: BillingInterval
  readonly unitAmount: number
  readonly currency: "eur"
  readonly stripePriceEnv: string
}

/** Montants lus depuis la source unique `lib/pricing/plans.ts` ; aucun Price ID en dur. */
export const ALL_IN_PRICE_CONFIG: Readonly<Record<BillingInterval, AllInPriceConfig>> = {
  month: {
    licensePlan: "ENTERPRISE",
    commercialName: ALL_IN_OFFER_NAME,
    interval: "month",
    unitAmount: ALL_IN_MONTHLY_PRICE_CENTS,
    currency: "eur",
    stripePriceEnv: STRIPE_PRICE_ENV.ALL_IN_MONTHLY,
  },
  year: {
    licensePlan: "ENTERPRISE",
    commercialName: ALL_IN_OFFER_NAME,
    interval: "year",
    unitAmount: ALL_IN_YEARLY_PRICE_CENTS,
    currency: "eur",
    stripePriceEnv: STRIPE_PRICE_ENV.ALL_IN_YEARLY,
  },
}

export function isBillingInterval(value: unknown): value is BillingInterval {
  return value === "month" || value === "year"
}

/** L138 — mêmes offres au prix des inscriptions faites après la bascule. */
const ALL_IN_REGULAR_PRICE_CONFIG: Readonly<Record<BillingInterval, AllInPriceConfig>> = {
  month: {
    ...ALL_IN_PRICE_CONFIG.month,
    unitAmount: ALL_IN_REGULAR_MONTHLY_PRICE_CENTS,
    stripePriceEnv: STRIPE_PRICE_ENV.ALL_IN_MONTHLY_REGULAR,
  },
  year: {
    ...ALL_IN_PRICE_CONFIG.year,
    unitAmount: ALL_IN_REGULAR_YEARLY_PRICE_CENTS,
    stripePriceEnv: STRIPE_PRICE_ENV.ALL_IN_YEARLY_REGULAR,
  },
}

/** `launch` : l'entreprise a droit au prix de lancement (`isLaunchPriceEligible`). */
export function getAllInPriceConfig(interval: BillingInterval, launch: boolean): AllInPriceConfig {
  return (launch ? ALL_IN_PRICE_CONFIG : ALL_IN_REGULAR_PRICE_CONFIG)[interval]
}

/** Les quatre Prices de l'offre unique (reconnaissance webhook et contrôles de configuration). */
function allInPriceConfigs(): AllInPriceConfig[] {
  return [ALL_IN_PRICE_CONFIG, ALL_IN_REGULAR_PRICE_CONFIG].flatMap((table) => ALL_IN_INTERVALS.map((i) => table[i]))
}

/** Price ID de l'offre unique. Absent ou mal formé → erreur claire, jamais un autre prix. */
export function resolveAllInPriceId(interval: BillingInterval, env: EnvLike = process.env, launch = true): string {
  const config = getAllInPriceConfig(interval, launch)
  const priceId = readEnv(env, config.stripePriceEnv)
  if (!priceId) {
    throw new BillingConfigError(
      interval === "year"
        ? "L'offre annuelle n'est pas disponible pour le moment."
        : `Variable d'environnement « ${config.stripePriceEnv} » manquante pour l'offre ${config.commercialName}.`,
    )
  }
  if (!isValidStripePriceId(priceId)) {
    throw new BillingConfigError(
      `Variable « ${config.stripePriceEnv} » n'est pas un Price ID Stripe valide (doit commencer par « price_ »).`,
    )
  }
  return priceId
}

/** L'offre annuelle n'est proposée (et acceptée) que si le Price du tarif concerné est configuré. */
export function isAllInYearlyConfigured(env: EnvLike = process.env, launch = true): boolean {
  return isValidStripePriceId(readEnv(env, getAllInPriceConfig("year", launch).stripePriceEnv))
}

/** Intervalle si `priceId` est un Price de l'offre unique, sinon `null`. */
export function resolveAllInIntervalForPriceId(
  priceId: string | null | undefined,
  env: EnvLike = process.env,
): BillingInterval | null {
  const normalized = typeof priceId === "string" ? priceId.trim() : ""
  if (!normalized) return null
  return allInPriceConfigs().find((c) => readEnv(env, c.stripePriceEnv) === normalized)?.interval ?? null
}

/**
 * L101 — Montant annuel (centimes) du Price annuel de l'offre unique reconnu par `priceId`
 * (390 € lancement, 490 € tarif L138). Mensuel, inconnu ou vide : `null`.
 */
export function resolveAllInYearlyAmountForPriceId(
  priceId: string | null | undefined,
  env: EnvLike = process.env,
): number | null {
  const normalized = typeof priceId === "string" ? priceId.trim() : ""
  if (!normalized) return null
  const match = allInPriceConfigs().find((c) => c.interval === "year" && readEnv(env, c.stripePriceEnv) === normalized)
  return match ? match.unitAmount : null
}

/** L101 — Price IDs annuels configurés (lancement et tarif L138), pour sélectionner les abonnés annuels. */
export function listAllInYearlyPriceIds(env: EnvLike = process.env): string[] {
  const ids = allInPriceConfigs()
    .filter((c) => c.interval === "year")
    .map((c) => readEnv(env, c.stripePriceEnv))
    .filter((id): id is string => isValidStripePriceId(id))
  return [...new Set(ids)]
}
