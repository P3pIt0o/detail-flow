/**
 * ============================================================================
 *  SOURCE UNIQUE DE VÉRITÉ — OFFRES COMMERCIALES DetailFlow
 * ============================================================================
 *  Fichier PUR (aucun import serveur / DB). Importable partout : marketing,
 *  onboarding, tests, et futur Checkout Stripe.
 *
 *  RÔLE : réconcilier le DISCOURS COMMERCIAL (prix, noms publics, puces) avec
 *  les DROITS TECHNIQUES réels (moteur de licences). Le marketing ne définit
 *  plus ses propres prix indépendamment du moteur — il consomme ce fichier.
 *
 *  L112 — OFFRE UNIQUE (réglage `OFFRE_UNIQUE`, lib/pricing/offer-mode.ts) :
 *    Essentiel   0 €                    -> FREE        (inchangé)
 *    DetailFlow  39 €/mois ou 390 €/an  -> ENTERPRISE  (self_serve, Stripe Checkout)
 *  Les anciennes formules ci-dessous restent dans `LEGACY_COMMERCIAL_PLANS` (retour en arrière, anciens Prices).
 *
 *  ANCIENNE GAMME COMMERCIALE PUBLIQUE (4 niveaux SaaS, avant L112) :
 *    Essentiel   0 €          -> plan technique FREE       (self-service actif)
 *    Indépendant 19,90 €/mois -> plan technique PRO         (self_serve via Stripe Checkout)
 *    Performance 34,90 €/mois -> plan technique BUSINESS    (coming_soon — phase de lancement)
 *    Équipe      59,90 €/mois -> plan technique ENTERPRISE  (coming_soon)
 *
 *  L'offre « Équipe » (gestion multi-employés, agendas par collaborateur,
 *  permissions, RDV simultanés) pointe vers le plan technique ENTERPRISE. Ce
 *  plan hérite aujourd'hui des droits de BUSINESS ; les fonctionnalités
 *  d'équipe seront ajoutées à ENTERPRISE quand leurs modules seront livrés.
 *  L'offre reste `coming_soon` : elle ne promet aucune feature gated (aucune
 *  feature d'équipe n'existe encore) et ne mène jamais à /demarrer.
 *
 *  LE « SUR MESURE » N'EST PAS UNE OFFRE SAAS : c'est une prestation distincte
 *  (développement d'une plateforme dédiée). Voir `CUSTOM_PLATFORM_OFFER`.
 *
 *  DISTINCTION IMPORTANTE (deux notions à ne pas confondre) :
 *  - `PLAN_META.purchasable` (registre licences) = un plan qu'un SUPER-ADMIN
 *    peut attribuer manuellement. Notion interne d'outillage.
 *  - `availability` ci-dessous = un VISITEUR peut-il RÉELLEMENT obtenir l'offre
 *    en self-service MAINTENANT (attribution câblée de bout en bout) ?
 *
 *  RÈGLE ABSOLUE : une offre n'est `self_serve` que si son attribution existe
 *  vraiment. FREE est attribué à la création ; PRO est obtenu via Stripe
 *  Checkout depuis /admin/abonnement (licence mise à jour par le webhook
 *  Billing uniquement). BUSINESS / ENTERPRISE restent reconnus par le backend
 *  (abonnements existants, webhook) mais ne sont plus vendus en self-service.
 *  `/demarrer?plan=PRO` ne fait que mémoriser l'intention : l'espace est
 *  toujours créé FREE.
 *  Les offres `coming_soon` NE DOIVENT PAS pointer vers /demarrer.
 *
 *  ESSAI : 30 jours gratuits sur la première souscription éligible
 *  (`SUBSCRIPTION_TRIAL_DAYS`, logique dans lib/billing/subscription-core.ts).
 * ============================================================================
 */

import type { FeatureKey, LicensePlan } from "@/lib/licensing/types"
// Module pur (n'importe que des types) : plans.ts reste importable partout.
import { COMMISSION_RULES } from "@/lib/billing/commercial-rules"
import { SMS_MONTHLY_INCLUDED_BY_PLAN } from "@/lib/sms/config"
import { OFFRE_UNIQUE } from "./offer-mode"

