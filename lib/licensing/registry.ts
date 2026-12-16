/**
 * Socle central des licences DetailFlow — REGISTRE & MATRICE.
 *
 * Fichier PUR (aucun prix, aucune logique commerciale, aucun accès DB). C'est
 * l'UNIQUE source de vérité des DROITS techniques. Les tarifs seront gérés dans
 * une couche commerciale/Stripe séparée (hors de ce moteur).
 */

import {
  type FeatureKey,
  type LimitKey,
  type LimitValue,
  type LicensePlan,
  type LicenseGeneration,
  FEATURE_KEYS,
} from "./types"
import { OFFRE_UNIQUE } from "@/lib/pricing/offer-mode"

/* ========================================================================= */
/*  COMMENT AJOUTER UNE FONCTIONNALITÉ PREMIUM DetailFlow                     */
/* ========================================================================= */
/*
 *  Toute nouvelle fonctionnalité premium DOIT suivre ce workflow, dans CET
 *  ordre, et de préférence dans une seule et même PR :
 *
 *    A. FeatureKey  — ajouter la clé dans FEATURE_KEYS (lib/licensing/types.ts).
 *    B. Registry    — l'enregistrer dans FEATURE_REGISTRY (ci-dessous).
 *    C. Matrix      — décider EXPLICITEMENT, plan par plan, dans PLAN_MATRIX :
 *                     FREE ? ESSENTIAL ? PRO ? BUSINESS ? ENTERPRISE ?
 *                     (FOUNDER est dérivé automatiquement de sa génération.)
 *    D. Server guard— vérifier côté serveur avec canUseFeature(companyId, key)
 *                     — JAMAIS `if (plan === "PRO")` dans une action métier.
 *    E. UI          — masquer / adapter l'interface (défense en profondeur,
 *                     jamais l'unique protection).
 *    F. Tests       — couvrir droits + non-régression des autres plans.
 *    G. Marketing   — SEULEMENT ensuite, refléter l'offre dans lib/pricing.
 *
 *  RÈGLE ABSOLUE : le marketing n'est JAMAIS la source de vérité des droits.
 *  Aucun plan ne dérive de « toutes les features » : ajouter une FeatureKey
 *  n'accorde AUCUN droit tant qu'une décision explicite n'est pas prise en (C).
 *  Pour déplacer une feature d'une offre à une autre, on modifie UNIQUEMENT
 *  PLAN_MATRIX — jamais les Server Actions, l'UI ou la base métier.
 */

/* -------------------------- Registre des features ------------------------ */

export type FeatureDefinition = {
  key: FeatureKey
  label: string
  /**
   * Génération à laquelle appartient la fonctionnalité. FOUNDER + LIFETIME_V1
   * ouvre AUTOMATIQUEMENT toutes les features de cette génération : ajouter une
   * feature LIFETIME_V1 ici l'accorde à Founder sans liste fragile à maintenir.
   */
  generation: LicenseGeneration
}

