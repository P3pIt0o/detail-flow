/**
 * Socle central des licences DetailFlow — TYPES & CONSTANTES.
 *
 * Fichier PUR (aucun import serveur / DB) : importable côté serveur, dans les
 * tests, et pour un affichage sûr. Toutes les valeurs autorisées sont des
 * constantes `as const` doublées de type-guards utilisés pour la validation
 * stricte des entrées (aucune valeur du navigateur n'est jamais fiable).
 */

/* ------------------------------- Plans ----------------------------------- */

export const LICENSE_PLANS = ["FREE", "ESSENTIAL", "PRO", "BUSINESS", "ENTERPRISE", "FOUNDER"] as const
export type LicensePlan = (typeof LICENSE_PLANS)[number]

/* ---------------------------- Générations -------------------------------- */
// Extensible plus tard à "SUBSCRIPTION_V2" (NON implémenté dans cette étape).
export const LICENSE_GENERATIONS = ["LIFETIME_V1"] as const
export type LicenseGeneration = (typeof LICENSE_GENERATIONS)[number]

/* ---------------------------- Fonctionnalités ---------------------------- */

export const FEATURE_KEYS = [
  "website",
  "online_booking",
  "online_payments",
  "sms",
  "automations",
  // LOT D — automatisations orientées client, features dédiées (accordées à
  // PRO/BUSINESS/FOUNDER). Séparées de `automations` pour une répartition fine.
  "email_reminders",
  "review_requests",
  "business_stats",
  "expense_management",
  "profitability_analysis",
  "advanced_reporting",
  "marketing",
  // LOT 2 — CRM prospects (leads). Accordé à BUSINESS/ENTERPRISE/FOUNDER.
  "leads_crm",
  "early_access",
  // Abonnements d'entretien vendus par le tenant à SES clients (Stripe Connect).
  // Fonctionnalité de BASE (tous les plans) : capacité différenciée par
  // `maxActiveCustomerSubscriptions` + commission (lib/customer-subscriptions).
  "customer_subscriptions",
  // L100 — Campagnes pub (préparer, lancer à la main sur Meta, mesurer).
  // Accordé via BUSINESS_FEATURES (BUSINESS, ENTERPRISE, FOUNDER).
  "ad_campaigns",
  // L90 — campagnes e-mail / SMS vers ses clients. Accordé à BUSINESS/ENTERPRISE
  // (FOUNDER par génération). Envoi SMS : exige AUSSI `sms`.
  "client_campaigns",
  // L125 — assistant Flow. Ouvert à TOUS les plans pour l'instant (décision de
  // Clément, 29/11) ; une formule « avec Flow » pourra le restreindre plus tard.
  "flow",
  // L92 — domaine personnalisé de la page professionnelle (BUSINESS, ENTERPRISE ;
  // FOUNDER par construction). Contrôlé côté serveur (lib/custom-domains).
  "custom_domain",
  // L112 — facture électronique. Droit réservé à l'offre payante.
  "e_invoicing",
  // L93 — comptes collaborateurs : ENTERPRISE (FOUNDER par génération). Les anciens PRO/BUSINESS ne l'ont pas (fiche L93).
  "team_members",
  // L121 — prospection de clients pros (recherche, suivi, relance après devis).
  // Offres payantes : PRO, BUSINESS, ENTERPRISE (FOUNDER dérivé).
  "pro_prospecting",
] as const
export type FeatureKey = (typeof FEATURE_KEYS)[number]

/* -------------------------------- Limites -------------------------------- */

export const LIMIT_KEYS = [
  "maxCustomers",
  "maxVehicles",
  "maxQuotesPerMonth",
  "maxInvoicesPerMonth",
  "maxActiveCustomerSubscriptions",
  // L112 — membres de l'équipe, propriétaire compris (contrôle serveur via canCreateWithinLimit, écran : L93).
  "maxTeamMembers",
] as const
export type LimitKey = (typeof LIMIT_KEYS)[number]

/** `null` = illimité (convention explicite, aucune valeur magique type 999999). */
export type LimitValue = number | null

/* ---------------------------- États d'override --------------------------- */
// INHERIT n'est jamais persisté en base : c'est l'ABSENCE de ligne d'override.
export const OVERRIDE_STATES = ["INHERIT", "ENABLED", "DISABLED"] as const
export type OverrideState = (typeof OVERRIDE_STATES)[number]

/** États réellement stockables (INHERIT = suppression de l'override). */
export const STORED_OVERRIDE_STATES = ["ENABLED", "DISABLED"] as const
export type StoredOverrideState = (typeof STORED_OVERRIDE_STATES)[number]

/* --------------------------- Origines d'override ------------------------- */

export const OVERRIDE_SOURCES = [
  "PURCHASED",
  "GIFT",
  "TRIAL",
  "FOUNDER",
  "COMMERCIAL_GESTURE",
  "MANUAL",
] as const
export type OverrideSource = (typeof OVERRIDE_SOURCES)[number]

/* ------------------------------ Audit log -------------------------------- */

export const LICENSE_AUDIT_ACTIONS = [
  "LICENSE_CHANGED",
  "FEATURE_ENABLED",
  "FEATURE_DISABLED",
  "FEATURE_TRIAL_STARTED",
  "FEATURE_OVERRIDE_REMOVED",
] as const
export type LicenseAuditAction = (typeof LICENSE_AUDIT_ACTIONS)[number]

/* ------------------------------ Type guards ------------------------------ */
// Utilisés pour REJETER toute valeur arbitraire venant du client.

export function isLicensePlan(v: unknown): v is LicensePlan {
  return typeof v === "string" && (LICENSE_PLANS as readonly string[]).includes(v)
}
export function isLicenseGeneration(v: unknown): v is LicenseGeneration {
  return typeof v === "string" && (LICENSE_GENERATIONS as readonly string[]).includes(v)
}
export function isFeatureKey(v: unknown): v is FeatureKey {
  return typeof v === "string" && (FEATURE_KEYS as readonly string[]).includes(v)
}
export function isLimitKey(v: unknown): v is LimitKey {
  return typeof v === "string" && (LIMIT_KEYS as readonly string[]).includes(v)
}
export function isOverrideState(v: unknown): v is OverrideState {
  return typeof v === "string" && (OVERRIDE_STATES as readonly string[]).includes(v)
}
export function isOverrideSource(v: unknown): v is OverrideSource {
  return typeof v === "string" && (OVERRIDE_SOURCES as readonly string[]).includes(v)
}