/* ------------------------------------------------------------------------- */
/*  FORMATEUR UNIQUE DES MONTANTS AFFICHÉS (L41)                              */
/* ------------------------------------------------------------------------- */
// Espaces ordinaires (pas Intl, qui produit des insécables) : textes identiques au caractère près.

const groupThousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ")

/** Centimes entiers → « 790 € », « 19,90 € », « 1 990 € » (décimales seulement si non nulles). */
export function formatPriceCents(cents: number): string {
  const euros = Math.floor(cents / 100)
  const rest = cents % 100
  return `${groupThousands(euros)}${rest ? `,${String(rest).padStart(2, "0")}` : ""} €`
}

/** Points de base → « 2 % », « 2,5 % », « 0,01 % ». */
export function formatBpsPercent(bps: number): string {
  const whole = Math.floor(bps / 100)
  const rest = bps % 100
  return `${whole}${rest ? `,${String(rest).padStart(2, "0").replace(/0$/, "")}` : ""} %`
}

/** Prix mensuel d'Indépendant (centimes), partagé par l'offre et les textes d'essai. */
const INDEPENDANT_MONTHLY_PRICE_CENTS = 1990

/** Montants de commission affichés, dérivés de `COMMISSION_RULES` (paiements en ligne). */
export const COMMISSION_DISPLAY = {
  /** Taux Essentiel (« 2 % »). */
  essentielRate: formatBpsPercent(COMMISSION_RULES.FREE.feeBps),
  /** Plafond mensuel Essentiel (« 19,90 € »). */
  essentielMonthlyCap: formatPriceCents(COMMISSION_RULES.FREE.monthlyFeeCapCents),
  /** Taux Indépendant, Performance et Équipe (« 0 % ») — identiques (invariant testé). */
  paidPlansRate: formatBpsPercent(COMMISSION_RULES.PRO.feeBps),
} as const

/**
 * Plan technique attribué à TOUT compte créé en self-service aujourd'hui.
 * `provisionCompanyForUser` importe cette constante : marketing, onboarding et
 * attribution partagent ainsi une seule valeur (impossible de dériver).
 *
 * NOTE : PLAN_MATRIX.FREE inclut la feature `website` (page professionnelle
 * standard `/p/<slug>` personnalisable + lien de réservation). Les sites
 * entièrement sur mesure (`customSiteKey` : Spirit ACS, Rozan, Cleanyzer…) sont
 * une mécanique DISTINCTE, attribuée séparément, et ne sont PAS une feature
 * self-service d'aucune offre.
 */
export const SELF_SERVICE_LICENSE_PLAN: LicensePlan = "FREE"

export type PlanAvailability =
  /** Obtenable réellement, tout de suite, en self-service. */
  | "self_serve"
  /** Présentée publiquement mais pas encore achetable (attribution non livrée). */
  | "coming_soon"

export type CommercialPlan = {
  id: "starter" | "pro" | "ultime" | "entreprise" | "detailflow"
  /** Nom public affiché. */
  name: string
  /** Ligne de positionnement courte (« Commencez simplement. »). */
  tagline: string
  /**
   * Plan technique du moteur de licences correspondant. Toutes les offres
   * actuelles ont un plan réel (Équipe -> ENTERPRISE) ; `null` reste permis par
   * le type pour une future offre sans plan technique.
   */
  licensePlan: LicensePlan | null
  price: string
  period: string
  /**
   * Prix mensuel en centimes d'euro — DONNÉE NUMÉRIQUE SOURCE DE VÉRITÉ.
   * La couche Stripe Billing (`lib/billing/config.ts`) consomme cette valeur au
   * lieu de la redéfinir : `price` (ex. « 19,90 € ») reste l'affichage, jamais
   * la donnée exploitée par le back. FREE = 0.
   */
  monthlyPriceCents: number
  /** L112 — prix annuel (centimes) et affichage, pour l'offre unique uniquement. */
  yearly?: { priceCents: number; price: string; period: string; note: string }
  /** L112 — lien « Nous contacter » sous l'offre (au-delà de 3 personnes, aucun prix affiché). */
  contactNote?: { label: string; cta: string; href: string }
  description: string
  /** Promesse d'essai affichée — aujourd'hui Indépendant uniquement (`null` ailleurs). */
  trial?: string | null
  /**
   * Puces d'affichage marketing. Peuvent inclure des capacités NON gated
   * (page publique, réservation, planning) réellement offertes à tous.
   */
  highlights: string[]
  /**
   * Features GATED explicitement promises par l'offre. INVARIANT (vérifié par
   * les tests) : chacune DOIT être `true` dans `PLAN_MATRIX[licensePlan]`.
   * FREE : website, online_booking, online_payments, customer_subscriptions.
   * Équipe : vide tant que les modules d'équipe n'existent pas.
   */
  includedFeatures: FeatureKey[]
  /**
   * Fonctions annoncées mais NON livrées (section « Prochainement », jamais cochées).
   * INVARIANT (testé) : aucune ne recoupe `includedFeatures`.
   */
  upcomingFeatures: string[]
  /** Mention sous la section « Prochainement » (sans date). */
  upcomingNote?: string
  availability: PlanAvailability
  /**
   * CTA. `href` est `null` pour une offre `coming_soon` : le composant rend un
   * bouton désactivé « Bientôt disponible » — JAMAIS un lien vers /demarrer.
   */
  cta: { label: string; href: string | null }
  badge?: string | null
  highlighted?: boolean
}