export const FEATURE_REGISTRY: Record<FeatureKey, FeatureDefinition> = {
  website: { key: "website", label: "Site vitrine", generation: "LIFETIME_V1" },
  online_booking: { key: "online_booking", label: "Réservation en ligne", generation: "LIFETIME_V1" },
  online_payments: { key: "online_payments", label: "Paiements en ligne", generation: "LIFETIME_V1" },
  sms: { key: "sms", label: "Module SMS", generation: "LIFETIME_V1" },
  automations: { key: "automations", label: "Automatisations avancées", generation: "LIFETIME_V1" },
  // LOT D — rappels RDV pro par email + demande d'avis Google après prestation.
  email_reminders: { key: "email_reminders", label: "Rappels de rendez-vous", generation: "LIFETIME_V1" },
  review_requests: { key: "review_requests", label: "Demandes d'avis Google", generation: "LIFETIME_V1" },
  business_stats: { key: "business_stats", label: "Statistiques métier", generation: "LIFETIME_V1" },
  expense_management: { key: "expense_management", label: "Gestion des dépenses", generation: "LIFETIME_V1" },
  profitability_analysis: {
    key: "profitability_analysis",
    label: "Analyse de rentabilité",
    generation: "LIFETIME_V1",
  },
  advanced_reporting: { key: "advanced_reporting", label: "Reporting avancé", generation: "LIFETIME_V1" },
  marketing: { key: "marketing", label: "Marketing & fidélisation", generation: "LIFETIME_V1" },
  // LOT 2 — CRM prospects (leads).
  leads_crm: { key: "leads_crm", label: "CRM prospects", generation: "LIFETIME_V1" },
  early_access: { key: "early_access", label: "Accès anticipé", generation: "LIFETIME_V1" },
  customer_subscriptions: {
    key: "customer_subscriptions",
    label: "Abonnements clients",
    generation: "LIFETIME_V1",
  },
  // L100 — Campagnes pub (phase 1, sans connexion à Meta).
  ad_campaigns: { key: "ad_campaigns", label: "Campagnes pub", generation: "LIFETIME_V1" },
  // L90 — campagnes et relances clients (Performance / Équipe).
  client_campaigns: { key: "client_campaigns", label: "Campagnes et relances clients", generation: "LIFETIME_V1" },
  // L125 — assistant Flow (ouvert à tous les plans, voir PLAN_MATRIX).
  flow: { key: "flow", label: "Assistant Flow", generation: "LIFETIME_V1" },
  // L92 — domaine personnalisé (BUSINESS, ENTERPRISE ; voir PLAN_MATRIX).
  custom_domain: { key: "custom_domain", label: "Domaine personnalisé", generation: "LIFETIME_V1" },
  // L112 — facture électronique.
  e_invoicing: { key: "e_invoicing", label: "Facture électronique", generation: "LIFETIME_V1" },
  // L93 — comptes collaborateurs (offre Équipe).
  team_members: { key: "team_members", label: "Comptes collaborateurs", generation: "LIFETIME_V1" },
  // L121 — prospection de clients pros.
  pro_prospecting: { key: "pro_prospecting", label: "Prospection pro", generation: "LIFETIME_V1" },
}

/* -------------------------- Registre des limites ------------------------- */

export type LimitDefinition = { key: LimitKey; label: string }

export const LIMIT_REGISTRY: Record<LimitKey, LimitDefinition> = {
  maxCustomers: { key: "maxCustomers", label: "Clients" },
  maxVehicles: { key: "maxVehicles", label: "Véhicules" },
  maxQuotesPerMonth: { key: "maxQuotesPerMonth", label: "Devis / mois" },
  maxInvoicesPerMonth: { key: "maxInvoicesPerMonth", label: "Factures / mois" },
  maxActiveCustomerSubscriptions: { key: "maxActiveCustomerSubscriptions", label: "Abonnements clients actifs" },
  maxTeamMembers: { key: "maxTeamMembers", label: "Membres de l'équipe" },
}

/* ----------------------------- Métadonnées plan -------------------------- */

export type PlanMeta = {
  label: string
  generation: LicenseGeneration
  /** Réservé à l'usage interne (jamais proposé publiquement). FOUNDER = true. */
  internalOnly: boolean
  /**
   * Commercialisable publiquement DÈS MAINTENANT. BUSINESS = false
   * (« coming soon » tant que ses fonctions premium ne sont pas opérationnelles),
   * FOUNDER = false (interne). Aucune UI/pricing n'est créée dans cette étape ;
   * ce drapeau prépare seulement le futur choix public.
   */
  purchasable: boolean
}