/** Textes d'en-tête de la section tarifs — anciennes formules (avant L112). */
export const LEGACY_PRICING_COPY = {
  eyebrow: "Tarifs",
  title: "Une formule pour chaque étape de votre activité",
  lead: "Commencez gratuitement. Passez à la formule supérieure quand votre activité grandit.",
  trialHeadline: "30 jours gratuits sur Indépendant, sans carte bancaire.",
  trialSub:
    `Ajoutez un moyen de paiement avant la fin de l'essai pour continuer sur Indépendant à ${formatPriceCents(INDEPENDANT_MONTHLY_PRICE_CENTS)}/mois. Sinon, votre espace repasse automatiquement sur Essentiel.`,
  note: "Prix indiqués hors taxes.",
  comingSoonLabel: "Bientôt disponible",
  compareLabel: "Comparer les fonctionnalités",
} as const

/** Argument « 0 % de commission » (L29), partagé par les cartes de tarifs et « Mon abonnement ». */
export const INDEPENDANT_ZERO_COMMISSION_HIGHLIGHT = "0 % de commission sur vos paiements et abonnements"

/** Offre gratuite « Essentiel » : identique dans les deux modes (L112 : limites et commission inchangées). */
const ESSENTIEL_PLAN: CommercialPlan = {
    id: "starter",
    name: "Essentiel",
    tagline: "Commencez simplement.",
    licensePlan: "FREE",
    price: "0 €",
    period: "sans engagement",
    monthlyPriceCents: 0,
    description: "Découvrez DetailFlow gratuitement et encaissez vos premières réservations en ligne.",
    trial: null,
    highlights: [
      "Page professionnelle personnalisable",
      "Réservation en ligne & widget à partager",
      "Planning centralisé",
      "Clients & véhicules illimités",
      "10 devis et 10 factures / mois",
      "Jusqu'à 2 abonnements clients actifs",
      "Abonnements clients : 7 % de commission DetailFlow",
      `Paiements en ligne : ${COMMISSION_DISPLAY.essentielRate} de commission DetailFlow, plafonnée à ${COMMISSION_DISPLAY.essentielMonthlyCap}/mois (frais Stripe distincts)`,
      "SMS disponibles en option via packs",
    ],
    // Features gated réellement ouvertes par PLAN_MATRIX.FREE.
    includedFeatures: ["website", "online_booking", "online_payments", "customer_subscriptions"],
    upcomingFeatures: [],
    availability: "self_serve",
    cta: { label: "Créer mon espace gratuitement", href: "/demarrer" },
    highlighted: false,
    badge: null,
}

/**
 * Anciennes formules (avant L112), à l'identique. Plus vendues quand `OFFRE_UNIQUE` est vrai, mais conservées :
 * retour en arrière, et montants des anciens Prices Stripe (validés par `lib/billing/config.ts`).
 */
export const LEGACY_COMMERCIAL_PLANS: readonly CommercialPlan[] = [
  ESSENTIEL_PLAN,
  {
    id: "pro",
    name: "Indépendant",
    tagline: "Automatisez votre quotidien.",
    licensePlan: "PRO",
    price: "19,90 €",
    period: "/ mois",
    monthlyPriceCents: INDEPENDANT_MONTHLY_PRICE_CENTS,
    description: "Pour le detailer indépendant qui veut gérer sérieusement son activité.",
    trial: "30 jours gratuits, sans carte bancaire",
    highlights: [
      "Tout Essentiel",
      "Clients, devis et factures illimités",
      "Suivi des dépenses et analyse de rentabilité",
      "10 abonnements clients actifs",
      INDEPENDANT_ZERO_COMMISSION_HIGHLIGHT,
      "Rappels & demandes d'avis automatiques",
      "Statistiques de base",
      "20 SMS crédités chaque mois · packs supplémentaires disponibles",
      // L121 — adossé à la FeatureKey `pro_prospecting` (PLAN_MATRIX.PRO).
      "Prospection pro",
    ],
    // Toutes garanties true dans PLAN_MATRIX.PRO.
    includedFeatures: [
      "online_booking",
      "online_payments",
      "email_reminders",
      "review_requests",
      "business_stats",
      "expense_management",
      "profitability_analysis",
      "pro_prospecting",
    ],
    upcomingFeatures: [],
    availability: "self_serve",
    cta: { label: "Essayer 30 jours gratuitement", href: "/demarrer?plan=PRO" },
    highlighted: true,
    badge: "Recommandé pour les indépendants",
  },
  {
    id: "ultime",
    name: "Performance",
    tagline: "Passez à la vitesse supérieure.",
    licensePlan: "BUSINESS",
    price: "34,90 €",
    period: "/ mois",
    monthlyPriceCents: 3490,
    description:
      "Développez votre activité avec une gestion avancée de vos clients, de vos prospects et de votre rentabilité.",
    trial: null,
    // 0 % : COMMISSION_RULES.BUSINESS et CUSTOMER_SUBSCRIPTION_PLATFORM_FEE_BPS (L29, testés).
    highlights: [
      "Tout Indépendant",
      "Abonnements clients illimités, 0 % de commission",
      "0 % de commission sur vos paiements en ligne",
      "Gestion des prospects (CRM)",
      "Statistiques avancées et répartition du chiffre d'affaires",
      // L100 — « Marketing avancé » livré sous le nom « Campagnes pub » (FeatureKey ad_campaigns).
      "Campagnes pub",
      // L90 — adossé à la FeatureKey `client_campaigns` (PLAN_MATRIX.BUSINESS).
      "Campagnes et relances clients",
    ],
    // Toutes garanties true dans PLAN_MATRIX.BUSINESS.
    // L91 : `automations` est livré (relances automatiques) ; `marketing` reste « Prochainement ».
    includedFeatures: [
      "expense_management",
      "profitability_analysis",
      "advanced_reporting",
      "sms",
      // LOT 2 — la promesse « Leads / CRM » est désormais adossée à la FeatureKey réelle.
      "leads_crm",
      "automations",
      // L90 — campagnes e-mail / SMS livrées.
      "client_campaigns",
      // L100 — « Marketing avancé » livré sous le nom « Campagnes pub ».
      "ad_campaigns",
    ],
    upcomingFeatures: ["Domaine personnalisé"],
    upcomingNote:
      "Ces fonctionnalités sont en préparation. Elles ne sont pas incluses actuellement dans l'offre Performance. Leur disponibilité sera annoncée ultérieurement.",
    availability: "coming_soon",
    cta: { label: "Bientôt disponible", href: null },
    highlighted: false,
    badge: null,
  },
  {
    id: "entreprise",
    name: "Équipe",
    tagline: "Travaillez efficacement à plusieurs.",
    // Plan technique ENTERPRISE (moteur de licences). Il hérite aujourd'hui des
    // droits de BUSINESS ; les fonctionnalités d'équipe (comptes employés,
    // agendas individuels, permissions, RDV simultanés) seront ajoutées à
    // ENTERPRISE au moment où chaque module sera réellement développé. L'offre
    // reste `coming_soon` : aucune feature d'équipe n'est promise (invariant
    // testé -> `includedFeatures` vide tant que ces modules n'existent pas).
    licensePlan: "ENTERPRISE",
    price: "59,90 €",
    period: "/ mois",
    monthlyPriceCents: 5990,
    description: "Pour les centres avec plusieurs collaborateurs.",
    trial: null,
    // Aperçu L13 validé : aucun point fort d'équipe tant que ces modules n'existent pas.
    // L90 (aperçu validé) : seule la fonction livrée « Campagnes » est cochée.
    highlights: ["Campagnes et relances clients"],
    // Aucune feature d'équipe n'existe encore ; seule `client_campaigns` (L90) est promise.
    includedFeatures: ["client_campaigns"],
    upcomingFeatures: ["Comptes et agendas par collaborateur", "Rendez-vous simultanés", "Domaine personnalisé"],
    availability: "coming_soon",
    cta: { label: LEGACY_PRICING_COPY.comingSoonLabel, href: null },
    highlighted: false,
    badge: null,
  },
]