export const PLAN_META: Record<LicensePlan, PlanMeta> = {
  FREE: { label: "Free", generation: "LIFETIME_V1", internalOnly: false, purchasable: true },
  ESSENTIAL: { label: "Essential", generation: "LIFETIME_V1", internalOnly: false, purchasable: true },
  PRO: { label: "Pro", generation: "LIFETIME_V1", internalOnly: false, purchasable: true },
  // Existe techniquement mais NON commercialisable tant que premium pas prêt.
  BUSINESS: { label: "Business", generation: "LIFETIME_V1", internalOnly: false, purchasable: false },
  // Plan technique de l'offre commerciale « Équipe » (59,90 €/mois, prix
  // géré dans lib/pricing). Publiquement présenté (internalOnly: false) mais
  // PAS encore achetable en self-service (purchasable: false) : passera à true
  // quand équipe/agendas/permissions/checkout seront livrés.
  ENTERPRISE: { label: "Enterprise", generation: "LIFETIME_V1", internalOnly: false, purchasable: false },
  // Attribuable UNIQUEMENT par le super-admin. Jamais public.
  FOUNDER: { label: "Founder", generation: "LIFETIME_V1", internalOnly: true, purchasable: false },
}

/* ------------------------------- Matrice --------------------------------- */

export type PlanEntitlements = {
  features: Record<FeatureKey, boolean>
  limits: Record<LimitKey, LimitValue>
}

/** Toutes les features à `false` (base commune, évite les oublis). */
function noFeatures(): Record<FeatureKey, boolean> {
  return FEATURE_KEYS.reduce(
    (acc, k) => {
      acc[k] = false
      return acc
    },
    {} as Record<FeatureKey, boolean>,
  )
}

/** Active EXPLICITEMENT une liste de features (toutes les autres à `false`). */
function featuresFrom(keys: readonly FeatureKey[]): Record<FeatureKey, boolean> {
  const base = noFeatures()
  for (const k of keys) base[k] = true
  return base
}

/**
 * Droits EXPLICITES de BUSINESS (offre commerciale « Ultime »).
 *
 * IMPORTANT : liste volontairement EXHAUSTIVE. BUSINESS ne dérive PLUS de
 * `allFeatures()` : l'ajout d'une future FeatureKey (ex. team_management)
 * n'est donc JAMAIS accordé automatiquement à BUSINESS. Chaque nouvelle
 * feature exige une décision explicite plan par plan (cf. en-tête du fichier).
 *
 * Contenu = droits ACTUELS de BUSINESS préservés à l'identique : toutes les
 * features premium SAUF `early_access` (réservé à FOUNDER).
 */
export const BUSINESS_FEATURES: readonly FeatureKey[] = [
  "website",
  "online_booking",
  "online_payments",
  "sms",
  "automations",
  "email_reminders",
  "review_requests",
  "business_stats",
  "expense_management",
  "profitability_analysis",
  "advanced_reporting",
  "marketing",
  // LOT 2 — CRM prospects : fonctionnalité de l'offre « Ultime » (BUSINESS).
  "leads_crm",
  // Fonctionnalité de base (tous plans) — capacité illimitée pour BUSINESS.
  "customer_subscriptions",
  // L100 — Campagnes pub (« Marketing avancé » de Performance, décision du 27/11).
  "ad_campaigns",
  // L90 — campagnes et relances clients (offre Performance).
  "client_campaigns",
  // L125 — assistant Flow : ouvert à tous les plans.
  "flow",
  // L92 — domaine personnalisé : Performance (BUSINESS) et Équipe (ENTERPRISE, par héritage).
  "custom_domain",
  // L121 — prospection pro : offres payantes (hérité par ENTERPRISE).
  "pro_prospecting",
]

/**
 * Droits EXPLICITES d'ENTERPRISE (offre commerciale « Entreprise »).
 *
 * ENTERPRISE hérite LOGIQUEMENT de tout BUSINESS, puis accueillera les futures
 * fonctionnalités d'équipe (team_management, employee_scheduling,
 * simultaneous_bookings, role_permissions…) AU MOMENT où chaque module sera
 * réellement développé — pas avant (aucune fausse feature visible). Comme
 * BUSINESS, il ne dérive PAS de `allFeatures()`.
 */
export const ENTERPRISE_FEATURES: readonly FeatureKey[] = [
  ...BUSINESS_FEATURES,
  // L93 — comptes collaborateurs ; autres features équipe ajoutées avec leur module.
  "team_members",
]

/** Composition PURE des droits BUSINESS. */
function businessFeatures(): Record<FeatureKey, boolean> {
  return featuresFrom(BUSINESS_FEATURES)
}