/* ------------------------------------------------------------------------- */
/*  L112 — OFFRE UNIQUE « DetailFlow »                                        */
/* ------------------------------------------------------------------------- */

/** Prix de l'offre unique (centimes) : 39 €/mois, 390 €/an (10 mois). Décision de Clément, fiche L112. */
export const ALL_IN_MONTHLY_PRICE_CENTS = 3900
export const ALL_IN_YEARLY_PRICE_CENTS = 39000

/* L138 — PRIX DE LANCEMENT. Date et montants de l'offre : ICI et nulle part ailleurs. */

/** Bascule : lancement jusqu'au 31/01/2027 23 h 59 min 59 s (Paris) inclus. */
export const LAUNCH_PRICE_ENDS_AT = new Date("2027-01-31T23:00:00Z")
/** Prix des inscriptions faites à partir de la bascule (centimes). */
export const ALL_IN_REGULAR_MONTHLY_PRICE_CENTS = 4900
export const ALL_IN_REGULAR_YEARLY_PRICE_CENTS = 49000

export function isLaunchPeriod(at: Date): boolean {
  return at.getTime() < LAUNCH_PRICE_ENDS_AT.getTime()
}

/** Mentions affichées uniquement pendant le lancement (textes de la fiche L138). */
export const LAUNCH_PRICE_COPY = {
  guarantee: "Prix garanti à vie si vous vous inscrivez avant le 31 janvier",
  next: `Ensuite ${formatPriceCents(ALL_IN_REGULAR_MONTHLY_PRICE_CENTS)}/mois pour les nouvelles inscriptions`,
  countdownLabel: "Fin du prix de lancement dans",
  /** Condition de la garantie (fiche L138), ajoutée à la FAQ et aux conditions. */
  condition: "tant que vous restez abonné",
} as const

/** Nom public de l'offre payante unique. */
export const ALL_IN_OFFER_NAME = "DetailFlow"

/** Liste « arrive bientôt » (jamais cochée) : fonctions annoncées par la fiche L112 et non livrées sur cette branche. */
export const ALL_IN_UPCOMING_FEATURES: readonly string[] = [
  "Cartes cadeaux",
  "Facture électronique",
  "Blog et référencement",
  "Équipe jusqu'à 3 personnes",
]

export const ALL_IN_PLAN: CommercialPlan = {
  id: "detailflow",
  name: ALL_IN_OFFER_NAME,
  tagline: "Tout votre métier, un seul prix.",
  // Plan technique existant qui reçoit tous les droits (D1). PRO et BUSINESS reçoivent les mêmes (PLAN_MATRIX).
  licensePlan: "ENTERPRISE",
  price: formatPriceCents(ALL_IN_MONTHLY_PRICE_CENTS),
  period: "/ mois",
  monthlyPriceCents: ALL_IN_MONTHLY_PRICE_CENTS,
  yearly: {
    priceCents: ALL_IN_YEARLY_PRICE_CENTS,
    price: formatPriceCents(ALL_IN_YEARLY_PRICE_CENTS),
    period: "/ an",
    note: "2 mois offerts",
  },
  description: "Toutes les fonctionnalités de DetailFlow, sans commission DetailFlow sur vos paiements en ligne.",
  trial: "30 jours gratuits, sans carte bancaire",
  highlights: [
    "Flow, votre assistant qui trouve vos clients",
    "Réservation en ligne, site et domaine personnalisé",
    "Agenda, tournée et point du jour",
    "Boutique partenaires",
    `Rappels SMS : ${SMS_MONTHLY_INCLUDED_BY_PLAN.ENTERPRISE ?? 0} offerts par mois`,
    `Paiements en ligne : ${COMMISSION_DISPLAY.paidPlansRate} de commission DetailFlow`,
    "Abonnements clients illimités, 0 % de commission",
    "Devis et factures conformes, illimités",
    "Prospects (CRM), dépenses, rentabilité, statistiques",
    "Rappels et demandes d'avis automatiques",
    "Campagnes pub",
    "Automatisations avancées : rappels, relances et remerciements",
    "Campagnes et relances clients",
  ],
  // Toutes garanties true dans PLAN_MATRIX.ENTERPRISE (invariant testé). `e_invoicing` n'est PAS promis :
  // aucun module livré (affiché « arrive bientôt »).
  includedFeatures: [
    "website",
    "online_booking",
    "online_payments",
    "sms",
    "email_reminders",
    "review_requests",
    "business_stats",
    "expense_management",
    "profitability_analysis",
    "advanced_reporting",
    "leads_crm",
    "customer_subscriptions",
    "flow",
    "custom_domain",
    "ad_campaigns",
    "automations",
    "client_campaigns",
  ],
  upcomingFeatures: [...ALL_IN_UPCOMING_FEATURES],
  upcomingNote: "Ces nouveautés arrivent bientôt et seront ajoutées à l'offre sans supplément.",
  availability: "self_serve",
  // `?plan=PRO` : jeton d'intention historique (lib/pricing/desired-plan.ts), il mène à l'offre unique.
  cta: { label: "Essayer 30 jours gratuitement", href: "/demarrer?plan=PRO" },
  badge: "Tout compris",
  highlighted: true,
  contactNote: { label: "Plus de 3 personnes ?", cta: "Nous contacter", href: "mailto:contact@detailflow.fr?subject=DetailFlow%20pour%20plus%20de%203%20personnes" },
}

/** Grille vendue avec l'offre unique : Essentiel (gratuit) + DetailFlow. */
export const SINGLE_OFFER_PLANS: readonly CommercialPlan[] = [ESSENTIEL_PLAN, ALL_IN_PLAN]

/** Grille à afficher à l'instant `at` : prix de lancement puis prix normal (offre unique seulement). */
export function getCommercialPlansAt(at: Date, singleOffer: boolean = OFFRE_UNIQUE): readonly CommercialPlan[] {
  if (!singleOffer || isLaunchPeriod(at)) return getCommercialPlans(singleOffer)
  const regular: CommercialPlan = {
    ...ALL_IN_PLAN,
    price: formatPriceCents(ALL_IN_REGULAR_MONTHLY_PRICE_CENTS),
    monthlyPriceCents: ALL_IN_REGULAR_MONTHLY_PRICE_CENTS,
    yearly: {
      ...ALL_IN_PLAN.yearly!,
      priceCents: ALL_IN_REGULAR_YEARLY_PRICE_CENTS,
      price: formatPriceCents(ALL_IN_REGULAR_YEARLY_PRICE_CENTS),
    },
  }
  return [ESSENTIEL_PLAN, regular]
}

/** Textes d'en-tête de la section tarifs — offre unique. */
export const SINGLE_OFFER_PRICING_COPY = {
  eyebrow: "Tarifs",
  title: "Une seule offre, tout compris",
  lead: "Commencez gratuitement. Passez à DetailFlow quand votre activité grandit.",
  trialHeadline: "30 jours gratuits sur DetailFlow, sans carte bancaire.",
  trialSub:
    "Ajoutez un moyen de paiement avant la fin de l'essai pour continuer. Sinon, votre espace repasse automatiquement sur Essentiel.",
  note: "Prix indiqués hors taxes.",
  comingSoonLabel: "Bientôt disponible",
  upcomingTag: "arrive bientôt",
  compareLabel: "Comparer les fonctionnalités",
  monthlyLabel: "Mensuel",
  yearlyLabel: "Annuel · 2 mois offerts",
} as const