/** Composition PURE des droits ENTERPRISE (BUSINESS + futures features équipe). */
function enterpriseFeatures(): Record<FeatureKey, boolean> {
  return featuresFrom(ENTERPRISE_FEATURES)
}

/**
 * FOUNDER dérivé du registre : toutes les features appartenant à sa génération
 * (LIFETIME_V1) sont accordées. Comme 100 % des features sont LIFETIME_V1
 * aujourd'hui, cela équivaut à tout activer — mais reste automatique si une
 * feature d'une autre génération est ajoutée plus tard.
 */
function founderFeatures(): Record<FeatureKey, boolean> {
  const gen = PLAN_META.FOUNDER.generation
  return FEATURE_KEYS.reduce(
    (acc, k) => {
      acc[k] = FEATURE_REGISTRY[k].generation === gen
      return acc
    },
    {} as Record<FeatureKey, boolean>,
  )
}

type LegacyLimits = Omit<Record<LimitKey, LimitValue>, "maxTeamMembers">

/**
 * Droits des ANCIENNES formules (avant L112), à l'identique. Utilisés tels quels quand `OFFRE_UNIQUE` est faux.
 * Les deux clés ajoutées par L112 : `e_invoicing` (FOUNDER seul) et l'équipe (TEAM_MEMBER_LIMITS).
 */
const LEGACY_PLAN_MATRIX: Record<LicensePlan, { features: Record<FeatureKey, boolean>; limits: LegacyLimits }> = {
  FREE: {
    // Offre de découverte : site/page, réservation en ligne, paiements en ligne
    // (avec commission DetailFlow) et abonnements clients (capacité réduite).
    // Clients / véhicules illimités ; devis et factures limités à 10/mois.
    // `sms` = accès au MODULE SMS uniquement (0 SMS inclus, packs payants) —
    // le solde réel reste la garde d'envoi. Aucune autre feature premium.
    // L125 : `flow` (assistant) ouvert à tous les plans.
    features: featuresFrom(["website", "online_booking", "online_payments", "customer_subscriptions", "sms", "flow"]),
    limits: {
      maxCustomers: null,
      maxVehicles: null,
      maxQuotesPerMonth: 10,
      maxInvoicesPerMonth: 10,
      maxActiveCustomerSubscriptions: 2,
    },
  },
  ESSENTIAL: {
    // Plan legacy : même politique que FREE pour les abonnements clients.
    features: {
      ...noFeatures(),
      business_stats: true,
      expense_management: true,
      customer_subscriptions: true,
      flow: true,
    },
    limits: {
      maxCustomers: null,
      maxVehicles: null,
      maxQuotesPerMonth: null,
      maxInvoicesPerMonth: null,
      maxActiveCustomerSubscriptions: 2,
    },
  },
  PRO: {
    features: {
      ...noFeatures(),
      website: true,
      online_booking: true,
      online_payments: true,
      business_stats: true,
      expense_management: true,
      profitability_analysis: true,
      // LOT D — inclus dans Pro (validé). Business (allFeatures) et Founder
      // (founderFeatures) les obtiennent automatiquement ; Essential/Free non.
      email_reminders: true,
      review_requests: true,
      customer_subscriptions: true,
      // Module SMS : 20 SMS crédités/mois (SMS_MONTHLY_INCLUDED_BY_PLAN) + packs.
      sms: true,
      flow: true,
      // L121 — prospection pro (offre payante). FREE et ESSENTIAL : non.
      pro_prospecting: true,
    },
    limits: {
      maxCustomers: null,
      maxVehicles: null,
      maxQuotesPerMonth: null,
      maxInvoicesPerMonth: null,
      maxActiveCustomerSubscriptions: 10,
    },
  },
  BUSINESS: {
    // Composition EXPLICITE (plus de allFeatures) : droits actuels préservés,
    // aucune future FeatureKey accordée automatiquement.
    features: businessFeatures(),
    limits: {
      maxCustomers: null,
      maxVehicles: null,
      maxQuotesPerMonth: null,
      maxInvoicesPerMonth: null,
      maxActiveCustomerSubscriptions: null,
    },
  },
  ENTERPRISE: {
    // BUSINESS + futures features équipe (composition explicite, extensible).
    features: enterpriseFeatures(),
    limits: {
      maxCustomers: null,
      maxVehicles: null,
      maxQuotesPerMonth: null,
      maxInvoicesPerMonth: null,
      maxActiveCustomerSubscriptions: null,
    },
  },
  FOUNDER: {
    features: founderFeatures(),
    limits: {
      maxCustomers: null,
      maxVehicles: null,
      maxQuotesPerMonth: null,
      maxInvoicesPerMonth: null,
      maxActiveCustomerSubscriptions: null,
    },
  },
}