/** Grille affichée selon le réglage `OFFRE_UNIQUE`. */
export function getCommercialPlans(singleOffer: boolean): readonly CommercialPlan[] {
  return singleOffer ? SINGLE_OFFER_PLANS : LEGACY_COMMERCIAL_PLANS
}

/** Offres présentées publiquement (page des tarifs, CGV, inscription, admin). */
export const COMMERCIAL_PLANS: readonly CommercialPlan[] = getCommercialPlans(OFFRE_UNIQUE)

/** Textes de la section tarifs selon le réglage. */
export const PRICING_COPY: typeof LEGACY_PRICING_COPY | typeof SINGLE_OFFER_PRICING_COPY = OFFRE_UNIQUE
  ? SINGLE_OFFER_PRICING_COPY
  : LEGACY_PRICING_COPY

/** Toutes les offres SaaS affichées (utilitaire pour les invariants/tests). */
export const ALL_COMMERCIAL_PLANS: readonly CommercialPlan[] = [...COMMERCIAL_PLANS]

/** Ancienne offre d'un plan technique (montant des anciens Prices Stripe), ou `null`. */
export function getLegacyCommercialPlanByLicensePlan(plan: LicensePlan): CommercialPlan | null {
  return LEGACY_COMMERCIAL_PLANS.find((p) => p.licensePlan === plan) ?? null
}

/** Offres réellement obtenables en self-service aujourd'hui. */
export function getSelfServePlans(): CommercialPlan[] {
  return ALL_COMMERCIAL_PLANS.filter((p) => p.availability === "self_serve")
}

/**
 * Offre commerciale correspondant à un plan technique de licence, ou `null`.
 * Permet à la couche Stripe Billing de consommer le nom public et le prix
 * mensuel (centimes) sans les redéfinir — source unique de vérité.
 */
export function getCommercialPlanByLicensePlan(plan: LicensePlan): CommercialPlan | null {
  return ALL_COMMERCIAL_PLANS.find((p) => p.licensePlan === plan) ?? null
}

/* ------------------------------------------------------------------------- */
/*  PARCOURS DE CROISSANCE — « DetailFlow grandit avec vous »                */
/* ------------------------------------------------------------------------- */

export type JourneyStep = {
  planId: CommercialPlan["id"]
  name: string
  verb: string
  audience: string
}

/** Montée en gamme lisible sans passer par le tableau tarifaire (anciennes formules ; masquée avec l'offre unique). */
export const LEGACY_PLAN_JOURNEY: readonly JourneyStep[] = [
  { planId: "starter", name: "Essentiel", verb: "Commencez.", audience: "Je veux juste démarrer." },
  { planId: "pro", name: "Indépendant", verb: "Automatisez.", audience: "Je suis indépendant." },
  { planId: "ultime", name: "Performance", verb: "Développez.", audience: "Je veux développer mon activité." },
  { planId: "entreprise", name: "Équipe", verb: "Travaillez en équipe.", audience: "J'ai plusieurs collaborateurs." },
]

/** Parcours affiché : vide avec l'offre unique (une seule offre payante, rien à gravir). */
export const PLAN_JOURNEY: readonly JourneyStep[] = OFFRE_UNIQUE ? [] : LEGACY_PLAN_JOURNEY

/* ------------------------------------------------------------------------- */
/*  PRESTATION SUR MESURE — N'EST PAS UNE FORMULE SAAS                        */
/* ------------------------------------------------------------------------- */

/**
 * Développement d'une plateforme dédiée. Prestation distincte des abonnements
 * DetailFlow : prix « à partir de », contact commercial (aucun self-service,
 * aucun plan de licence). La note `ownershipNote` encadre honnêtement l'argument
 * de propriété (composants tiers, infra et licences restent sous leurs CGU).
 */
export const CUSTOM_PLATFORM_OFFER = {
  eyebrow: "Plateforme métier",
  title: "Votre plateforme métier sur mesure.",
  description:
    "Besoin de plus qu'un site internet ? Nous concevons une plateforme totalement adaptée à votre entreprise, à votre image et autour de vos processus — pour un fonctionnement que les formules standard ne couvrent pas.",
  price: "À partir de 1 990 €",
  priceNote: "Prestation ponctuelle, distincte des abonnements DetailFlow.",
  argument: "Vous ne vous adaptez plus au logiciel. Le logiciel s'adapte à vous.",
  bullets: [
    "Design sur mesure",
    "Fonctionnalités adaptées à votre activité",
    "Votre marque et votre domaine",
    "Dépôt de code dédié",
    "Code source livré selon le périmètre du projet",
    "Accompagnement au lancement",
  ],
  ownership: "La plateforme vous appartient.*",
  ownershipNote:
    "*Selon le périmètre contractuel du projet. Les infrastructures, services externes et licences tierces restent soumis à leurs propres conditions.",
  cta: {
    label: "Parler de mon projet",
    href: "mailto:contact@detailflow.fr?subject=Mon%20projet%20DetailFlow%20sur%20mesure",
  },
} as const

/** Encart « Site internet sur mesure » (prestation distincte de la plateforme métier). */
export const CUSTOM_SITE_OFFER = { fromPriceCents: 79000 } as const

/* ------------------------------------------------------------------------- */
/*  OFFRE LIFETIME — ALTERNATIVE « PAIEMENT UNIQUE » (MARKETING ONLY)         */
/* ------------------------------------------------------------------------- */

/**
 * Offre spéciale « licence à vie ». N'EST PAS une 5ᵉ formule mensuelle : c'est
 * une alternative pour ceux qui préfèrent payer une seule fois. Présentée comme
 * un encart secondaire, jamais dans la grille `COMMERCIAL_PLANS`.
 *
 * ÉTAT ACTUEL : aucun Checkout, aucun Stripe, aucun compteur dynamique. Le CTA
 * ouvre un simple modal d'information marketing. Le vrai compteur des 50
 * licences et l'achat seront livrés dans un lot ultérieur (S2.5). On affiche
 * donc UNIQUEMENT « limitée à 50 licences maximum » — jamais « X restantes ».
 */
export const LIFETIME_OFFER = {
  eyebrow: "Offre Lifetime",
  title: "Vous préférez payer une seule fois ?",
  intro: "Profitez de DetailFlow avec une licence à vie, sans abonnement mensuel.",
  priceOnce: "1 290 € HT",
  priceOnceLabel: "en une fois",
  priceSplit: "2 × 690 € HT",
  scarcity: "Offre limitée à 50 licences maximum.",
  cta: "Découvrir Lifetime",
  modal: {
    title: "DetailFlow Lifetime",
    subtitle: "Une licence à vie, sans abonnement mensuel.",
    priceBullets: ["1 290 € HT en une fois", "ou 2 × 690 € HT", "Offre limitée à 50 licences maximum"],
    features: [
      "Licence d'utilisation de DetailFlow à vie",
      "Le périmètre fonctionnel exact de la licence Lifetime sera affiché avant toute ouverture des ventes.",
      "Pas d'abonnement mensuel",
      "0 % de commission DetailFlow prévue sur les paiements en ligne",
      "20 SMS de bienvenue offerts",
    ],
    notes: [
      "Les frais Stripe éventuels sur les paiements clients restent distincts et à votre charge.",
      "SMS supplémentaires payants au-delà des 20 SMS offerts.",
      "Domaine et services tiers éventuels non inclus.",
      "Les futures fonctionnalités Équipe / multi-collaborateurs ne sont pas incluses automatiquement.",
    ],
    legal: [
      "Lifetime correspond à une licence d'utilisation de DetailFlow. Elle ne transfère pas la propriété du code source, de l'infrastructure ou de DetailFlow.",
      "Certains futurs modules ou services tiers entraînant des coûts spécifiques pourront être proposés séparément.",
    ],
    contactCta: "Je suis intéressé par Lifetime",
    contactEmail: "contact@detailflow.fr",
    contactSubject: "Intérêt pour DetailFlow Lifetime",
    contactHint: "L'achat en ligne sera activé prochainement.",
  },
} as const