/* ------------------------- L112 — offre unique --------------------------- */

/**
 * Taille d'équipe (propriétaire compris). Offre payante « DetailFlow » : 3 ; gratuit : 1 ; FOUNDER : illimité.
 * Aucune décision sur l'ancienne grille : mêmes valeurs dans les deux modes (clé nouvelle, sans écran).
 */
export const TEAM_MEMBER_LIMITS: Record<LicensePlan, LimitValue> = {
  FREE: 1,
  ESSENTIAL: 1,
  PRO: 3,
  BUSINESS: 3,
  ENTERPRISE: 3,
  FOUNDER: null,
}

/**
 * Droits de l'offre unique « DetailFlow » (L112) : tout BUSINESS + facture électronique. Accordés à ENTERPRISE
 * (l'offre vendue) ET aux anciens abonnés PRO / BUSINESS (licence Lifetime comprise, technique BUSINESS).
 * `early_access` reste réservé à FOUNDER. Exception L93 : `team_members` garde son droit d'origine (ENTERPRISE).
 */
export const ALL_IN_FEATURES: readonly FeatureKey[] = [...BUSINESS_FEATURES, "e_invoicing"]

/** Plans payants qui reçoivent les droits de l'offre unique quand `OFFRE_UNIQUE` est vrai. */
export const ALL_IN_LICENSE_PLANS: readonly LicensePlan[] = ["PRO", "BUSINESS", "ENTERPRISE"]

const ALL_IN_LIMITS: LegacyLimits = {
  maxCustomers: null,
  maxVehicles: null,
  maxQuotesPerMonth: null,
  maxInvoicesPerMonth: null,
  maxActiveCustomerSubscriptions: null,
}

/**
 * Matrice des droits selon le réglage `OFFRE_UNIQUE`. FREE, ESSENTIAL et FOUNDER sont identiques dans les deux
 * modes. `singleOffer = false` rend exactement les anciens droits (+ les deux clés L112).
 */
export function buildPlanMatrix(singleOffer: boolean): Record<LicensePlan, PlanEntitlements> {
  const result = {} as Record<LicensePlan, PlanEntitlements>
  for (const plan of Object.keys(LEGACY_PLAN_MATRIX) as LicensePlan[]) {
    const allIn = singleOffer && ALL_IN_LICENSE_PLANS.includes(plan)
    const base = LEGACY_PLAN_MATRIX[plan]
    result[plan] = {
      features: allIn
        ? { ...featuresFrom(ALL_IN_FEATURES), team_members: base.features.team_members }
        : { ...base.features },
      limits: { ...(allIn ? ALL_IN_LIMITS : base.limits), maxTeamMembers: TEAM_MEMBER_LIMITS[plan] },
    }
  }
  return result
}

export const PLAN_MATRIX: Record<LicensePlan, PlanEntitlements> = buildPlanMatrix(OFFRE_UNIQUE)

/** Droit BRUT d'un plan pour une feature (avant override). */
export function planFeature(plan: LicensePlan, key: FeatureKey): boolean {
  return PLAN_MATRIX[plan].features[key] ?? false
}

/** Limite BRUTE d'un plan (null = illimité). */
export function planLimit(plan: LicensePlan, key: LimitKey): LimitValue {
  return PLAN_MATRIX[plan].limits[key] ?? null
}
