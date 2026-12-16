import { sql } from "drizzle-orm"
import {
  pgTable,
  text,
  timestamp,
  boolean,
  serial,
  integer,
  numeric,
  date,
  jsonb,
  unique,
  index,
  uniqueIndex,
  check,
  foreignKey,
  doublePrecision,
  primaryKey,
} from "drizzle-orm/pg-core"

/* -------------------------------------------------------------------------- */
/*  Better Auth (comptes professionnels + espace client)                      */
/*  Colonnes en camelCase pour coller aux défauts de Better Auth. Ne pas      */
/*  renommer.                                                                  */
/* -------------------------------------------------------------------------- */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("emailVerified").notNull().default(false),
  image: text("image"),
  // Super-administrateur de la plateforme DetailFlow (gère les entreprises).
  // Distinct de l'appartenance à une entreprise (company_members).
  superAdmin: boolean("superAdmin").notNull().default(false),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expiresAt").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
})

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("accountId").notNull(),
  providerId: text("providerId").notNull(),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: timestamp("accessTokenExpiresAt"),
  refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow(),
})

/* -------------------------------------------------------------------------- */
/*  Multi-tenant : entreprises (tenants), membres et prospects beta           */
/* -------------------------------------------------------------------------- */

/**
 * Une entreprise de detailing = un tenant. Chaque entité métier porte un
 * `companyId` qui référence cette table. Le branding est prévu dès maintenant
 * (même partiellement utilisé) pour éviter une future migration.
 */
export const companies = pgTable("companies", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  // Slug unique servant de sous-domaine : {slug}.detailflow.fr
  slug: text("slug").notNull().unique(),
  // BETA | ACTIVE | SUSPENDED | ARCHIVED
  status: text("status").notNull().default("BETA"),
  // Programme Beta Tester (accès complet, mention 30 jours dans les CGV).
  betaStartedAt: timestamp("betaStartedAt"),
  betaEndsAt: timestamp("betaEndsAt"),
  // Identité visuelle (future-proof)
  // logoUrl stocke le PATHNAME du logo dans le Blob privé (servi publiquement
  // via /api/company-logo?company={slug}), pas une URL directe.
  logoUrl: text("logoUrl"),
  faviconUrl: text("faviconUrl"),
  // Conditions Générales de Vente propres à l'entreprise (texte long, affiché
  // sur la page publique /cgv du tenant).
  cgv: text("cgv"),
  brandPrimary: text("brandPrimary"),
  brandSecondary: text("brandSecondary"),
  websiteUrl: text("websiteUrl"),
  socialLinks: jsonb("socialLinks"),
  // Contenu éditable des sections du site public (par entreprise), structure
  // générique typée (voir lib/site-content.ts). Null / champs absents = repli
  // sur les valeurs par défaut neutres. Évite une colonne par texte de section.
  siteContent: jsonb("siteContent"),
  // Contenu éditable du Hero de la vitrine (par entreprise). Null = fallback
  // neutre affiché par le composant Hero (aucun texte commercial en dur en base).
  heroTitle: text("heroTitle"),
  heroHighlight: text("heroHighlight"),
  heroSubtitle: text("heroSubtitle"),
  heroCtaPrimary: text("heroCtaPrimary"),
  heroCtaSecondary: text("heroCtaSecondary"),
  // Coordonnées
  email: text("email"),
  phone: text("phone"),
  address: text("address"),
  city: text("city"),
  postalCode: text("postalCode"),
  country: text("country").notNull().default("FR"),
  // Locale
  timezone: text("timezone").notNull().default("Europe/Paris"),
  currency: text("currency").notNull().default("EUR"),
  locale: text("locale").notNull().default("fr"),
  // Comportement : DISABLED | DEMO | LIVE
  bookingMode: text("bookingMode").notNull().default("LIVE"),
  // Empêche l'indexation par les moteurs (démos)
  noindex: boolean("noindex").notNull().default(false),
  // Clé technique d'un site public ENTIÈREMENT personnalisé (ex. "spirit-acs").
  // NULL = site standard DetailFlow (comportement historique inchangé). Validée
  // UNIQUEMENT côté serveur contre le registre (lib/custom-sites). Une clé
  // inconnue ne casse jamais la prod : repli automatique sur le site standard.
  // Jamais attribuée automatiquement : réservée à une action super-admin.
  customSiteKey: text("customSiteKey"),
  // Parcours d'onboarding choisi AVANT l'inscription (self-service). Valeurs
  // canoniques : "booking_only" | "public_page" | "custom_website" (contrainte
  // CHECK côté DB). NULL = tenant historique / inscription directe → dashboard
  // standard inchangé. Persisté au provisioning ; source de vérité du parcours
  // affiché après reconnexion (voir lib/onboarding/intent.ts).
  onboardingIntent: text("onboardingIntent"),
  // Distribution du module de réservation : "link" | "widget" (CHECK côté DB).
  // Nullable SANS default : NULL = comportement historique du tenant. Migration :
  // scripts/booking-distribution-mode-migration.sql (à appliquer AVANT déploiement).
  bookingDistributionMode: text("bookingDistributionMode"),
  // Abonnements d'entretien vendus PAR le tenant (≠ Billing SaaS) : source de
  // vérité UNIQUE du site ET du widget. disabled | request | direct (CHECK DB).
  // Migration : scripts/customer-subscriptions-ui-v1-migration.sql.
  customerSubscriptionPublicMode: text("customerSubscriptionPublicMode").notNull().default("disabled"),
  /* -------------------------- Paiements en ligne --------------------------- */
  // Fournisseur de paiement du tenant (générique, extensible : "stripe" | "sumup"…).
  // Null = aucun provider connecté. Seul Stripe est implémenté en V1.
  paymentProvider: text("paymentProvider"),
  // Identifiant du compte connecté chez le provider (ex. Stripe `acct_...`).
  // Résolu UNIQUEMENT côté serveur : jamais un tenant ne peut utiliser le compte
  // d'un autre. Null tant que l'onboarding n'est pas fait.
  stripeAccountId: text("stripeAccountId"),
  // État de l'onboarding du compte connecté (miroir des flags Stripe).
  stripeChargesEnabled: boolean("stripeChargesEnabled").notNull().default(false),
  stripeDetailsSubmitted: boolean("stripeDetailsSubmitted").notNull().default(false),
  stripePayoutsEnabled: boolean("stripePayoutsEnabled").notNull().default(false),
  // Interrupteur d'activation des paiements en ligne (désactivé par défaut).
  // Désactiver n'efface rien : empêche seulement de NOUVEAUX paiements.
  paymentsEnabled: boolean("paymentsEnabled").notNull().default(false),
  // Mode de paiement demandé au client : "none" | "deposit" | "full".
  // Pour "deposit", le montant réutilise settings.depositType/depositValue.
  paymentMode: text("paymentMode").notNull().default("none"),
  // Override facultatif de la commission plateforme, en points de base (bps :
  // 300 = 3,00 %). Null = utiliser la commission globale (platform_settings).
  platformFeeBps: integer("platformFeeBps"),
  /* --------------------------- Licence commerciale ------------------------- */
  // Licence DetailFlow (moteur d'entitlements). DISTINCT de `status`
  // (BETA/ACTIVE/SUSPENDED/ARCHIVED), qui reste le cycle de vie opérationnel.
  // NULL = tenant historique en accès LEGACY : le resolver conserve son
  // comportement actuel (aucune coupure). Voir lib/licensing.
  // Valeurs : FREE | ESSENTIAL | PRO | BUSINESS | FOUNDER.
  licensePlan: text("licensePlan"),
  // Génération de droits figée à l'attribution. Valeur : LIFETIME_V1
  // (extensible plus tard à SUBSCRIPTION_V2, non implémenté).
  licenseGeneration: text("licenseGeneration"),
  // Traçabilité de l'attribution de la licence (super-admin uniquement).
  licenseAssignedAt: timestamp("licenseAssignedAt"),
  licenseAssignedByUserId: text("licenseAssignedByUserId"),
  /* --------------------- Abonnement DetailFlow (Stripe Billing) ------------- */
  // COMMENT le tenant paie DetailFlow. DISTINCT de licensePlan (À QUOI il a
  // droit) : ne jamais dériver l'un depuis l'autre. Valeurs : free |
  // subscription | lifetime (voir lib/billing/types.ts). Valeur historique
  // sûre `free` : un tenant existant n'a jamais payé via Stripe Billing et ne
  // perd aucun droit (ceux-ci restent portés par licensePlan / le resolver).
  // Ce socle NE branche AUCUN paiement : il prépare uniquement le stockage.
  billingMode: text("billingMode").notNull().default("free"),
  // Client Stripe Billing du tenant (`cus_...`). DISTINCT de stripeAccountId
  // (Stripe Connect, paiements des clients du detailer). Null tant qu'aucun
  // abonnement DetailFlow n'a été initié. Unique lorsqu'il existe.
  stripeCustomerId: text("stripeCustomerId"),
  // Abonnement récurrent Stripe (`sub_...`). Null en mode free/lifetime :
  // Lifetime = paiement unique, jamais d'abonnement récurrent. Unique si présent.
  stripeSubscriptionId: text("stripeSubscriptionId"),
  // Miroir du statut Stripe Subscription (voir SUBSCRIPTION_STATUSES). Null =
  // aucun abonnement. Aucune donnée n'est supprimée sur past_due/unpaid/canceled.
  subscriptionStatus: text("subscriptionStatus"),
  // Price Stripe (`price_...`) de la formule facturée. Null hors abonnement.
  subscriptionPriceId: text("subscriptionPriceId"),
  // Fin de la période de facturation en cours (renouvellement / expiration
  // d'accès en cas d'annulation). Null hors abonnement.
  currentPeriodEnd: timestamp("currentPeriodEnd"),
  // Première souscription (y compris trial). Distinct de l'ancienneté fidélité.
  subscriptionStartedAt: timestamp("subscriptionStartedAt"),
  // Source de l'ANCIENNETÉ FIDÉLITÉ : démarre à la 1re facture d'abonnement
  // RÉELLEMENT PAYÉE (jamais pendant le trial gratuit). Conservée lors d'un
  // upgrade/downgrade sans interruption ; remise à zéro à une nouvelle
  // souscription après annulation effective. Remises calculées dans un lot futur.
  continuousSubscriptionStartedAt: timestamp("continuousSubscriptionStartedAt"),
  // Annulation programmée en fin de période : l'abonnement reste actif jusqu'à
  // currentPeriodEnd, donc l'ancienneté n'est PAS cassée tant qu'il est actif.
  cancelAtPeriodEnd: boolean("cancelAtPeriodEnd").notNull().default(false),
  // Horodatage de l'annulation effective (résiliation constatée).
  subscriptionCanceledAt: timestamp("subscriptionCanceledAt"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
}, (t) => ({
  // Identifiants Stripe uniques UNIQUEMENT lorsqu'ils existent : index uniques
  // partiels (WHERE ... IS NOT NULL) afin de ne jamais empêcher plusieurs
  // lignes NULL (tenants sans abonnement).
  uniqStripeCustomer: uniqueIndex("companies_stripeCustomerId_key")
    .on(t.stripeCustomerId)
    .where(sql`${t.stripeCustomerId} IS NOT NULL`),
  uniqStripeSubscription: uniqueIndex("companies_stripeSubscriptionId_key")
    .on(t.stripeSubscriptionId)
    .where(sql`${t.stripeSubscriptionId} IS NOT NULL`),
  bySubscriptionStatus: index("companies_subscriptionStatus_idx").on(t.subscriptionStatus),
  byBillingMode: index("companies_billingMode_idx").on(t.billingMode),
  bookingDistributionModeCheck: check(
    "companies_booking_distribution_mode_check",
    sql`${t.bookingDistributionMode} IN ('link', 'widget')`,
  ),
}))

/**
 * Overrides de fonctionnalités par entreprise (gestes commerciaux, modules
 * achetés/offerts, essais temporaires, pilotes Founder…).
 *
 * Le moteur (lib/licensing) applique : droit du plan → override éventuel →
 * expiration éventuelle → droit effectif. Une seule ligne par
 * (companyId, featureKey) grâce à la contrainte unique. On ne stocke JAMAIS
 * l'état INHERIT : « revenir à INHERIT » supprime simplement la ligne.
 */
export const companyFeatureOverrides = pgTable(
  "company_feature_overrides",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    // Clé du registre central des features (validée côté serveur).
    featureKey: text("featureKey").notNull(),
    // ENABLED | DISABLED (INHERIT n'est jamais persisté : c'est l'absence de ligne).
    state: text("state").notNull(),
    // Origine : PURCHASED | GIFT | TRIAL | FOUNDER | COMMERCIAL_GESTURE | MANUAL.
    source: text("source").notNull().default("MANUAL"),
    // Essai temporaire : au-delà de cette date, l'override est ignoré (retour
    // au droit du plan). Aucune donnée métier n'est supprimée à l'expiration.
    expiresAt: timestamp("expiresAt"),
    // Note interne VISIBLE UNIQUEMENT du super-admin (affichée en texte brut).
    internalNote: text("internalNote"),
    createdByUserId: text("createdByUserId"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqOverride: unique("company_feature_overrides_company_feature_unique").on(t.companyId, t.featureKey),
    byCompany: index("company_feature_overrides_companyId_idx").on(t.companyId),
  }),
)

/**
 * Journal d'audit léger des changements de licence/droits. Métadonnées NON
 * sensibles uniquement (jamais de secret/token). Rétention indéfinie.
 */
export const licenseAuditLog = pgTable(
  "license_audit_log",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    actorUserId: text("actorUserId"),
    // LICENSE_CHANGED | FEATURE_ENABLED | FEATURE_DISABLED |
    // FEATURE_TRIAL_STARTED | FEATURE_OVERRIDE_REMOVED
    action: text("action").notNull(),
    metadata: jsonb("metadata"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("license_audit_log_companyId_idx").on(t.companyId),
  }),
)

/**
 * Inventaire des licences Lifetime (LOT S2.5A) — plafond réel de 50.
 * Une ligne = une réservation (RESERVED), une licence attribuée (ACTIVE) ou une
 * réservation libérée (RELEASED). Le plafond, l'unicité par entreprise et
 * l'immutabilité des ACTIVE sont garantis PAR LA DB (trigger + index partiel,
 * voir scripts/lifetime-license-allocation-migration.sql). companyId passe à
 * NULL si le tenant est supprimé : la licence vendue reste comptabilisée.
 */
export const lifetimeLicenseAllocations = pgTable(
  "lifetime_license_allocations",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId").references(() => companies.id, { onDelete: "set null" }),
    companyNameSnapshot: text("companyNameSnapshot"),
    // RESERVED | ACTIVE | RELEASED
    status: text("status").notNull(),
    // single | split_2x
    paymentPlan: text("paymentPlan").notNull(),
    reservedAt: timestamp("reservedAt").notNull().defaultNow(),
    reservationExpiresAt: timestamp("reservationExpiresAt"),
    activatedAt: timestamp("activatedAt"),
    releasedAt: timestamp("releasedAt"),
    // LOT S3A — traçabilité Stripe (scripts/lifetime-checkout-migration.sql)
    stripeCheckoutSessionId: text("stripeCheckoutSessionId"),
    stripePaymentIntentId: text("stripePaymentIntentId"),
    paidAmountCents: integer("paidAmountCents"),
    paidAt: timestamp("paidAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqCheckoutSession: uniqueIndex("lifetime_license_allocations_checkout_session_key")
      .on(t.stripeCheckoutSessionId)
      .where(sql`${t.stripeCheckoutSessionId} IS NOT NULL`),
    uniqPaymentIntent: uniqueIndex("lifetime_license_allocations_payment_intent_key")
      .on(t.stripePaymentIntentId)
      .where(sql`${t.stripePaymentIntentId} IS NOT NULL`),
    statusCheck: check(
      "lifetime_license_allocations_status_check",
      sql`${t.status} IN ('RESERVED', 'ACTIVE', 'RELEASED')`,
    ),
    paymentPlanCheck: check(
      "lifetime_license_allocations_paymentPlan_check",
      sql`${t.paymentPlan} IN ('single', 'split_2x')`,
    ),
    uniqOpenPerCompany: uniqueIndex("lifetime_license_allocations_company_open_key")
      .on(t.companyId)
      .where(sql`${t.status} IN ('RESERVED', 'ACTIVE') AND ${t.companyId} IS NOT NULL`),
    byCompany: index("lifetime_license_allocations_companyId_idx").on(t.companyId),
    byStatusExpires: index("lifetime_license_allocations_status_expires_idx").on(
      t.status,
      t.reservationExpiresAt,
    ),
  }),
)

/** Rattachement d'un utilisateur à une entreprise avec un rôle. */
export const companyMembers = pgTable(
  "company_members",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // OWNER | ADMIN | EMPLOYEE
    role: text("role").notNull().default("EMPLOYEE"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqMember: unique("company_members_company_user_unique").on(t.companyId, t.userId),
    byCompany: index("company_members_companyId_idx").on(t.companyId),
    byUser: index("company_members_userId_idx").on(t.userId),
  }),
)

/**
 * L93 — invitations de collaborateurs. Seul le hash SHA-256 du jeton est stocké ; usage unique (`usedAt`),
 * validité limitée (`expiresAt`). Le rôle est toujours EMPLOYEE (aucune invitation de gérant).
 */
export const teamInvitations = pgTable(
  "team_invitations",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").notNull().default("EMPLOYEE"),
    tokenHash: text("tokenHash").notNull(),
    invitedBy: text("invitedBy").references(() => user.id, { onDelete: "set null" }),
    expiresAt: timestamp("expiresAt").notNull(),
    usedAt: timestamp("usedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    tokenKey: uniqueIndex("team_invitations_tokenHash_key").on(t.tokenHash),
    byCompany: index("team_invitations_companyId_idx").on(t.companyId),
  }),
)

/**
 * Configuration de la PAGE PUBLIQUE paramétrable (LOT 2), une ligne par
 * entreprise. Normalisée : une colonne requêtable par réglage (pas de JSON
 * opaque). Complète — sans dupliquer — les champs déjà portés par `companies`
 * (logoUrl, brand*, hero*, siteContent, socialLinks).
 *
 * Résolution applicative (fallback) : cette config → colonnes `companies` →
 * défauts neutres. Une entreprise sans ligne ici garde son rendu actuel.
 *
 * Sites custom (`companies.customSiteKey != null`) : JAMAIS gérés ici (rendu
 * dédié historique conservé). Migration : scripts/detailflow-v2-lot2-public-page-config.sql
 */
export const publicPageConfig = pgTable(
  "public_page_config",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .unique()
      .references(() => companies.id, { onDelete: "cascade" }),
    // "classic" | "bold" | "minimal"… (null = variante par défaut de l'app).
    layoutVariant: text("layoutVariant"),
    heroImageUrl: text("heroImageUrl"),
    heroImagePosition: text("heroImagePosition"),
    heroOverlay: integer("heroOverlay"),
    accentPrimary: text("accentPrimary"),
    accentSecondary: text("accentSecondary"),
    // "light" | "dark" | "auto".
    theme: text("theme").notNull().default("auto"),
    showGallery: boolean("showGallery").notNull().default(true),
    showReviews: boolean("showReviews").notNull().default(true),
    showAbout: boolean("showAbout").notNull().default(true),
    interventionZone: text("interventionZone"),
    depositRuleText: text("depositRuleText"),
    cancellationPolicy: text("cancellationPolicy"),
    // Indexation désactivée par défaut (gating SEO strict, cf. Lot 6).
    seoIndexable: boolean("seoIndexable").notNull().default(false),
    publishedAt: timestamp("publishedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("public_page_config_companyId_idx").on(t.companyId),
  }),
)

/** Prospects du Programme Beta Tester (formulaire de la vitrine racine). */
export const betaLeads = pgTable("beta_leads", {
  id: serial("id").primaryKey(),
  businessName: text("businessName").notNull(),
  contactName: text("contactName").notNull(),
  email: text("email").notNull(),
  phone: text("phone"),
  city: text("city"),
  message: text("message"),
  // new | contacted | converted | declined
  status: text("status").notNull().default("new"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
})

/**
 * Clients enregistrés manuellement (carnet d'adresses de l'entreprise).
 * Source de vérité durable des clients, indépendante des réservations. La page
 * /admin/clients fusionne ces lignes avec les clients agrégés des réservations
 * (dédoublonnage par email puis téléphone). Isolé par `companyId`.
 */
export const clients = pgTable(
  "clients",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    address: text("address"),
    notes: text("notes"),
    /* -------- Identité client B2C/B2B multi-pays (additif, nullable) --------
     * NULL = UNKNOWN / LEGACY / NON CONFIRMÉ (JAMAIS déduit B2C). Un nouveau
     * client choisit explicitement individual ou business. Quand une règle
     * réglementaire dépend du B2B/B2C, NULL produira REVIEW_REQUIRED (LOT 2B),
     * jamais une hypoth��se silencieuse. Aucun backfill vers "individual".
     * Le pays DU CLIENT (et non du vendeur) détermine le sch��ma d'identifiant. */
    customerType: text("customerType"), // "individual" | "business" | null (=unknown/legacy)
    country: text("country"), // ISO 3166-1 alpha-2 (FR, BE, CH, ...)
    legalRegistrationNumber: text("legalRegistrationNumber"),
    legalRegistrationScheme: text("legalRegistrationScheme"),
    vatNumber: text("vatNumber"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("clients_companyId_idx").on(t.companyId),
  }),
)

/**
 * Galerie Avant / Après (réalisations) de l'entreprise. Chaque ligne stocke le
 * pathname des deux images (Blob privé), servies au public via une route
 * dédiée. Isolé par `companyId`, suppression en cascade avec l'entreprise.
 */
export const beforeAfterGallery = pgTable(
  "beforeAfterGallery",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    beforeImageUrl: text("beforeImageUrl").notNull(),
    afterImageUrl: text("afterImageUrl").notNull(),
    title: text("title"),
    description: text("description"),
    sortOrder: integer("sortOrder").notNull().default(0),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("beforeAfterGallery_companyId_idx").on(t.companyId),
  }),
)

/**
 * Galerie de réalisations en PHOTOS SIMPLES (distincte du comparateur
 * Avant/Après). Chaque ligne stocke le pathname d'UNE seule image (Blob privé),
 * servie au public via `/api/photo-gallery-image`. Isolé par `companyId`,
 * suppression en cascade avec l'entreprise.
 *
 * Champs :
 *  - imageUrl    : pathname du Blob privé (jamais une URL directe).
 *  - title       : titre facultatif.
 *  - description : description facultative.
 *  - altText     : texte alternatif (accessibilité) ; repli sur le titre côté vue.
 *  - sortOrder   : ordre d'affichage (réorganisable).
 *  - published   : true = visible sur le site public ; false = masqué (brouillon).
 *
 * Additif et rétrocompatible : n'affecte AUCUNE table existante, notamment
 * `beforeAfterGallery` qui reste inchangée (aucun détournement, aucune image
 * dupliquée).
 */
export const photoGallery = pgTable(
  "photoGallery",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    imageUrl: text("imageUrl").notNull(),
    title: text("title"),
    description: text("description"),
    altText: text("altText"),
    sortOrder: integer("sortOrder").notNull().default(0),
    published: boolean("published").notNull().default(true),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("photoGallery_companyId_idx").on(t.companyId),
    // Accès public typique : photos publiées d'une entreprise, dans l'ordre.
    byCompanyPublished: index("photoGallery_companyId_published_sort_idx").on(
      t.companyId,
      t.published,
      t.sortOrder,
    ),
  }),
)

/**
 * L78 (reprise L56) — Articles de blog d'une entreprise (Markdown restreint stocké en texte).
 * Isolé par `companyId` ; slug unique PAR entreprise. `status` : "draft" | "published".
 * `coverAlt` : texte alternatif obligatoire si une couverture existe. `cities` : villes en texte libre.
 * `serviceId` : prestation liée facultative (re-vérifiée comme appartenant au tenant à chaque écriture).
 * Migration : scripts/l78-seo-blog-migration.sql.
 */
export const blogPosts = pgTable(
  "blogPosts",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    body: text("body").notNull().default(""),
    coverImage: text("coverImage"),
    coverAlt: text("coverAlt").notNull().default(""),
    cities: text("cities").notNull().default(""),
    serviceId: integer("serviceId").references(() => services.id, { onDelete: "set null" }),
    status: text("status").notNull().default("draft"),
    publishedAt: timestamp("publishedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqSlug: uniqueIndex("blogPosts_companyId_slug_key").on(t.companyId, t.slug),
    byStatus: index("blogPosts_companyId_status_published_idx").on(t.companyId, t.status, t.publishedAt),
  }),
)

/**
 * L78 — Réglages « Référencement » d'une entreprise (une ligne max par entreprise).
 * Table à part (pas dans `companies`) : une migration en retard ne casse aucun site.
 */
export const tenantSeoSettings = pgTable("tenantSeoSettings", {
  companyId: integer("companyId")
    .primaryKey()
    .references(() => companies.id, { onDelete: "cascade" }),
  homeTitle: text("homeTitle").notNull().default(""),
  homeDescription: text("homeDescription").notNull().default(""),
  googleSiteVerification: text("googleSiteVerification").notNull().default(""),
  googleBusinessUrl: text("googleBusinessUrl").notNull().default(""),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

/**
 * Avis clients de l'entreprise. Texte pur (aucune image / Blob). Chaque ligne
 * est isolée par `companyId` ; seule la colonne `visible` détermine l'affichage
 * sur la vitrine publique du tenant. Suppression en cascade avec l'entreprise.
 */
export const reviews = pgTable(
  "reviews",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    authorName: text("authorName").notNull(),
    vehicle: text("vehicle"),
    rating: integer("rating").notNull().default(5),
    text: text("text").notNull(),
    visible: boolean("visible").notNull().default(true),
    sortOrder: integer("sortOrder").notNull().default(0),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("reviews_companyId_idx").on(t.companyId),
  }),
)

/* -------------------------------------------------------------------------- */
/*  Données de référence (par entreprise). Montants en CENTIMES (integer).     */
/* -------------------------------------------------------------------------- */

/** Types de véhicules (citadine, berline, SUV, utilitaire...). */
export const vehicleTypes = pgTable(
  "vehicle_types",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    // Aide au choix côté client : exemples de véhicules (ex. "3008, Tiguan, Q3").
    // Facultatif : null = aucune aide affichée.
    examples: text("examples"),
    sortOrder: integer("sortOrder").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqSlug: unique("vehicle_types_company_slug_unique").on(t.companyId, t.slug),
    byCompany: index("vehicle_types_companyId_idx").on(t.companyId),
  }),
)

/** Catégories de prestations (extérieur, intérieur, protection...). */
export const serviceCategories = pgTable(
  "service_categories",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    sortOrder: integer("sortOrder").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqSlug: unique("service_categories_company_slug_unique").on(t.companyId, t.slug),
    byCompany: index("service_categories_companyId_idx").on(t.companyId),
  }),
)

/** Prestations. Le prix/durée de base sert de repli si aucun tarif véhicule. */
export const services = pgTable(
  "services",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    categoryId: integer("categoryId"),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    image: text("image"),
    basePriceCents: integer("basePriceCents").notNull().default(0),
    durationMin: integer("durationMin").notNull().default(60),
    sortOrder: integer("sortOrder").notNull().default(0),
    visible: boolean("visible").notNull().default(true),
    // NB : le badge « Mise en avant » (LOT C) est stocké dans les colonnes
    // additives `highlightKind` / `highlightLabel` (migration séparée). Elles
    // sont VOLONTAIREMENT absentes de ce schéma Drizzle pour ne pas casser les
    // `select()` complets tant que la migration n'est pas appliquée. Lecture /
    // écriture via lib/services/highlight-store.ts (tolérant à l'absence).
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqSlug: unique("services_company_slug_unique").on(t.companyId, t.slug),
    byCompany: index("services_companyId_idx").on(t.companyId),
  }),
)

/** Tarif et durée différenciés par type de véhicule (enfant de services). */
export const servicePrices = pgTable("service_prices", {
  id: serial("id").primaryKey(),
  serviceId: integer("serviceId").notNull(),
  vehicleTypeId: integer("vehicleTypeId").notNull(),
  priceCents: integer("priceCents").notNull().default(0),
  durationMin: integer("durationMin").notNull().default(60),
})

/** Options complémentaires (jantes, coffre, cuir, désinfection...). */
export const options = pgTable(
  "options",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    priceCents: integer("priceCents").notNull().default(0),
    durationMin: integer("durationMin").notNull().default(0),
    sortOrder: integer("sortOrder").notNull().default(0),
    visible: boolean("visible").notNull().default(true),
  },
  (t) => ({
    uniqSlug: unique("options_company_slug_unique").on(t.companyId, t.slug),
    byCompany: index("options_companyId_idx").on(t.companyId),
  }),
)

/* -------------------------------------------------------------------------- */
/*  Paramètres métier (une ligne par entreprise)                              */
/* -------------------------------------------------------------------------- */

export const settings = pgTable(
  "settings",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    // Coordonnées professionnelles (utilisées dans les emails automatiques)
    businessName: text("businessName"),
    businessEmail: text("businessEmail"),
    businessPhone: text("businessPhone"),
    // Adresse de départ pour le calcul des frais de déplacement
    businessAddress: text("businessAddress"),
    businessLat: numeric("businessLat"),
    businessLng: numeric("businessLng"),
    // Frais de déplacement
    freeDistanceKm: numeric("freeDistanceKm").notNull().default("0"),
    pricePerKmCents: integer("pricePerKmCents").notNull().default(0),
    maxDistanceKm: numeric("maxDistanceKm").notNull().default("50"),
    roundTrip: boolean("roundTrip").notNull().default(true),
    // Planning
    maxVehiclesPerDay: integer("maxVehiclesPerDay").notNull().default(4),
    slotIntervalMin: integer("slotIntervalMin").notNull().default(30),
    bufferMin: integer("bufferMin").notNull().default(0),
    minNoticeHours: integer("minNoticeHours").notNull().default(24),
    // Acompte : "none" | "fixed" | "percent"
    depositType: text("depositType").notNull().default("none"),
    depositValue: integer("depositValue").notNull().default(0),
    // Moyens de paiement acceptés pour l'acompte (slugs séparés par des virgules,
    // ex. "transfer,wero"). Aucun fournisseur n'est impos��.
    depositMethods: text("depositMethods"),
    // Instructions de paiement affichées au client (IBAN, n° Wero, lien, etc.).
    depositInstructions: text("depositInstructions"),
    // Mode vacances : quand activé, la prise de réservation en ligne est suspendue.
    vacationMode: boolean("vacationMode").notNull().default(false),
    vacationMessage: text("vacationMessage"),
    /* ------------------------------ Rappels SMS ------------------------------ */
    // Préférences de rappel SMS (le solde vit dans la table sms_credits).
    smsRemindersEnabled: boolean("smsRemindersEnabled").notNull().default(false),
    // Délai avant le RDV, en heures : 24 ou 48.
    smsReminderOffsetHours: integer("smsReminderOffsetHours").notNull().default(24),
    // Message personnalisé (placeholders {prenom} {entreprise} {date} {heure}).
    smsReminderTemplate: text("smsReminderTemplate"),
    /* ------------------------------ Facturation ------------------------------ */
    invoiceLogoPathname: text("invoiceLogoPathname"),
    invoiceCompanyAddress: text("invoiceCompanyAddress"),
    invoiceSiret: text("invoiceSiret"),
    invoiceIban: text("invoiceIban"),
    invoiceBic: text("invoiceBic"),
    /* -------- Identité légale vendeur multi-pays (additif, nullable) --------
     * `invoiceSiret` historique est CONSERVÉ (rétrocompat). Les champs génériques
     * ci-dessous prennent le relais pour BE/CH/autres sans colonne par pays.
     * `legalRegistrationScheme` : FR_SIREN | FR_SIRET | BE_BCE | CH_UID | GENERIC. */
    legalRegistrationNumber: text("legalRegistrationNumber"),
    legalRegistrationScheme: text("legalRegistrationScheme"),
    vatNumber: text("vatNumber"),
    // Statut TVA déclaré par le pro : "subject" | "exempt" | "unknown" (défaut null).
    vatStatus: text("vatStatus"),
    legalForm: text("legalForm"),
    // Catégorie d'entreprise France (calendrier e-invoicing) : micro|pme|eti|ge|unknown.
    frBusinessCategory: text("frBusinessCategory"),
    // Devise de facturation par défaut CONFIRMÉE (ISO 4217). Null => NON confirmée.
    // `companies.currency` (default EUR historique) ne vaut PAS confirmation :
    // un tenant CH legacy peut avoir EUR par défaut sans l'avoir choisi.
    defaultCurrency: text("defaultCurrency"),
    /* Confirmation explicite du profil de facturation (pays + infos légales).
     * NULL => `companies.country` (default FR) et `companies.currency` (default
     * EUR) sont des valeurs HISTORIQUES, PAS un choix confirmé du pro. Tant que
     * NULL : ne jamais présenter le pays/devise comme configuration légale
     * confirmée. Renseigné quand le pro confirme réellement dans les paramètres. */
    billingProfileConfirmedAt: timestamp("billingProfileConfirmedAt"),
    vatEnabled: boolean("vatEnabled").notNull().default(false),
    vatRate: numeric("vatRate").notNull().default("20"),
    vatExemptNote: text("vatExemptNote").default("TVA non applicable, art. 293 B du CGI"),
    invoicePrefix: text("invoicePrefix").notNull().default("FAC"),
    invoiceCounter: integer("invoiceCounter").notNull().default(0),
    invoiceCounterYear: integer("invoiceCounterYear").notNull().default(0),
    /* -------- Numérotation INDÉPENDANTE des avoirs (additif) -----------------
     * Compteur propre aux avoirs, distinct des factures, réinitialisé par année.
     * Format : `${creditNotePrefix}-${année}-${NNNN}` (ex. AVO-2026-0001). */
    creditNotePrefix: text("creditNotePrefix").notNull().default("AVO"),
    creditNoteCounter: integer("creditNoteCounter").notNull().default(0),
    creditNoteCounterYear: integer("creditNoteCounterYear").notNull().default(0),
    invoiceDueDays: integer("invoiceDueDays").notNull().default(30),
    invoiceFooterNote: text("invoiceFooterNote"),
    invoiceLegalMentions: text("invoiceLegalMentions"),
    invoiceEmailSubject: text("invoiceEmailSubject"),
    invoiceEmailBody: text("invoiceEmailBody"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqCompany: unique("settings_company_unique").on(t.companyId),
  }),
)

/** Horaires d'ouverture par jour (0 = dimanche ... 6 = samedi). */
export const businessHours = pgTable(
  "business_hours",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    dayOfWeek: integer("dayOfWeek").notNull(),
    isOpen: boolean("isOpen").notNull().default(true),
    openTime: text("openTime").notNull().default("09:00"),
    closeTime: text("closeTime").notNull().default("18:00"),
  },
  (t) => ({
    byCompany: index("business_hours_companyId_idx").on(t.companyId),
  }),
)
// L75 : la colonne `fixedStartTimes` de business_hours est volontairement absente d'ici.
// Elle est déclarée à part (`businessHoursFixedStarts`, lib/booking/slot-times.ts) pour que
// création d'entreprise, export et select() complets fonctionnent même avant la migration.

/** Périodes bloquées : vacances, jours fériés, indisponibilités. */
export const timeOff = pgTable(
  "time_off",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    startDate: date("startDate").notNull(),
    endDate: date("endDate").notNull(),
    // Plage horaire optionnelle ("HH:MM"). NULL/NULL = indisponibilité journée entière.
    startTime: text("startTime"),
    endTime: text("endTime"),
    // Affichage public : "Complet" | "Indisponible" (défaut historique = indisponible).
    publicLabel: text("publicLabel"),
    reason: text("reason"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("time_off_companyId_idx").on(t.companyId),
  }),
)

/* -------------------------------------------------------------------------- */
/*  Réservations                                                              */
/* -------------------------------------------------------------------------- */

export const bookings = pgTable(
  "bookings",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    reference: text("reference").notNull().unique(),
    // Jeton public haute entropie pour la gestion du RDV par le client final
    // NON authentifié (page /reservation/gerer/<token>). Nullable : les
    // réservations historiques n'en ont pas (le lien n'est alors pas proposé).
    // Impossible à deviner ; ne contient aucune donnée tenant/client.
    manageToken: text("manageToken"),
    userId: text("userId"), // nullable = réservation invité
    // Marqueur des données de démonstration (nettoyage avant passage en prod).
    isDemoData: boolean("isDemoData").notNull().default(false),
    // Client
    customerName: text("customerName").notNull(),
    customerEmail: text("customerEmail").notNull(),
    customerPhone: text("customerPhone").notNull(),
    // Adresse d'intervention + géolocalisation
    address: text("address").notNull(),
    addressLat: numeric("addressLat"),
    addressLng: numeric("addressLng"),
    // Déplacement (calculé côté serveur)
    distanceKm: numeric("distanceKm").notNull().default("0"),
    billedDistanceKm: numeric("billedDistanceKm").notNull().default("0"),
    travelFeeCents: integer("travelFeeCents").notNull().default(0),
    // Montants
    servicesCents: integer("servicesCents").notNull().default(0),
    optionsCents: integer("optionsCents").notNull().default(0),
    subtotalCents: integer("subtotalCents").notNull().default(0),
    // Code promo appliqué (snapshot durable : l'ancienne réservation ne change
    // jamais même si le code est modifié/supprimé plus tard).
    promoCodeId: integer("promoCodeId"),
    promoCodeSnapshot: jsonb("promoCodeSnapshot"),
    discountCents: integer("discountCents").notNull().default(0),
    totalCents: integer("totalCents").notNull().default(0),
    depositCents: integer("depositCents").notNull().default(0),
    // Planning
    date: date("date").notNull(),
    startTime: text("startTime").notNull(),
    endTime: text("endTime").notNull(),
    totalDurationMin: integer("totalDurationMin").notNull().default(0),
    // Statut : "pending_deposit" | "confirmed" | "cancelled" | "completed"
    status: text("status").notNull().default("pending_deposit"),
    notes: text("notes"),
    reminderSentAt: timestamp("reminderSentAt"),
    // Rappel SMS : marqueur d'envoi unique (protection anti double-envoi).
    smsReminderSentAt: timestamp("smsReminderSentAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("bookings_companyId_idx").on(t.companyId),
    // Recherche par jeton public (gestion client). Unique : un jeton ne peut
    // désigner qu'une seule réservation. Postgres autorise plusieurs NULL.
    byManageToken: uniqueIndex("bookings_manageToken_idx").on(t.manageToken),
  }),
)

/** Un véhicule/prestation dans une réservation. */
export const bookingItems = pgTable("booking_items", {
  id: serial("id").primaryKey(),
  bookingId: integer("bookingId").notNull(),
  serviceId: integer("serviceId"),
  serviceName: text("serviceName").notNull(),
  vehicleTypeId: integer("vehicleTypeId"),
  vehicleTypeName: text("vehicleTypeName").notNull(),
  vehicleBrand: text("vehicleBrand"),
  vehicleModel: text("vehicleModel"),
  vehiclePlate: text("vehiclePlate"),
  priceCents: integer("priceCents").notNull().default(0),
  durationMin: integer("durationMin").notNull().default(0),
})

/** Options choisies pour un véhicule/prestation donné. */
export const bookingItemOptions = pgTable("booking_item_options", {
  id: serial("id").primaryKey(),
  bookingItemId: integer("bookingItemId").notNull(),
  optionId: integer("optionId"),
  optionName: text("optionName").notNull(),
  priceCents: integer("priceCents").notNull().default(0),
  durationMin: integer("durationMin").notNull().default(0),
})

/* -------------------------------------------------------------------------- */
/*  Codes promo (V1 simple, structure évolutive via `rules` jsonb)            */
/* -------------------------------------------------------------------------- */

/**
 * Un code promo par entreprise. V1 : remise % ou fixe, dates, limite globale,
 * activation. Le champ `rules` (jsonb) est réservé aux critères avancés futurs
 * (firstBookingOnly, minOrderCents, serviceIds, ...) pour éviter une migration.
 * Contrainte UNIQUE(companyId, code) ; le code est normalisé en MAJUSCULES.
 */
export const promoCodes = pgTable(
  "promo_codes",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    active: boolean("active").notNull().default(true),
    // "percent" (1-100) | "fixed" (montant en centimes).
    discountType: text("discountType").notNull(),
    discountValue: integer("discountValue").notNull().default(0),
    startsAt: timestamp("startsAt"),
    endsAt: timestamp("endsAt"),
    maxUses: integer("maxUses"),
    usageCount: integer("usageCount").notNull().default(0),
    minOrderCents: integer("minOrderCents"),
    rules: jsonb("rules"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("promo_codes_companyId_idx").on(t.companyId),
    uniqCompanyCode: unique("promo_codes_company_code_uniq").on(t.companyId, t.code),
  }),
)

/* -------------------------------------------------------------------------- */
/*  Crédits SMS (une ligne par entreprise) + demandes de recharge             */
/* -------------------------------------------------------------------------- */

/**
 * Solde SMS d'une entreprise. UNE ligne par tenant (contrainte UNIQUE).
 * `balance` = crédits restants ; `granted`/`purchased` = totaux cumulés
 * (offerts / achetés) pour l'historique. `betaBonusGrantedAt` sert de garde-fou
 * pour n'attribuer les 20 SMS offerts qu'UNE seule fois.
 */
export const smsCredits = pgTable(
  "sms_credits",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    balance: integer("balance").notNull().default(0),
    granted: integer("granted").notNull().default(0),
    purchased: integer("purchased").notNull().default(0),
    // Marqueur idempotent du bonus bêta (null = jamais attribué).
    betaBonusGrantedAt: timestamp("betaBonusGrantedAt"),
    // Sous-compte AllMySMS propre au tenant (créé à la 1re activation SMS).
    // null => on utilise le compte central en fallback. Secrets SERVEUR only,
    // jamais exposés au client (aucune route ne renvoie ces colonnes au front).
    allmysmsSubLogin: text("allmysmsSubLogin"),
    allmysmsSubApiKey: text("allmysmsSubApiKey"),
    // Total cumulé de crédits AllMySMS réellement alloués au sous-compte depuis
    // le compte central (audit + garde anti double-transfert). N'est PAS le solde
    // métier DetailFlow, qui reste `balance`.
    allmysmsCreditsAllocated: integer("allmysmsCreditsAllocated").notNull().default(0),
    allmysmsLastAllocationAt: timestamp("allmysmsLastAllocationAt"),
    // Dernier mois civil (YYYY-MM, fuseau tenant) crédité par l'attribution
    // mensuelle incluse au plan — garde idempotente (1 attribution / mois).
    monthlyGrantKey: text("monthlyGrantKey"),
    monthlyGrantedTotal: integer("monthlyGrantedTotal").notNull().default(0),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqCompany: unique("sms_credits_company_unique").on(t.companyId),
  }),
)

/**
 * Demande de recharge SMS (workflow semi-automatique, paiement manuel Revolut).
 * La création NE crédite JAMAIS : seul le passage à "paid" par le super-admin
 * crédite (idempotent via `validatedAt`). Isolé par `companyId`.
 */
export const smsRechargeRequests = pgTable(
  "sms_recharge_requests",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    // Référence unique visible (ex. SMS-A8F42K) — sert d'identifiant au paiement.
    reference: text("reference").notNull().unique(),
    quantity: integer("quantity").notNull(),
    amountCents: integer("amountCents").notNull(),
    // pending | paid | cancelled
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    validatedAt: timestamp("validatedAt"),
    // manual (Revolut, legacy) | stripe (Checkout plateforme, crédit automatique)
    paymentProvider: text("paymentProvider").notNull().default("manual"),
    stripeCheckoutSessionId: text("stripeCheckoutSessionId"),
    stripePaymentIntentId: text("stripePaymentIntentId"),
  },
  (t) => ({
    byCompany: index("sms_recharge_requests_companyId_idx").on(t.companyId),
    byStatus: index("sms_recharge_requests_status_idx").on(t.status),
    uniqStripeSession: uniqueIndex("sms_recharge_requests_stripe_session_key").on(t.stripeCheckoutSessionId),
  }),
)

/* -------------------------------------------------------------------------- */
/*  Factures (document figé, montants en CENTIMES)                            */
/* -------------------------------------------------------------------------- */

export const invoices = pgTable(
  "invoices",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    // Numéro attribué à l'émission uniquement (null tant que brouillon).
    // Unique par entreprise (contrainte composite companyId + number).
    number: text("number"),
    // Lien vers la réservation source. UNIQUE = une seule facture par réservation.
    bookingId: integer("bookingId").unique(),
    status: text("status").notNull().default("draft"),
    /* -------- Avoir / note de crédit (additif, rétrocompatible) --------------
     * documentType : "invoice" (défaut, toutes les factures existantes) ou
     *   "credit_note" (avoir rectifiant une facture émise). Jamais déduit :
     *   fixé explicitement à la création du document.
     * originalInvoiceId : facture d'origine rectifiée (null pour une facture).
     * creditReason : motif obligatoire de l'avoir (null pour une facture).
     * Un avoir NE MODIFIE JAMAIS la facture d'origine (documents indépendants). */
    documentType: text("documentType").notNull().default("invoice"),
    originalInvoiceId: integer("originalInvoiceId"),
    creditReason: text("creditReason"),
    // Devise de la facture (ISO 4217). Null (historique) => EUR à l'affichage.
    // Une facture émise CONSERVE sa devise même si l'entreprise en change.
    currencyCode: text("currencyCode"),
    // Snapshot client
    customerName: text("customerName").notNull(),
    customerEmail: text("customerEmail"),
    customerPhone: text("customerPhone"),
    customerAddress: text("customerAddress"),
    /* -------- Snapshot identité client multi-pays (additif, nullable) -------- */
    customerType: text("customerType"), // "individual" | "business" | null (=unknown/legacy)
    customerCountry: text("customerCountry"),
    customerLegalRegistrationNumber: text("customerLegalRegistrationNumber"),
    customerLegalRegistrationScheme: text("customerLegalRegistrationScheme"),
    customerVatNumber: text("customerVatNumber"),
    // Snapshot véhicule
    vehicleTypeName: text("vehicleTypeName"),
    vehicleBrand: text("vehicleBrand"),
    vehicleModel: text("vehicleModel"),
    vehiclePlate: text("vehiclePlate"),
    // Dates
    serviceDate: date("serviceDate"),
    issueDate: date("issueDate"),
    dueDate: date("dueDate"),
    // Montants (centimes)
    itemsTotalCents: integer("itemsTotalCents").notNull().default(0),
    discountCents: integer("discountCents").notNull().default(0),
    netCents: integer("netCents").notNull().default(0),
    vatEnabled: boolean("vatEnabled").notNull().default(false),
    vatRate: numeric("vatRate").notNull().default("0"),
    vatCents: integer("vatCents").notNull().default(0),
    totalCents: integer("totalCents").notNull().default(0),
    depositCents: integer("depositCents").notNull().default(0),
    paidCents: integer("paidCents").notNull().default(0),
    balanceCents: integer("balanceCents").notNull().default(0),
    // Textes
    customerComment: text("customerComment"),
    internalNote: text("internalNote"),
    // Snapshot émetteur (figé à l'émission)
    issuerName: text("issuerName"),
    issuerEmail: text("issuerEmail"),
    issuerPhone: text("issuerPhone"),
    issuerAddress: text("issuerAddress"),
    issuerSiret: text("issuerSiret"),
    issuerIban: text("issuerIban"),
    issuerBic: text("issuerBic"),
    /* -------- Snapshot identité vendeur multi-pays (additif, nullable) ------
     * `issuerSiret` historique CONSERVÉ. Champs génériques pour BE/CH/autres. */
    issuerCountry: text("issuerCountry"),
    issuerLegalRegistrationNumber: text("issuerLegalRegistrationNumber"),
    issuerLegalRegistrationScheme: text("issuerLegalRegistrationScheme"),
    issuerVatNumber: text("issuerVatNumber"),
    // L107 : forme juridique figée à l'émission ; non nulle = facture émise après L107 (nouvelles mentions).
    issuerLegalForm: text("issuerLegalForm"),
    issuerLogoPathname: text("issuerLogoPathname"),
    vatExemptNote: text("vatExemptNote"),
    /* -------- Traitement fiscal explicite (LOT 2B.4, additif, nullable) ------
     * taxTreatment : STANDARD | EXEMPT | REVERSE_CHARGE | OUT_OF_SCOPE | null (legacy).
     *   Choix EXPLICITE de l'utilisateur — jamais déduit du pays/type/TVA.
     * taxLegalMention : texte exact de la mention fiscale choisie pour CETTE
     *   facture (figé à l'émission). null pour STANDARD et pour le legacy. */
    taxTreatment: text("taxTreatment"),
    taxLegalMention: text("taxLegalMention"),
    footerNote: text("footerNote"),
    legalMentions: text("legalMentions"),
    pdfPathname: text("pdfPathname"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqNumber: unique("invoices_company_number_unique").on(t.companyId, t.number),
    byCompany: index("invoices_companyId_idx").on(t.companyId),
    // Recherche des avoirs rattachés à une facture d'origine, scopée entreprise.
    byCompanyOriginal: index("invoices_company_original_idx").on(t.companyId, t.originalInvoiceId),
  }),
)

/** Ligne de facture. kind : "service" | "option" | "travel" | "fee". */
export const invoiceItems = pgTable(
  "invoice_items",
  {
    id: serial("id").primaryKey(),
    invoiceId: integer("invoiceId").notNull(),
    kind: text("kind").notNull().default("service"),
    label: text("label").notNull(),
    description: text("description"),
    quantity: integer("quantity").notNull().default(1),
    unitPriceCents: integer("unitPriceCents").notNull().default(0),
    sortOrder: integer("sortOrder").notNull().default(0),
    /**
     * Ligne d'avoir : rattachement à la ligne de la facture d'origine (additif,
     * nullable). Permet de plafonner côté serveur les quantités/montants crédités
     * par ligne, y compris avec plusieurs avoirs partiels. NULL pour les lignes
     * de facture classiques et pour les avoirs legacy antérieurs à la migration.
     */
    originalInvoiceItemId: integer("originalInvoiceItemId"),
  },
  (t) => ({
    byInvoice: index("invoice_items_invoiceId_idx").on(t.invoiceId),
    byOriginalItem: index("invoice_items_original_item_idx").on(t.originalInvoiceItemId),
  }),
)

/** Paiement enregistré sur une facture (hors acompte initial). */
export const invoicePayments = pgTable("invoice_payments", {
  id: serial("id").primaryKey(),
  invoiceId: integer("invoiceId").notNull(),
  amountCents: integer("amountCents").notNull().default(0),
  method: text("method").notNull().default("transfer"),
  paidAt: date("paidAt").notNull(),
  note: text("note"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
})

/**
 * L107 — journal des encaissements inaltérable (voir lib/invoice/payment-journal.ts).
 * Insertion seule. Aucune suppression en cascade : conservation obligatoire.
 */
export const paymentJournal = pgTable(
  "payment_journal",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id),
    seq: integer("seq").notNull(),
    paymentId: integer("paymentId").notNull(),
    invoiceId: integer("invoiceId").notNull(),
    invoiceNumber: text("invoiceNumber"),
    amountCents: integer("amountCents").notNull(),
    currencyCode: text("currencyCode"),
    method: text("method").notNull(),
    paidAt: text("paidAt").notNull(),
    recordedAt: text("recordedAt").notNull(),
    prevHash: text("prevHash").notNull(),
    hash: text("hash").notNull(),
  },
  (t) => ({ uniqSeq: unique("payment_journal_company_seq_unique").on(t.companyId, t.seq) }),
)

export const paymentJournalClosures = pgTable(
  "payment_journal_closures",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id),
    periodType: text("periodType").notNull(),
    period: text("period").notNull(),
    entryCount: integer("entryCount").notNull(),
    totalCents: integer("totalCents").notNull(),
    lastSeq: integer("lastSeq").notNull(),
    lastHash: text("lastHash").notNull(),
    hash: text("hash").notNull(),
    createdAt: text("createdAt").notNull(),
  },
  (t) => ({ uniqPeriod: unique("payment_journal_closures_period_unique").on(t.companyId, t.periodType, t.period) }),
)

/** Journal d'événements d'une facture (audit / historique). */
export const invoiceEvents = pgTable("invoice_events", {
  id: serial("id").primaryKey(),
  invoiceId: integer("invoiceId").notNull(),
  type: text("type").notNull(),
  message: text("message"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
})

/**
 * Achats de produits / consommables utilisés par le professionnel pour
 * réaliser ses prestations (shampoing, polish, céramique, microfibres...).
 * PAS des produits vendus aux clients : aucun lien avec les factures/CA.
 * Table physique "products" (créée initialement pour un besoin différent,
 * réutilisée ici avec des colonnes additives : purchaseDate, quantity, note).
 */
export const productPurchases = pgTable(
  "products",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    priceCents: integer("priceCents").notNull().default(0),
    purchaseDate: date("purchaseDate").notNull(),
    quantity: integer("quantity").notNull().default(1),
    note: text("note"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("products_companyId_idx").on(t.companyId),
  }),
)

/**
 * L131 — colonnes de suivi Flow sur "products" : déclarées dans `lib/flow/store.ts`
 * (vue `flowProducts`), pas ici, pour que `productPurchases` reste inchangée et
 * qu'aucune table ne soit déclarée deux fois dans ce schéma.
 */

/** L131 — registre des décomptes : un produit n'est décompté qu'une fois par réservation. */
export const flowProductUsages = pgTable(
  "flow_product_usages",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId").notNull(),
    productId: integer("productId").notNull(),
    bookingId: integer("bookingId").notNull(),
    jobs: integer("jobs").notNull().default(1),
    usedMl: doublePrecision("usedMl").notNull().default(0),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    byProductBooking: uniqueIndex("flow_product_usages_product_booking_idx").on(t.productId, t.bookingId),
  }),
)

/** L142 — alertes de suivi des produits : une par (entreprise, produit, type, période). */
export const flowProductAlerts = pgTable(
  "flow_product_alerts",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId").notNull(),
    productKey: text("productKey").notNull(),
    kind: text("kind").notNull(),
    period: text("period").notNull(),
    message: text("message").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    unique: uniqueIndex("flow_product_alerts_unique_idx").on(t.companyId, t.productKey, t.kind, t.period),
  }),
)

/** L142 — réglage « Suivi des produits » : une ligne par entreprise, absente = activé. */
export const flowProductSettings = pgTable("flow_product_settings", {
  companyId: integer("companyId").primaryKey(),
  enabled: boolean("enabled").notNull().default(true),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

/** L131 — itinéraire du jour : quota d'appels payants et résultat gardé pour la journée. */
export const flowRouteDays = pgTable(
  "flow_route_days",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId").notNull(),
    day: date("day").notNull(),
    calls: integer("calls").notNull().default(0),
    stopsKey: text("stopsKey"),
    result: jsonb("result"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyDay: uniqueIndex("flow_route_days_company_day_idx").on(t.companyId, t.day),
  }),
)

/** L126 — recherches de prospects : quota d'appels payants par entreprise et par jour (scripts/flow-prospects-migration.sql). */
export const flowProspectDays = pgTable(
  "flow_prospect_days",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId").notNull(),
    day: date("day").notNull(),
    searches: integer("searches").notNull().default(0),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyDay: uniqueIndex("flow_prospect_days_company_day_idx").on(t.companyId, t.day),
  }),
)

/* -------------------------------------------------------------------------- */
/*  Demandes personnalisées / Prestations sur mesure (fonctionnalité          */
/*  facultative par entreprise ; l'activation et les textes/catégories sont   */
/*  stockés dans companies.siteContent.customRequests — voir                  */
/*  lib/custom-requests.ts). Cette table ne contient QUE les demandes reçues. */
/*  Isolé par companyId. Le champ `token` (aléatoire, non devinable) autorise */
/*  l'acceptation/refus par le client sans compte.                            */
/* -------------------------------------------------------------------------- */
export const customRequests = pgTable(
  "custom_requests",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    // Jeton sécurisé unique (lien client accepter/refuser).
    token: text("token").notNull().unique(),
    // Type de demande (clé + libellé figé au moment de la demande).
    typeKey: text("typeKey").notNull(),
    typeLabel: text("typeLabel").notNull(),
    // Prospect
    customerName: text("customerName").notNull(),
    customerEmail: text("customerEmail").notNull(),
    customerPhone: text("customerPhone").notNull(),
    // Informations véhicule / flotte (toutes facultatives)
    vehicleType: text("vehicleType"),
    vehicleBrand: text("vehicleBrand"),
    vehicleModel: text("vehicleModel"),
  fleetCompanyName: text("fleetCompanyName"),
  vehicleCount: text("vehicleCount"),
  frequency: text("frequency"),
  // Numéro d'entreprise / identifiant légal saisi librement par le prospect
  // (BCE en Belgique, SIREN/SIRET en France…). Facultatif, jamais validé ni
  // interprété : simple information transmise au professionnel. Aucun lien
  // automatique avec la facturation (pays/type client inconnus à ce stade).
  customerLegalRegistrationNumber: text("customerLegalRegistrationNumber"),
  description: text("description").notNull(),
    // Statut : new | proposal_sent | accepted | declined | converted
    status: text("status").notNull().default("new"),
    // Proposition / devis du professionnel
    proposalTitle: text("proposalTitle"),
    proposalDescription: text("proposalDescription"),
    proposalPriceCents: integer("proposalPriceCents"),
    proposalDurationMin: integer("proposalDurationMin"),
    proposalMessage: text("proposalMessage"),
    proposalSentAt: timestamp("proposalSentAt"),
    respondedAt: timestamp("respondedAt"),
    // Réservation cr��ée après conversion (anti-doublon).
    bookingId: integer("bookingId"),
    // Clé d'idempotence de la soumission publique (uuid opaque généré côté
    // navigateur). Empêche un double clic / rechargement / nouvelle tentative de
    // créer deux demandes identiques. NULL pour les demandes historiques.
    submissionId: text("submissionId"),
    // Horodatage de la notification unique envoyée au professionnel. Garantit
    // qu'un seul email « nouvelle demande » part par demande (idempotent).
    notifiedAt: timestamp("notifiedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("custom_requests_companyId_idx").on(t.companyId),
    byToken: index("custom_requests_token_idx").on(t.token),
    // Une soumission (submissionId) ne crée qu'une seule demande par entreprise.
    bySubmission: uniqueIndex("custom_requests_company_submission_key")
      .on(t.companyId, t.submissionId)
      .where(sql`${t.submissionId} IS NOT NULL`),
  }),
)

/* -------------------------------------------------------------------------- */
/*  Pièces jointes (photos) d'une demande de devis — table ADDITIVE.          */
/*  Les fichiers vivent dans le Blob PRIVÉ sous un préfixe sans donnée         */
/*  personnelle : quote-requests/{companyId}/{requestId}/{uuid}.{ext}. La      */
/*  ligne référence uniquement le pathname privé (jamais d'URL publique). */
/*  Isolation stricte : companyId + requestId doivent être cohérents (la       */
/*  présence de companyId ne dispense pas de vérifier la relation à la         */
/*  demande). Suppression en cascade avec la demande.                          */
/* -------------------------------------------------------------------------- */
export const quoteRequestAttachments = pgTable(
  "quote_request_attachments",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    requestId: integer("requestId")
      .notNull()
      .references(() => customRequests.id, { onDelete: "cascade" }),
    // Pathname du Blob privé (jamais exposé publiquement).
    pathname: text("pathname").notNull(),
    // Nom d'origine nettoyé (sans chemin, sans caractère de contrôle).
    originalName: text("originalName").notNull(),
    // Type MIME RÉELLEMENT validé côté serveur (signature du fichier).
    contentType: text("contentType").notNull(),
    sizeBytes: integer("sizeBytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    sortOrder: integer("sortOrder").notNull().default(0),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("quote_request_attachments_companyId_idx").on(t.companyId),
    byRequest: index("quote_request_attachments_requestId_idx").on(t.requestId),
    // Un même Blob ne peut jamais être associé deux fois.
    byPathname: unique("quote_request_attachments_pathname_key").on(t.pathname),
  }),
)

/* -------------------------------------------------------------------------- */
/*  CRM PROSPECTS (leads) — table métier tenant, ajout ADDITIF.               */
/*                                                                            */
/*  Isolation stricte par companyId (jamais cross-tenant). L'architecture est */
/*  prête pour recevoir plus tard des sources externes (Meta/Instagram Lead   */
/*  Ads, formulaires, imports, campagnes) SANS refonte : d'où les colonnes    */
/*  d'attribution (sourceExternalId, campaignExternalId, adExternalId…) et le  */
/*  `sourceMetadata` réservé à de PETITES métadonnées d'attribution (jamais de */
/*  token, secret, payload brut complet ni donnée bancaire).                  */
/*                                                                            */
/*  Idempotence : UNIQUE(companyId, source, sourceExternalId) quand            */
/*  sourceExternalId est présent — une même donnée externe (ou une même       */
/*  custom_request) ne crée jamais deux prospects.                            */
/* -------------------------------------------------------------------------- */
export const leads = pgTable(
  "leads",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    // Statut CRM (voir lib/leads/model.ts) : NEW | CONTACTED | APPOINTMENT_BOOKED | CLIENT | LOST.
    status: text("status").notNull().default("NEW"),
    // Source (voir lib/leads/model.ts) : MANUAL | CUSTOM_REQUEST | META | IMPORT.
    source: text("source").notNull().default("MANUAL"),
    // Identité prospect.
    contactName: text("contactName").notNull(),
    email: text("email"),
    // Email/téléphone NORMALISÉS calculés côté serveur (rapprochement fiable).
    emailNormalized: text("emailNormalized"),
    phone: text("phone"),
    phoneNormalized: text("phoneNormalized"),
    // Véhicule (facultatif).
    vehicleType: text("vehicleType"),
    vehicleBrand: text("vehicleBrand"),
    vehicleModel: text("vehicleModel"),
    vehiclePlate: text("vehiclePlate"),
    // Besoin / prestation recherchée (texte libre court).
    serviceInterest: text("serviceInterest"),
    // Résumé interne (jamais envoyé au prospect).
    internalSummary: text("internalSummary"),
    // Motif de perte (facultatif) — voir LEAD_LOST_REASONS.
    lostReason: text("lostReason"),
    // Relance planifiée (fuseau tenant appliqué en amont).
    nextFollowUpAt: timestamp("nextFollowUpAt"),
    // Jalons temporels du cycle de vie.
    contactedAt: timestamp("contactedAt"),
    appointmentBookedAt: timestamp("appointmentBookedAt"),
    convertedAt: timestamp("convertedAt"),
    lostAt: timestamp("lostAt"),
    // Réservation réelle liée (jamais un 2e moteur de réservation).
    linkedBookingId: integer("linkedBookingId"),
    // Attribution source externe (préparation Meta / formulaires / imports).
    sourceExternalId: text("sourceExternalId"),
    sourceChannel: text("sourceChannel"),
    campaignExternalId: text("campaignExternalId"),
    campaignName: text("campaignName"),
    formExternalId: text("formExternalId"),
    adExternalId: text("adExternalId"),
    // Petites métadonnées d'attribution UNIQUEMENT (pas une poubelle).
    sourceMetadata: jsonb("sourceMetadata"),
    // L125 : la colonne "kind" ('particulier' | 'pro', voir LEAD_KINDS) est ajoutée par
    // scripts/flow-profiles-migration.sql mais VOLONTAIREMENT absente du schéma Drizzle :
    // ainsi le CRM ne tombe pas si le code est déployé avant la migration. Elle sera
    // déclarée ici par L126 (création de prospects pro), une fois la migration en prod.
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("leads_companyId_idx").on(t.companyId),
    byCompanyStatus: index("leads_company_status_idx").on(t.companyId, t.status),
    byCompanyCreated: index("leads_company_createdAt_idx").on(t.companyId, t.createdAt),
    byCompanyFollowUp: index("leads_company_followUp_idx").on(t.companyId, t.nextFollowUpAt),
    byCompanyEmail: index("leads_company_email_idx").on(t.companyId, t.emailNormalized),
    byCompanyPhone: index("leads_company_phone_idx").on(t.companyId, t.phoneNormalized),
    // Idempotence des sources externes (Meta Lead ID, ID custom_request…).
    bySourceExternal: uniqueIndex("leads_company_source_external_key")
      .on(t.companyId, t.source, t.sourceExternalId)
      .where(sql`${t.sourceExternalId} IS NOT NULL`),
  }),
)

/* -------------------------------------------------------------------------- */
/*  L125 — FLOW : assistant de l'espace pro. Une ligne par entreprise.        */
/*  Lecture / écriture UNIQUEMENT via lib/flow/server.ts (companyId serveur). */
/*  Valeurs validées par lib/flow/types.ts (jamais une valeur du navigateur). */
/* -------------------------------------------------------------------------- */
export const flowProfiles = pgTable(
  "flow_profiles",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    stage: text("stage").notNull().default("starting"),
    blockers: text("blockers").array().notNull().default(sql`'{}'::text[]`),
    channels: text("channels").array().notNull().default(sql`'{}'::text[]`),
    permissions: jsonb("permissions").notNull().default({}),
    // Suivi des actions du plan : { [clé]: { state: done|later|dismissed, at: ISO } }.
    actions: jsonb("actions").notNull().default({}),
    helpEnabled: boolean("helpEnabled").notNull().default(true),
    answeredAt: timestamp("answeredAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: uniqueIndex("flow_profiles_companyId_key").on(t.companyId),
  }),
)

/**
 * Historique / activité d'un prospect. Suppression EN CASCADE avec le prospect
 * (et avec l'entreprise). `metadata` (jsonb) reste réservé à de petites données
 * structurées (ancien/nouveau statut, motif de perte…). `createdByUserId` est un
 * identifiant technique (jamais d'email en clair).
 */
export const leadActivities = pgTable(
  "lead_activities",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    leadId: integer("leadId")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    // Type d'activité (voir LEAD_ACTIVITY_TYPES).
    type: text("type").notNull(),
    message: text("message"),
    metadata: jsonb("metadata"),
    createdByUserId: text("createdByUserId"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    byLead: index("lead_activities_leadId_idx").on(t.leadId),
    byCompany: index("lead_activities_companyId_idx").on(t.companyId),
  }),
)

/* -------------------------------------------------------------------------- */
/*  Analytics de visites (sites publics tenant) — V1 agrégats journaliers      */
/*  Ajout ADDITIF : ne modifie aucune table existante. Isolation par           */
/*  companyId, aucune donnée personnelle stockée (pas d'IP, pas d'email).      */
/* -------------------------------------------------------------------------- */

/**
 * Agrégats journaliers par entreprise : une ligne par (companyId, date).
 * Compteurs incrémentés via upsert atomique. Le champ `meta` (jsonb) est prévu
 * pour de futures dimensions (sources de trafic, UTM…) sans migration.
 */
export const tenantAnalyticsDaily = pgTable(
  "tenant_analytics_daily",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId").notNull(),
    // Jour local au format YYYY-MM-DD (agrégation par journée).
    date: text("date").notNull(),
    pageViews: integer("pageViews").notNull().default(0),
    uniqueVisitors: integer("uniqueVisitors").notNull().default(0),
    // Futur taux de conversion : clic "Réserver" et réservation terminée.
    bookingClicks: integer("bookingClicks").notNull().default(0),
    bookingsCompleted: integer("bookingsCompleted").notNull().default(0),
    // Extension future (sources, UTM, campagnes) sans nouvelle migration.
    meta: jsonb("meta"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    // Un seul agrégat par entreprise et par jour (cible des upserts).
    byCompanyDate: unique("tenant_analytics_daily_company_date_key").on(t.companyId, t.date),
  }),
)

/**
 * Table minimaliste de déduplication des visiteurs uniques du jour.
 * Stocke uniquement un identifiant anonyme de navigateur (cookie) + le jour.
 * Aucune donnée personnelle. L'unicité (companyId, date, visitorId) permet de
 * détecter la première vue du jour d'un visiteur de façon atomique.
 */
export const tenantAnalyticsVisits = pgTable(
  "tenant_analytics_visits",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId").notNull(),
    date: text("date").notNull(),
    // Identifiant anonyme opaque généré côté navigateur (non nominatif).
    visitorId: text("visitorId").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyDateVisitor: unique("tenant_analytics_visits_key").on(t.companyId, t.date, t.visitorId),
  }),
)

/* -------------------------------------------------------------------------- */
/*  Paiements en ligne (V1 : Stripe Connect) — ajout ADDITIF                   */
/*  Architecture générique multi-provider : le métier ne dépend jamais de      */
/*  Stripe. Isolation stricte par companyId. Aucune donnée bancaire stockée.   */
/* -------------------------------------------------------------------------- */

/**
 * Réglages plateforme (une seule ligne, id = 1). Contient la commission
 * DetailFlow par défaut, modifiable depuis le Super Admin (sans toucher au code).
 * Exprimée en points de base (bps) : 300 = 3,00 %.
 */
export const platformSettings = pgTable("platform_settings", {
  id: integer("id").primaryKey().default(1),
  defaultPlatformFeeBps: integer("defaultPlatformFeeBps").notNull().default(300),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

/* -------------------------------------------------------------------------- */
/*  L109 — « Les nouveautés DetailFlow » par e-mail (tables de PLATEFORME,     */
/*  sans companyId, accessibles au seul super-admin et aux tâches serveur).    */
/*  Migration : scripts/l109-newsletter-migration.sql                         */
/* -------------------------------------------------------------------------- */

/** Prospects importés en CSV depuis le super-admin. E-mail en minuscules. */
export const newsletterContacts = pgTable("newsletter_contacts", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  firstName: text("firstName"),
  company: text("company"),
  // Code pays ISO à 2 lettres (FR, CH…) ; null = inconnu (aucun envoi).
  country: text("country"),
  consent: boolean("consent").notNull().default(false),
  source: text("source"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

/** Adresses à ne plus jamais contacter : unsubscribed | bounced | complained. Survit aux réimports. */
export const newsletterBlocklist = pgTable("newsletter_blocklist", {
  email: text("email").primaryKey(),
  reason: text("reason").notNull(),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
})

/** Une campagne au maximum par date d'envoi (heure de Paris). status : sending | done. */
export const newsletterCampaigns = pgTable("newsletter_campaigns", {
  id: serial("id").primaryKey(),
  sendDate: date("sendDate", { mode: "string" }).notNull().unique(),
  subject: text("subject").notNull(),
  // Toutes les nouveautés marquées envoyées par cette campagne.
  newsIds: jsonb("newsIds").notNull(),
  // Nouveautés affichées dans l'e-mail (figées à la création).
  items: jsonb("items").notNull(),
  status: text("status").notNull().default("sending"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  completedAt: timestamp("completedAt"),
  // L169 (scripts/l169-conseils-campagnes-migration.sql) : nouveautes (mardi) | conseil (jeudi) | campagne.
  kind: text("kind").notNull().default("nouveautes"),
  // Conseil : identifiant du pack ; campagne : « S<id> » de newsletter_scheduled_campaigns.
  adviceId: text("adviceId"),
})

/** L169 — Campagnes saisies par le super-admin, envoyées une seule fois à `sendOn`. status : scheduled | sent | cancelled. */
export const newsletterScheduledCampaigns = pgTable("newsletter_scheduled_campaigns", {
  id: serial("id").primaryKey(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  ctaLabel: text("ctaLabel").notNull(),
  ctaHref: text("ctaHref").notNull(),
  sendOn: date("sendOn", { mode: "string" }).notNull(),
  status: text("status").notNull().default("scheduled"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
})

/** Un envoi au maximum par campagne et par adresse. status : sending | sent | failed | complained. */
export const newsletterDeliveries = pgTable(
  "newsletter_deliveries",
  {
    id: serial("id").primaryKey(),
    campaignId: integer("campaignId")
      .notNull()
      .references(() => newsletterCampaigns.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    // Jour d'envoi (heure de Paris) : sert aux paliers de montée en charge.
    dayKey: date("dayKey", { mode: "string" }).notNull(),
    status: text("status").notNull().default("sending"),
    messageId: text("messageId"),
    // Ticket « 2/2 » (migration scripts/l109-newsletter-tickets-migration.sql) : réservé puis identifiant Resend.
    part2SentAt: timestamp("part2SentAt"),
    part2MessageId: text("part2MessageId"),
    openedAt: timestamp("openedAt"),
    unsubscribedAt: timestamp("unsubscribedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqCampaignEmail: unique("newsletter_deliveries_campaign_email_unique").on(t.campaignId, t.email),
    byDay: index("newsletter_deliveries_dayKey_idx").on(t.dayKey),
    byMessage: index("newsletter_deliveries_messageId_idx").on(t.messageId),
    byEmail: index("newsletter_deliveries_email_idx").on(t.email),
  }),
)

/** Réglage unique (id = 1). Envois SUSPENDUS par défaut jusqu'au clic « Activer ». */
export const newsletterSettings = pgTable("newsletter_settings", {
  id: integer("id").primaryKey().default(1),
  paused: boolean("paused").notNull().default(true),
  pausedReason: text("pausedReason"),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

/** Événements webhook Resend déjà traités (identifiant svix-id) : rejouer = sans effet. */
export const newsletterWebhookEvents = pgTable("newsletter_webhook_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
})

/**
 * Un paiement en ligne rattaché à une réservation. Le taux de commission
 * réellement appliqué est FIGÉ ici au moment de la transaction (jamais
 * recalculé a posteriori). Montants en centimes. `provider`/`externalPaymentId`
 * abstraits pour permettre d'autres fournisseurs (SumUp…) sans refonte.
 */
export const payments = pgTable(
  "payments",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    bookingId: integer("bookingId")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    provider: text("provider").notNull().default("stripe"),
    // Identifiant de la session/intent chez le provider (idempotence + rapprochement).
    externalPaymentId: text("externalPaymentId"),
    // "deposit" | "full_payment"
    type: text("type").notNull(),
    // Statut GÉNÉRIQUE DetailFlow (indépendant de Stripe) :
    // pending | processing | paid | failed | cancelled | refunded | partially_refunded
    status: text("status").notNull().default("pending"),
    currency: text("currency").notNull().default("EUR"),
    grossAmountCents: integer("grossAmountCents").notNull(),
    // Taux + montant de commission FIGÉS à la transaction.
    platformFeeBps: integer("platformFeeBps").notNull(),
    platformFeeAmountCents: integer("platformFeeAmountCents").notNull(),
    // Frais provider (Stripe) si connus via le webhook, sinon null.
    providerFeeAmountCents: integer("providerFeeAmountCents"),
    // Net encaissé par le professionnel si connu, sinon null.
    netAmountCents: integer("netAmountCents"),
    refundedAmountCents: integer("refundedAmountCents").notNull().default(0),
    // Extension future (métadonnées provider, reçu…) sans migration.
    meta: jsonb("meta"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    paidAt: timestamp("paidAt"),
    failedAt: timestamp("failedAt"),
    refundedAt: timestamp("refundedAt"),
  },
  (t) => ({
    byCompany: index("payments_companyId_idx").on(t.companyId),
    byBooking: index("payments_bookingId_idx").on(t.bookingId),
    // Idempotence : un même paiement provider ne peut exister qu'une fois.
    uniqExternal: unique("payments_external_key").on(t.provider, t.externalPaymentId),
  }),
)

/**
 * Journal d'idempotence des événements webhook provider. Un eventId déjà présent
 * signifie "déjà traité" → l'appel répété est ignoré (aucun double paiement /
 * double commission / double mutation de réservation).
 */
export const paymentEvents = pgTable("payment_events", {
  // Identifiant d'événement du provider (ex. Stripe `evt_...`) — clé primaire.
  eventId: text("eventId").primaryKey(),
  provider: text("provider").notNull().default("stripe"),
  type: text("type"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
})

/**
 * Un remboursement rattaché à un `payment`. Chaque remboursement est une
 * OPÉRATION DISTINCTE : le paiement d'origine n'est jamais modifié/supprimé,
 * seuls ses agrégats (`refundedAmountCents`/`refundedAt`/`status`) sont
 * recalculés à partir des lignes `refunds` réellement `succeeded`.
 * Montants en centimes entiers. Persistance requise via
 * `scripts/refunds-table-migration.sql` (migration additive, non exécutée ici).
 */
/**
 * Plafond mensuel des commissions Stripe Connect (aligné sur
 * scripts/platform-fee-ledger-migration.sql). Accès via
 * lib/payments/platform-fee-ledger.ts uniquement (verrou FOR UPDATE).
 */
export const platformFeeMonthlyCounters = pgTable(
  "platform_fee_monthly_counters",
  {
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    monthKey: text("monthKey").notNull(),
    consumedCents: integer("consumedCents").notNull().default(0),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    pk: uniqueIndex("platform_fee_monthly_counters_pkey").on(t.companyId, t.monthKey),
    monthKeyFormat: check(
      "platform_fee_counters_month_key_format",
      sql`${t.monthKey} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`,
    ),
    consumedNonNegative: check("platform_fee_counters_consumed_non_negative", sql`${t.consumedCents} >= 0`),
  }),
)

export const platformFeeReservations = pgTable(
  "platform_fee_reservations",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    bookingId: integer("bookingId").references(() => bookings.id, { onDelete: "set null" }),
    monthKey: text("monthKey").notNull(),
    attemptKey: text("attemptKey").notNull(),
    externalPaymentId: text("externalPaymentId"),
    grossAmountCents: integer("grossAmountCents").notNull(),
    feeBps: integer("feeBps").notNull(),
    monthlyCapCents: integer("monthlyCapCents"),
    feeSource: text("feeSource").notNull(),
    reservedCents: integer("reservedCents").notNull(),
    refundReleasedCents: integer("refundReleasedCents").notNull().default(0),
    // reserved | consumed | released
    status: text("status").notNull().default("reserved"),
    releaseReason: text("releaseReason"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    consumedAt: timestamp("consumedAt"),
    releasedAt: timestamp("releasedAt"),
  },
  (t) => ({
    activeAttempt: uniqueIndex("platform_fee_res_active_attempt_key")
      .on(t.attemptKey)
      .where(sql`${t.status} in ('reserved', 'consumed')`),
    externalKey: uniqueIndex("platform_fee_res_external_key")
      .on(t.externalPaymentId)
      .where(sql`${t.externalPaymentId} is not null`),
    byCompanyMonth: index("platform_fee_res_company_month_idx").on(t.companyId, t.monthKey),
    statusValid: check("platform_fee_res_status_valid", sql`${t.status} in ('reserved', 'consumed', 'released')`),
    refundBounds: check(
      "platform_fee_res_refund_bounds",
      sql`${t.refundReleasedCents} between 0 and ${t.reservedCents}`,
    ),
  }),
)

export const refunds = pgTable(
  "refunds",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    paymentId: integer("paymentId")
      .notNull()
      .references(() => payments.id, { onDelete: "restrict" }),
    bookingId: integer("bookingId")
      .notNull()
      .references(() => bookings.id, { onDelete: "restrict" }),
    provider: text("provider").notNull().default("stripe"),
    // Identifiant Stripe du remboursement (re_...), connu après appel/webhook.
    externalRefundId: text("externalRefundId"),
    amountCents: integer("amountCents").notNull(),
    currency: text("currency").notNull().default("EUR"),
    // Motif obligatoire (jamais de donnée bancaire/personnelle sensible).
    reason: text("reason").notNull(),
    // requested | pending | succeeded | failed | canceled
    status: text("status").notNull().default("pending"),
    // Traçabilité de l'opérateur (id user), sans donnée personnelle client.
    initiatedByUserId: text("initiatedByUserId"),
    // Clé d'idempotence STABLE (anti double clic / double création).
    idempotencyKey: text("idempotencyKey"),
    meta: jsonb("meta").notNull().default({}),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    succeededAt: timestamp("succeededAt"),
    failedAt: timestamp("failedAt"),
    canceledAt: timestamp("canceledAt"),
  },
  (t) => ({
    byCompany: index("refunds_companyId_idx").on(t.companyId),
    byPayment: index("refunds_paymentId_idx").on(t.paymentId),
    byBooking: index("refunds_bookingId_idx").on(t.bookingId),
    // Filtres fréquents : par tenant + statut, et par tenant + date.
    byCompanyStatus: index("refunds_company_status_idx").on(t.companyId, t.status),
    byCompanyCreated: index("refunds_company_created_idx").on(t.companyId, t.createdAt),
    // Idempotence webhook : un remboursement Stripe ne peut exister qu'une fois.
    uniqExternal: unique("refunds_external_key").on(t.provider, t.externalRefundId),
    // Idempotence création : un double clic réutilise la clé => une seule ligne.
    uniqIdem: unique("refunds_idempotency_key").on(t.idempotencyKey),
    // Garanties SQL alignées sur scripts/refunds-table-migration.sql.
    amountPositive: check("refunds_amount_positive", sql`${t.amountCents} > 0`),
    reasonLen: check("refunds_reason_len", sql`char_length(${t.reason}) between 1 and 500`),
    statusValid: check(
      "refunds_status_valid",
      sql`${t.status} in ('requested', 'pending', 'succeeded', 'failed', 'canceled')`,
    ),
    currencyIso: check("refunds_currency_iso", sql`${t.currency} ~ '^[A-Z]{3}$'`),
  }),
)

/**
 * Idempotence du webhook Stripe BILLING (abonnements) — voir
 * scripts/billing-events-migration.sql. Une ligne n'est écrite qu'après le
 * traitement RÉUSSI de l'événement. Les événements Lifetime n'y passent pas.
 */
export const billingEvents = pgTable(
  "billing_events",
  {
    eventId: text("eventId").primaryKey(),
    eventType: text("eventType").notNull(),
    processedAt: timestamp("processedAt").notNull().defaultNow(),
  },
  (t) => ({
    byProcessedAt: index("billing_events_processedAt_idx").on(t.processedAt),
  }),
)

/* -------------------------------------------------------------------------- */
/*  Abonnements clients (entretien) — vendus PAR un tenant À ses clients.     */
/*  Stripe CONNECT uniquement (compte companies.stripeAccountId). Ne jamais   */
/*  mélanger avec le Billing SaaS DetailFlow. Aligné sur                      */
/*  scripts/customer-subscriptions-schema-migration.sql (non exécutée).       */
/*                                                                            */
/*  Isolation tenant : les FK internes au module sont COMPOSITES              */
/*  (companyId, …) → une ligne du tenant A ne peut pas référencer une ligne   */
/*  du tenant B. Les FK vers tables existantes (clients, services, bookings)  */
/*  sont simples : le service serveur DOIT vérifier leur companyId.           */
/*  Historique : aucun ON DELETE CASCADE ; on archive / annule, on ne         */
/*  supprime pas. Opérations critiques (capacité max actifs, réservation du   */
/*  dernier droit, véhicule actif, génération de cycle) : transactionnelles   */
/*  côté serveur, jamais garanties par l'UI.                                  */
/* -------------------------------------------------------------------------- */

export const maintenancePlans = pgTable(
  "maintenance_plans",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    description: text("description"),
    // Prix COURANT PAR PÉRIODE DE FACTURATION (jamais implicitement « mensuel ») ;
    // les contrats conservent leur propre snapshot.
    priceCents: integer("priceCents").notNull(),
    currency: text("currency").notNull().default("EUR"),
    // Période de facturation : week | month × count (ex. month/1, week/4).
    // V1 : un cycle de droits = une période de facturation.
    billingIntervalUnit: text("billingIntervalUnit").notNull().default("month"),
    billingIntervalCount: integer("billingIntervalCount").notNull().default(1),
    // Prestations incluses par période de facturation (non reportables).
    includedUsesPerCycle: integer("includedUsesPerCycle").notNull().default(1),
    // Engagement : none/0 | month/N (mois calendaires) | billing_cycle/N (N échéances).
    // N mois ≠ N paiements (week/4 sur 6 mois ≈ 7 échéances) : dates calculées par le service.
    commitmentUnit: text("commitmentUnit").notNull().default("none"),
    commitmentCount: integer("commitmentCount").notNull().default(0),
    // Fin de terme : none (arrêt) | same_term (nouveau terme identique) | open_ended (sans engagement).
    renewalMode: text("renewalMode").notNull().default("open_ended"),
    // Préavis/rappel configurable avant renouvellement (aucune durée légale codée en dur).
    renewalNoticeDays: integer("renewalNoticeDays"),
    initialServiceId: integer("initialServiceId").references(() => services.id, { onDelete: "set null" }),
    // Prestation RÉCURRENTE incluse (V1 : une seule). Distincte de initialServiceId
    // (nettoyage initial). Même tenant vérifié côté serveur ; requise pour une formule active.
    includedServiceId: integer("includedServiceId").references(() => services.id, { onDelete: "set null" }),
    initialCleaningRequired: boolean("initialCleaningRequired").notNull().default(false),
    allowRecurringPayment: boolean("allowRecurringPayment").notNull().default(true),
    allowPrepaidPayment: boolean("allowPrepaidPayment").notNull().default(false),
    // Prépaiement = N périodes de facturation (pas N mois).
    prepaidBillingCycles: integer("prepaidBillingCycles"),
    // L27 — période de droits (1 | 3 | 12 mois) indépendante de l'échéancier ; NULL = V1.
    // Renseignée : billingInterval = month × rightsPeriodMonths et priceCents = prix de la période.
    rightsPeriodMonths: integer("rightsPeriodMonths"),
    // period (en une fois par période) | monthly | customer_choice ; NULL = V1.
    paymentSchedule: text("paymentSchedule"),
    // public | unlisted | private
    visibility: text("visibility").notNull().default("public"),
    // draft | active | archived
    status: text("status").notNull().default("draft"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    archivedAt: timestamp("archivedAt"),
  },
  (t) => ({
    // Cible des FK composites ; couvre aussi les recherches par companyId.
    tenantKey: unique("maintenance_plans_company_id_key").on(t.companyId, t.id),
    byCompanyStatus: index("maintenance_plans_company_status_idx").on(t.companyId, t.status),
    priceNonNegative: check("maintenance_plans_price_non_negative", sql`${t.priceCents} >= 0`),
    usesPositive: check("maintenance_plans_uses_positive", sql`${t.includedUsesPerCycle} > 0`),
    billingIntervalValid: check(
      "maintenance_plans_billing_interval_valid",
      sql`${t.billingIntervalUnit} in ('week', 'month') and ${t.billingIntervalCount} > 0`,
    ),
    commitmentValid: check(
      "maintenance_plans_commitment_valid",
      sql`${t.commitmentUnit} in ('none', 'month', 'billing_cycle') and ((${t.commitmentUnit} = 'none' and ${t.commitmentCount} = 0) or (${t.commitmentUnit} <> 'none' and ${t.commitmentCount} > 0))`,
    ),
    renewalModeValid: check(
      "maintenance_plans_renewal_mode_valid",
      sql`${t.renewalMode} in ('none', 'same_term', 'open_ended') and (${t.renewalMode} <> 'same_term' or ${t.commitmentUnit} <> 'none')`,
    ),
    renewalNoticeDaysValid: check(
      "maintenance_plans_renewal_notice_days_valid",
      sql`${t.renewalNoticeDays} is null or ${t.renewalNoticeDays} >= 0`,
    ),
    prepaidCyclesValid: check(
      "maintenance_plans_prepaid_cycles_valid",
      sql`(${t.prepaidBillingCycles} is null or ${t.prepaidBillingCycles} > 0) and (not ${t.allowPrepaidPayment} or ${t.prepaidBillingCycles} is not null)`,
    ),
    paymentModeAllowed: check(
      "maintenance_plans_payment_mode_allowed",
      sql`${t.allowRecurringPayment} or ${t.allowPrepaidPayment}`,
    ),
    visibilityValid: check(
      "maintenance_plans_visibility_valid",
      sql`${t.visibility} in ('public', 'unlisted', 'private')`,
    ),
    statusValid: check("maintenance_plans_status_valid", sql`${t.status} in ('draft', 'active', 'archived')`),
    currencyIso: check("maintenance_plans_currency_iso", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    rightsPeriodValid: check(
      "maintenance_plans_rights_period_valid",
      sql`(${t.rightsPeriodMonths} is null and ${t.paymentSchedule} is null) or (${t.rightsPeriodMonths} in (1, 3, 12) and ${t.paymentSchedule} in ('period', 'monthly', 'customer_choice'))`,
    ),
  }),
)

export const maintenanceSubscriptions = pgTable(
  "maintenance_subscriptions",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    // Lien vers la formule d'origine ; les conditions contractuelles vivent dans les snapshots.
    planId: integer("planId"),
    // Fiche client CRM si connue ; le snapshot ci-dessous fait foi historiquement.
    customerId: integer("customerId").references(() => clients.id, { onDelete: "set null" }),
    // Statut MÉTIER DetailFlow, jamais un statut Stripe brut. Seuls les statuts
    // « actifs » (définis par le service) consomment une place de la limite.
    status: text("status").notNull().default("pending_payment"),
    // recurring | prepaid
    paymentMode: text("paymentMode").notNull(),
    currency: text("currency").notNull().default("EUR"),
    customerName: text("customerName").notNull(),
    customerEmail: text("customerEmail").notNull(),
    customerPhone: text("customerPhone"),
    // Conditions contractuelles figées : une modification de la formule ne change jamais un contrat existant.
    planNameSnapshot: text("planNameSnapshot").notNull(),
    // Prix par période de facturation.
    priceCentsSnapshot: integer("priceCentsSnapshot").notNull(),
    billingIntervalUnitSnapshot: text("billingIntervalUnitSnapshot").notNull(),
    billingIntervalCountSnapshot: integer("billingIntervalCountSnapshot").notNull(),
    includedUsesPerCycleSnapshot: integer("includedUsesPerCycleSnapshot").notNull(),
    commitmentUnitSnapshot: text("commitmentUnitSnapshot").notNull(),
    commitmentCountSnapshot: integer("commitmentCountSnapshot").notNull(),
    renewalModeSnapshot: text("renewalModeSnapshot").notNull(),
    renewalNoticeDaysSnapshot: integer("renewalNoticeDaysSnapshot"),
    prepaidBillingCyclesSnapshot: integer("prepaidBillingCyclesSnapshot"),
    // L27 — paiement mensuel d'une période de droits ; NULL = V1 (droits = facturation).
    // priceCentsSnapshot = mensualité ; la dernière échéance de chaque période porte l'écart d'arrondi.
    rightsPeriodMonthsSnapshot: integer("rightsPeriodMonthsSnapshot"),
    periodPriceCentsSnapshot: integer("periodPriceCentsSnapshot"),
    installmentsPerPeriodSnapshot: integer("installmentsPerPeriodSnapshot"),
    // Prestation récurrente incluse : le nom accepté par le client fait foi.
    includedServiceId: integer("includedServiceId").references(() => services.id, { onDelete: "set null" }),
    includedServiceNameSnapshot: text("includedServiceNameSnapshot"),
    // Clé d'idempotence DÉRIVÉE serveur (sha256 companyId + opération + clé caller).
    creationIdempotencyKey: text("creationIdempotencyKey"),
    // Nettoyage initial figé à la souscription (indépendant du prix courant de services).
    initialCleaningRequiredSnapshot: boolean("initialCleaningRequiredSnapshot").notNull().default(false),
    initialServiceNameSnapshot: text("initialServiceNameSnapshot"),
    initialServicePriceCentsSnapshot: integer("initialServicePriceCentsSnapshot"),
    termsAcceptedAt: timestamp("termsAcceptedAt"),
    termsVersion: text("termsVersion"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    startedAt: timestamp("startedAt"),
    activatedAt: timestamp("activatedAt"),
    // Référence stable des futurs cycles (anchor + billingInterval*Snapshot).
    billingAnchorAt: timestamp("billingAnchorAt"),
    // Terme d'engagement en cours ; avance à chaque renouvellement same_term
    // (historique des termes dans maintenance_audit_log).
    currentTermStartedAt: timestamp("currentTermStartedAt"),
    currentTermEndsAt: timestamp("currentTermEndsAt"),
    renewalNoticeSentAt: timestamp("renewalNoticeSentAt"),
    // Non-renouvellement du PROCHAIN terme : le contrat court jusqu'à son
    // échéance. Distinct d'une résiliation (cancel*).
    renewalOptOutAt: timestamp("renewalOptOutAt"),
    // Fin de la période prépayée (pas de renouvellement automatique).
    prepaidUntil: timestamp("prepaidUntil"),
    // Annulation en 3 temps : demande → date prévue → effective. Révocable tant
    // que cancelledAt est null. Annulation ≠ remboursement.
    cancelRequestedAt: timestamp("cancelRequestedAt"),
    cancelAt: timestamp("cancelAt"),
    cancelledAt: timestamp("cancelledAt"),
    suspendedAt: timestamp("suspendedAt"),
    endedAt: timestamp("endedAt"),
    provider: text("provider").notNull().default("stripe"),
    // Snapshot du compte provider réellement utilisé (ex. acct_…), indépendant
    // de la valeur courante de companies.stripeAccountId.
    providerAccountId: text("providerAccountId"),
    externalCustomerId: text("externalCustomerId"),
    externalSubscriptionId: text("externalSubscriptionId"),
    externalCheckoutSessionId: text("externalCheckoutSessionId"),
    // Hash (jamais le token en clair) du futur lien de gestion client.
    manageTokenHash: text("manageTokenHash"),
  },
  (t) => ({
    tenantKey: unique("maintenance_subscriptions_company_id_key").on(t.companyId, t.id),
    planFk: foreignKey({
      name: "maintenance_subscriptions_plan_fk",
      columns: [t.companyId, t.planId],
      foreignColumns: [maintenancePlans.companyId, maintenancePlans.id],
    }).onDelete("restrict"),
    byCompanyStatus: index("maintenance_subscriptions_company_status_idx").on(t.companyId, t.status),
    byPlan: index("maintenance_subscriptions_planId_idx").on(t.planId),
    byCustomer: index("maintenance_subscriptions_customerId_idx").on(t.customerId),
    // Les IDs externes ne sont uniques qu'au sein d'un compte provider.
    uniqExternalSubscription: uniqueIndex("maintenance_subscriptions_external_subscription_key")
      .on(t.provider, t.providerAccountId, t.externalSubscriptionId)
      .where(sql`${t.externalSubscriptionId} is not null`),
    uniqCheckoutSession: uniqueIndex("maintenance_subscriptions_checkout_session_key")
      .on(t.provider, t.providerAccountId, t.externalCheckoutSessionId)
      .where(sql`${t.externalCheckoutSessionId} is not null`),
    byExternalCustomer: index("maintenance_subscriptions_external_customer_idx")
      .on(t.providerAccountId, t.externalCustomerId)
      .where(sql`${t.externalCustomerId} is not null`),
    externalIdsNeedAccount: check(
      "maintenance_subscriptions_external_ids_need_account",
      sql`${t.providerAccountId} is not null or (${t.externalCustomerId} is null and ${t.externalSubscriptionId} is null and ${t.externalCheckoutSessionId} is null)`,
    ),
    initialServicePriceNonNegative: check(
      "maintenance_subscriptions_initial_service_price_non_negative",
      sql`${t.initialServicePriceCentsSnapshot} is null or ${t.initialServicePriceCentsSnapshot} >= 0`,
    ),
    termsVersionRequired: check(
      "maintenance_subscriptions_terms_version_required",
      sql`${t.termsAcceptedAt} is null or ${t.termsVersion} is not null`,
    ),
    uniqCreationIdempotency: uniqueIndex("maintenance_subscriptions_creation_idempotency_key")
      .on(t.companyId, t.creationIdempotencyKey)
      .where(sql`${t.creationIdempotencyKey} is not null`),
    uniqManageToken: uniqueIndex("maintenance_subscriptions_manage_token_key")
      .on(t.manageTokenHash)
      .where(sql`${t.manageTokenHash} is not null`),
    statusValid: check(
      "maintenance_subscriptions_status_valid",
      sql`${t.status} in ('pending_initial_cleaning', 'pending_payment', 'active', 'past_due', 'cancel_scheduled', 'suspended', 'cancelled', 'expired', 'ended')`,
    ),
    paymentModeValid: check(
      "maintenance_subscriptions_payment_mode_valid",
      sql`${t.paymentMode} in ('recurring', 'prepaid')`,
    ),
    // V1 : un contrat prépayé expire proprement, sans renouvellement automatique.
    prepaidCyclesValid: check(
      "maintenance_subscriptions_prepaid_cycles_valid",
      sql`(${t.paymentMode} = 'prepaid') = (${t.prepaidBillingCyclesSnapshot} is not null) and (${t.prepaidBillingCyclesSnapshot} is null or ${t.prepaidBillingCyclesSnapshot} > 0) and (${t.paymentMode} <> 'prepaid' or ${t.renewalModeSnapshot} = 'none')`,
    ),
    billingIntervalValid: check(
      "maintenance_subscriptions_billing_interval_valid",
      sql`${t.billingIntervalUnitSnapshot} in ('week', 'month') and ${t.billingIntervalCountSnapshot} > 0`,
    ),
    commitmentValid: check(
      "maintenance_subscriptions_commitment_valid",
      sql`${t.commitmentUnitSnapshot} in ('none', 'month', 'billing_cycle') and ((${t.commitmentUnitSnapshot} = 'none' and ${t.commitmentCountSnapshot} = 0) or (${t.commitmentUnitSnapshot} <> 'none' and ${t.commitmentCountSnapshot} > 0))`,
    ),
    renewalModeValid: check(
      "maintenance_subscriptions_renewal_mode_valid",
      sql`${t.renewalModeSnapshot} in ('none', 'same_term', 'open_ended') and (${t.renewalModeSnapshot} <> 'same_term' or ${t.commitmentUnitSnapshot} <> 'none')`,
    ),
    renewalNoticeDaysValid: check(
      "maintenance_subscriptions_renewal_notice_days_valid",
      sql`${t.renewalNoticeDaysSnapshot} is null or ${t.renewalNoticeDaysSnapshot} >= 0`,
    ),
    currentTermValid: check(
      "maintenance_subscriptions_current_term_valid",
      sql`${t.currentTermStartedAt} is null or ${t.currentTermEndsAt} is null or ${t.currentTermEndsAt} > ${t.currentTermStartedAt}`,
    ),
    // Scheduler (cross-tenant) : fins de terme, rappels non envoyés, non-renouvellements.
    byStatusTermEnd: index("maintenance_subscriptions_status_term_end_idx")
      .on(t.status, t.currentTermEndsAt)
      .where(sql`${t.currentTermEndsAt} is not null`),
    priceNonNegative: check(
      "maintenance_subscriptions_price_non_negative",
      sql`${t.priceCentsSnapshot} >= 0`,
    ),
    usesPositive: check(
      "maintenance_subscriptions_uses_positive",
      sql`${t.includedUsesPerCycleSnapshot} > 0`,
    ),
    currencyIso: check("maintenance_subscriptions_currency_iso", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    rightsPeriodValid: check(
      "maintenance_subscriptions_rights_period_valid",
      sql`(${t.rightsPeriodMonthsSnapshot} is null and ${t.periodPriceCentsSnapshot} is null and ${t.installmentsPerPeriodSnapshot} is null) or (${t.rightsPeriodMonthsSnapshot} > 0 and ${t.periodPriceCentsSnapshot} > 0 and ${t.installmentsPerPeriodSnapshot} > 0 and ${t.paymentMode} = 'recurring')`,
    ),
  }),
)

export const maintenanceSubscriptionVehicles = pgTable(
  "maintenance_subscription_vehicles",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    subscriptionId: integer("subscriptionId").notNull(),
    vehicleBrand: text("vehicleBrand").notNull(),
    vehicleModel: text("vehicleModel").notNull(),
    vehiclePlate: text("vehiclePlate"),
    vehicleTypeName: text("vehicleTypeName"),
    // Changement de véhicule = clôture (activeUntil) + nouvelle ligne, jamais un écrasement.
    activeFrom: timestamp("activeFrom").notNull().defaultNow(),
    activeUntil: timestamp("activeUntil"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    subscriptionFk: foreignKey({
      name: "maintenance_subscription_vehicles_subscription_fk",
      columns: [t.companyId, t.subscriptionId],
      foreignColumns: [maintenanceSubscriptions.companyId, maintenanceSubscriptions.id],
    }).onDelete("restrict"),
    byCompanySubscription: index("maintenance_subscription_vehicles_company_subscription_idx").on(
      t.companyId,
      t.subscriptionId,
    ),
    oneActiveVehicle: uniqueIndex("maintenance_subscription_vehicles_one_active_key")
      .on(t.subscriptionId)
      .where(sql`${t.activeUntil} is null`),
    periodValid: check(
      "maintenance_subscription_vehicles_period_valid",
      sql`${t.activeUntil} is null or ${t.activeUntil} >= ${t.activeFrom}`,
    ),
  }),
)

export const maintenanceCycles = pgTable(
  "maintenance_cycles",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    subscriptionId: integer("subscriptionId").notNull(),
    cycleStart: timestamp("cycleStart").notNull(),
    cycleEnd: timestamp("cycleEnd").notNull(),
    // Une période de facturation, générée depuis billingAnchorAt + billingInterval*Snapshot.
    // Droits du cycle, non reportables au cycle suivant.
    includedUses: integer("includedUses").notNull(),
    // open | closed | void
    status: text("status").notNull().default("open"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    // Cible des FK composites (garantit cycle ∈ même abonnement ∈ même tenant).
    tenantKey: unique("maintenance_cycles_company_subscription_id_key").on(t.companyId, t.subscriptionId, t.id),
    subscriptionFk: foreignKey({
      name: "maintenance_cycles_subscription_fk",
      columns: [t.companyId, t.subscriptionId],
      foreignColumns: [maintenanceSubscriptions.companyId, maintenanceSubscriptions.id],
    }).onDelete("restrict"),
    uniqStart: unique("maintenance_cycles_subscription_start_key").on(t.subscriptionId, t.cycleStart),
    byCompanyStart: index("maintenance_cycles_company_start_idx").on(t.companyId, t.cycleStart),
    periodValid: check("maintenance_cycles_period_valid", sql`${t.cycleEnd} > ${t.cycleStart}`),
    usesNonNegative: check("maintenance_cycles_uses_non_negative", sql`${t.includedUses} >= 0`),
    statusValid: check("maintenance_cycles_status_valid", sql`${t.status} in ('open', 'closed', 'void')`),
  }),
)

export const maintenanceUses = pgTable(
  "maintenance_uses",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    subscriptionId: integer("subscriptionId").notNull(),
    cycleId: integer("cycleId").notNull(),
    bookingId: integer("bookingId").references(() => bookings.id, { onDelete: "set null" }),
    // available | reserved | completed | released | expired. La réservation du
    // dernier droit disponible devra être atomique (verrou/transaction serveur).
    status: text("status").notNull().default("available"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    reservedAt: timestamp("reservedAt"),
    completedAt: timestamp("completedAt"),
    releasedAt: timestamp("releasedAt"),
    expiredAt: timestamp("expiredAt"),
  },
  (t) => ({
    cycleFk: foreignKey({
      name: "maintenance_uses_cycle_fk",
      columns: [t.companyId, t.subscriptionId, t.cycleId],
      foreignColumns: [maintenanceCycles.companyId, maintenanceCycles.subscriptionId, maintenanceCycles.id],
    }).onDelete("restrict"),
    byCompanySubscription: index("maintenance_uses_company_subscription_idx").on(t.companyId, t.subscriptionId),
    byCycleStatus: index("maintenance_uses_cycle_status_idx").on(t.cycleId, t.status),
    byBooking: index("maintenance_uses_bookingId_idx").on(t.bookingId),
    // Une réservation ne consomme au plus qu'un droit en cours.
    uniqActiveBooking: uniqueIndex("maintenance_uses_active_booking_key")
      .on(t.bookingId)
      .where(sql`${t.bookingId} is not null and ${t.status} in ('reserved', 'completed')`),
    statusValid: check(
      "maintenance_uses_status_valid",
      sql`${t.status} in ('available', 'reserved', 'completed', 'released', 'expired')`,
    ),
  }),
)

export const maintenancePayments = pgTable(
  "maintenance_payments",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    subscriptionId: integer("subscriptionId").notNull(),
    cycleId: integer("cycleId"),
    provider: text("provider").notNull().default("stripe"),
    // Snapshot du compte provider sur lequel le paiement a été créé.
    providerAccountId: text("providerAccountId"),
    externalPaymentId: text("externalPaymentId"),
    externalInvoiceId: text("externalInvoiceId"),
    // recurring | prepaid | initial_cleaning | adjustment
    type: text("type").notNull(),
    // pending | processing | paid | failed | cancelled | refunded | partially_refunded
    status: text("status").notNull().default("pending"),
    currency: text("currency").notNull().default("EUR"),
    grossAmountCents: integer("grossAmountCents").notNull(),
    // Commission DetailFlow FIGÉE au paiement (snapshot), distincte des frais Stripe.
    platformFeeBps: integer("platformFeeBps").notNull(),
    platformFeeAmountCents: integer("platformFeeAmountCents").notNull(),
    providerFeeAmountCents: integer("providerFeeAmountCents"),
    netAmountCents: integer("netAmountCents"),
    refundedAmountCents: integer("refundedAmountCents").notNull().default(0),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    paidAt: timestamp("paidAt"),
    failedAt: timestamp("failedAt"),
    refundedAt: timestamp("refundedAt"),
    meta: jsonb("meta"),
  },
  (t) => ({
    subscriptionFk: foreignKey({
      name: "maintenance_payments_subscription_fk",
      columns: [t.companyId, t.subscriptionId],
      foreignColumns: [maintenanceSubscriptions.companyId, maintenanceSubscriptions.id],
    }).onDelete("restrict"),
    // MATCH SIMPLE : non vérifiée si cycleId est null (paiement hors cycle).
    cycleFk: foreignKey({
      name: "maintenance_payments_cycle_fk",
      columns: [t.companyId, t.subscriptionId, t.cycleId],
      foreignColumns: [maintenanceCycles.companyId, maintenanceCycles.subscriptionId, maintenanceCycles.id],
    }).onDelete("restrict"),
    byCompanySubscription: index("maintenance_payments_company_subscription_idx").on(
      t.companyId,
      t.subscriptionId,
    ),
    byCompanyStatus: index("maintenance_payments_company_status_idx").on(t.companyId, t.status),
    byExternalInvoice: index("maintenance_payments_external_invoice_idx")
      .on(t.externalInvoiceId)
      .where(sql`${t.externalInvoiceId} is not null`),
    // Idempotence webhook Connect, scopée par compte provider.
    uniqExternalPayment: uniqueIndex("maintenance_payments_external_payment_key")
      .on(t.provider, t.providerAccountId, t.externalPaymentId)
      .where(sql`${t.externalPaymentId} is not null`),
    // Une même facture provider ne produit jamais deux paiements DetailFlow.
    uniqExternalInvoice: uniqueIndex("maintenance_payments_external_invoice_key")
      .on(t.provider, t.providerAccountId, t.externalInvoiceId)
      .where(sql`${t.externalInvoiceId} is not null`),
    externalIdsNeedAccount: check(
      "maintenance_payments_external_ids_need_account",
      sql`${t.providerAccountId} is not null or (${t.externalPaymentId} is null and ${t.externalInvoiceId} is null)`,
    ),
    typeValid: check(
      "maintenance_payments_type_valid",
      sql`${t.type} in ('recurring', 'prepaid', 'initial_cleaning', 'adjustment')`,
    ),
    statusValid: check(
      "maintenance_payments_status_valid",
      sql`${t.status} in ('pending', 'processing', 'paid', 'failed', 'cancelled', 'refunded', 'partially_refunded')`,
    ),
    grossNonNegative: check("maintenance_payments_gross_non_negative", sql`${t.grossAmountCents} >= 0`),
    feeBpsRange: check("maintenance_payments_fee_bps_range", sql`${t.platformFeeBps} between 0 and 10000`),
    feeAmountBounds: check(
      "maintenance_payments_fee_amount_bounds",
      sql`${t.platformFeeAmountCents} between 0 and ${t.grossAmountCents}`,
    ),
    providerFeeNonNegative: check(
      "maintenance_payments_provider_fee_non_negative",
      sql`${t.providerFeeAmountCents} is null or ${t.providerFeeAmountCents} >= 0`,
    ),
    refundBounds: check(
      "maintenance_payments_refund_bounds",
      sql`${t.refundedAmountCents} between 0 and ${t.grossAmountCents}`,
    ),
    currencyIso: check("maintenance_payments_currency_iso", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    // Cible des FK composites de maintenance_refunds.
    tenantKey: uniqueIndex("maintenance_payments_company_subscription_id_key").on(t.companyId, t.subscriptionId, t.id),
  }),
)

/**
 * Remboursements des paiements d'abonnement (jamais la table `refunds` Booking).
 * maintenance_payments.refundedAmountCents est recalculé depuis les lignes succeeded.
 */
export const maintenanceRefunds = pgTable(
  "maintenance_refunds",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    subscriptionId: integer("subscriptionId").notNull(),
    maintenancePaymentId: integer("maintenancePaymentId").notNull(),
    provider: text("provider").notNull().default("stripe"),
    providerAccountId: text("providerAccountId").notNull(),
    externalRefundId: text("externalRefundId").notNull(),
    amountCents: integer("amountCents").notNull(),
    currency: text("currency").notNull().default("EUR"),
    reason: text("reason"),
    // pending | requires_action | succeeded | failed | canceled
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    succeededAt: timestamp("succeededAt"),
    failedAt: timestamp("failedAt"),
    meta: jsonb("meta").notNull().default({}),
  },
  (t) => ({
    paymentFk: foreignKey({
      name: "maintenance_refunds_payment_fk",
      columns: [t.companyId, t.subscriptionId, t.maintenancePaymentId],
      foreignColumns: [maintenancePayments.companyId, maintenancePayments.subscriptionId, maintenancePayments.id],
    }).onDelete("restrict"),
    subscriptionFk: foreignKey({
      name: "maintenance_refunds_subscription_fk",
      columns: [t.companyId, t.subscriptionId],
      foreignColumns: [maintenanceSubscriptions.companyId, maintenanceSubscriptions.id],
    }).onDelete("restrict"),
    uniqExternalRefund: uniqueIndex("maintenance_refunds_external_refund_key").on(t.provider, t.providerAccountId, t.externalRefundId),
    byCompanyPayment: index("maintenance_refunds_company_payment_idx").on(t.companyId, t.maintenancePaymentId),
    amountNonNegative: check("maintenance_refunds_amount_non_negative", sql`${t.amountCents} >= 0`),
    statusValid: check(
      "maintenance_refunds_status_valid",
      sql`${t.status} in ('pending', 'requires_action', 'succeeded', 'failed', 'canceled')`,
    ),
    currencyIso: check("maintenance_refunds_currency_iso", sql`${t.currency} ~ '^[A-Z]{3}$'`),
  }),
)

/** Journal append-only : insertion uniquement, jamais d'UPDATE/DELETE applicatif. */
export const maintenanceAuditLog = pgTable(
  "maintenance_audit_log",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    subscriptionId: integer("subscriptionId"),
    // Liste ouverte (subscription_created, payment_failed, use_reserved, …).
    action: text("action").notNull(),
    // user | customer | system | provider
    actorType: text("actorType").notNull(),
    actorUserId: text("actorUserId"),
    meta: jsonb("meta").notNull().default({}),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    subscriptionFk: foreignKey({
      name: "maintenance_audit_log_subscription_fk",
      columns: [t.companyId, t.subscriptionId],
      foreignColumns: [maintenanceSubscriptions.companyId, maintenanceSubscriptions.id],
    }).onDelete("restrict"),
    byCompanyCreated: index("maintenance_audit_log_company_created_idx").on(t.companyId, t.createdAt),
    byCompanySubscription: index("maintenance_audit_log_company_subscription_idx").on(
      t.companyId,
      t.subscriptionId,
    ),
    actionFormat: check("maintenance_audit_log_action_format", sql`${t.action} ~ '^[a-z][a-z0-9_]{0,63}$'`),
    actorTypeValid: check(
      "maintenance_audit_log_actor_type_valid",
      sql`${t.actorType} in ('user', 'customer', 'system', 'provider')`,
    ),
  }),
)

/** Demande d'abonnement : N'EST PAS un contrat. planSnapshot construit côté serveur. */
export const maintenanceSubscriptionRequests = pgTable(
  "maintenance_subscription_requests",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    planId: integer("planId").notNull(),
    customerId: integer("customerId"),
    customerName: text("customerName").notNull(),
    customerEmail: text("customerEmail").notNull(),
    customerPhone: text("customerPhone"),
    vehicleBrand: text("vehicleBrand").notNull(),
    vehicleModel: text("vehicleModel").notNull(),
    vehiclePlate: text("vehiclePlate"),
    vehicleTypeName: text("vehicleTypeName"),
    message: text("message"),
    // pending | accepted | rejected | expired
    status: text("status").notNull().default("pending"),
    submissionId: text("submissionId").notNull(),
    planSnapshot: jsonb("planSnapshot").notNull(),
    planSnapshotVersion: text("planSnapshotVersion").notNull(),
    // L27 — choix du client pour une formule « au choix » : period | monthly ; NULL sinon.
    paymentScheduleChoice: text("paymentScheduleChoice"),
    convertedSubscriptionId: integer("convertedSubscriptionId"),
    // Note interne : JAMAIS envoyée au client (≠ customerDecisionMessage).
    internalDecisionNote: text("internalDecisionNote"),
    customerDecisionMessage: text("customerDecisionMessage"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    acceptedAt: timestamp("acceptedAt"),
    rejectedAt: timestamp("rejectedAt"),
    expiresAt: timestamp("expiresAt"),
  },
  (t) => ({
    planFk: foreignKey({
      name: "maintenance_subscription_requests_plan_fk",
      columns: [t.companyId, t.planId],
      foreignColumns: [maintenancePlans.companyId, maintenancePlans.id],
    }).onDelete("restrict"),
    subscriptionFk: foreignKey({
      name: "maintenance_subscription_requests_subscription_fk",
      columns: [t.companyId, t.convertedSubscriptionId],
      foreignColumns: [maintenanceSubscriptions.companyId, maintenanceSubscriptions.id],
    }).onDelete("restrict"),
    uniqSubmission: uniqueIndex("maintenance_subscription_requests_submission_key").on(t.companyId, t.submissionId),
    tenantKey: uniqueIndex("maintenance_subscription_requests_company_id_key").on(t.companyId, t.id),
    byCompanyStatus: index("maintenance_subscription_requests_company_status_idx").on(t.companyId, t.status),
    byCompanyCreated: index("maintenance_subscription_requests_company_created_idx").on(t.companyId, t.createdAt),
    byPlan: index("maintenance_subscription_requests_plan_idx").on(t.planId),
    statusValid: check(
      "maintenance_subscription_requests_status_valid",
      sql`${t.status} in ('pending', 'accepted', 'rejected', 'expired')`,
    ),
    scheduleChoiceValid: check(
      "maintenance_subscription_requests_schedule_choice_valid",
      sql`${t.paymentScheduleChoice} is null or ${t.paymentScheduleChoice} in ('period', 'monthly')`,
    ),
  }),
)

/** Demande de fin anticipée : ne mute NI Stripe NI le contrat ; notifie le professionnel. */
export const maintenanceCancellationRequests = pgTable(
  "maintenance_cancellation_requests",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    subscriptionId: integer("subscriptionId").notNull(),
    // pending | approved | rejected | withdrawn
    status: text("status").notNull().default("pending"),
    customerMessage: text("customerMessage"),
    internalDecisionNote: text("internalDecisionNote"),
    customerDecisionMessage: text("customerDecisionMessage"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    decidedAt: timestamp("decidedAt"),
  },
  (t) => ({
    subscriptionFk: foreignKey({
      name: "maintenance_cancellation_requests_subscription_fk",
      columns: [t.companyId, t.subscriptionId],
      foreignColumns: [maintenanceSubscriptions.companyId, maintenanceSubscriptions.id],
    }).onDelete("restrict"),
    tenantKey: uniqueIndex("maintenance_cancellation_requests_company_id_key").on(t.companyId, t.id),
    byCompanyStatus: index("maintenance_cancellation_requests_company_status_idx").on(t.companyId, t.status),
    statusValid: check(
      "maintenance_cancellation_requests_status_valid",
      sql`${t.status} in ('pending', 'approved', 'rejected', 'withdrawn')`,
    ),
  }),
)

/**
 * Outbox emails abonnements. dedupeKey UNIQUE = un email logique envoyé au plus une fois.
 * Aucune adresse stockée : le destinataire est résolu depuis la ressource au moment de l'envoi.
 */
export const maintenanceSubscriptionEmailOutbox = pgTable(
  "maintenance_subscription_email_outbox",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    subscriptionId: integer("subscriptionId"),
    requestId: integer("requestId"),
    cancellationRequestId: integer("cancellationRequestId"),
    type: text("type").notNull(),
    // client | professional
    recipientRole: text("recipientRole").notNull(),
    dedupeKey: text("dedupeKey").notNull(),
    // pending | sending | sent | failed | skipped
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    payload: jsonb("payload").notNull().default({}),
    sendAt: timestamp("sendAt").notNull().defaultNow(),
    claimedAt: timestamp("claimedAt"),
    sentAt: timestamp("sentAt"),
    providerMessageId: text("providerMessageId"),
    lastErrorCode: text("lastErrorCode"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    subscriptionFk: foreignKey({
      name: "maintenance_subscription_email_outbox_subscription_fk",
      columns: [t.companyId, t.subscriptionId],
      foreignColumns: [maintenanceSubscriptions.companyId, maintenanceSubscriptions.id],
    }).onDelete("restrict"),
    requestFk: foreignKey({
      name: "maintenance_subscription_email_outbox_request_fk",
      columns: [t.companyId, t.requestId],
      foreignColumns: [maintenanceSubscriptionRequests.companyId, maintenanceSubscriptionRequests.id],
    }).onDelete("restrict"),
    cancellationFk: foreignKey({
      name: "maintenance_subscription_email_outbox_cancellation_fk",
      columns: [t.companyId, t.cancellationRequestId],
      foreignColumns: [maintenanceCancellationRequests.companyId, maintenanceCancellationRequests.id],
    }).onDelete("restrict"),
    uniqDedupe: uniqueIndex("maintenance_subscription_email_outbox_dedupe_key").on(t.dedupeKey),
    byCompanySubscription: index("maintenance_subscription_email_outbox_company_subscription_idx").on(
      t.companyId,
      t.subscriptionId,
    ),
    statusValid: check(
      "maintenance_subscription_email_outbox_status_valid",
      sql`${t.status} in ('pending', 'sending', 'sent', 'failed', 'skipped')`,
    ),
    roleValid: check(
      "maintenance_subscription_email_outbox_role_valid",
      sql`${t.recipientRole} in ('client', 'professional')`,
    ),
  }),
)

/* -------------------------------------------------------------------------- */
/*  L80 — Synchro agenda téléphone                                            */
/* -------------------------------------------------------------------------- */

/** Réglages de synchro agenda : 1 ligne par société (jeton du flux + adresse de l'agenda externe). */
export const calendarSyncSettings = pgTable(
  "calendar_sync_settings",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    // Jeton long aléatoire (32 octets base64url) du flux DetailFlow → téléphone.
    feedToken: text("feedToken").notNull(),
    // Adresse privée de l'agenda du téléphone (jamais journalisée ni renvoyée en entier).
    externalUrl: text("externalUrl"),
    lastSyncAt: timestamp("lastSyncAt"),
    lastSuccessAt: timestamp("lastSuccessAt"),
    // Code d'erreur court (jamais de contenu distant).
    lastError: text("lastError"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: uniqueIndex("calendar_sync_settings_companyId_idx").on(t.companyId),
    byToken: uniqueIndex("calendar_sync_settings_feedToken_idx").on(t.feedToken),
  }),
)

/** Créneaux « occupé » lus dans l'agenda externe : début/fin seulement (jamais titre/lieu/description). */
export const calendarExternalBlocks = pgTable(
  "calendar_external_blocks",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    startsAt: timestamp("startsAt", { withTimezone: true }).notNull(),
    endsAt: timestamp("endsAt", { withTimezone: true }).notNull(),
    allDay: boolean("allDay").notNull().default(false),
  },
  (t) => ({
    byCompany: index("calendar_external_blocks_companyId_idx").on(t.companyId),
  }),
)

/* ------------------------------------------------------------------ */
/*  L123 — notifications sur le téléphone (Web Push)                  */
/* ------------------------------------------------------------------ */

/**
 * Appareil abonné aux notifications : lié à l'utilisateur ET à l'entreprise.
 * `disabledTypes` : types refusés sur cet appareil (vide = tous activés).
 * Migration : scripts/l123-notifications-migration.sql.
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    disabledTypes: jsonb("disabledTypes").$type<string[]>().notNull().default([]),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyEndpoint: uniqueIndex("push_subscriptions_companyId_endpoint_idx").on(t.companyId, t.endpoint),
    byUser: index("push_subscriptions_userId_idx").on(t.userId),
  }),
)

/** Événement déjà notifié (envoi au plus une fois par entreprise et par événement). */
export const pushDeliveries = pgTable(
  "push_deliveries",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    eventKey: text("eventKey").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyEvent: uniqueIndex("push_deliveries_companyId_eventKey_idx").on(t.companyId, t.eventKey),
  }),
)

/* ------------------------------------------------------------------ */
/*  L127 — Flow : publication des avant/après sur un réseau social     */
/* ------------------------------------------------------------------ */

/**
 * Compte social connecté : 1 par entreprise et par réseau. Le jeton d'accès est
 * CHIFFRÉ (AES-256-GCM, lib/flow/social/crypto.ts) ; jamais envoyé au navigateur.
 * Migration : scripts/flow-social-migration.sql.
 */
export const socialAccounts = pgTable(
  "social_accounts",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerUserId: text("providerUserId").notNull(),
    username: text("username").notNull(),
    tokenCiphertext: text("tokenCiphertext").notNull(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }),
    lastRefreshAt: timestamp("lastRefreshAt", { withTimezone: true }),
    // « Publier sans me demander » (désactivé par défaut : le pro valide).
    autoPublish: boolean("autoPublish").notNull().default(false),
    connectedByUserId: text("connectedByUserId"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyProvider: uniqueIndex("social_accounts_companyId_provider_idx").on(t.companyId, t.provider),
  }),
)

/**
 * File de publication. Statuts : scheduled · publishing · published · failed · cancelled.
 * `mediaPaths` : chemins Blob privés `flow-social/company-<id>-…` (1 ou 2 photos).
 */
export const flowSocialPosts = pgTable(
  "flow_social_posts",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    bookingId: integer("bookingId").references(() => bookings.id, { onDelete: "set null" }),
    status: text("status").notNull().default("scheduled"),
    caption: text("caption").notNull(),
    format: text("format").notNull().default("portrait"),
    mediaPaths: jsonb("mediaPaths").$type<string[]>().notNull().default([]),
    scheduledAt: timestamp("scheduledAt", { withTimezone: true }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("nextAttemptAt", { withTimezone: true }),
    lockedAt: timestamp("lockedAt", { withTimezone: true }),
    publishedAt: timestamp("publishedAt", { withTimezone: true }),
    providerMediaId: text("providerMediaId"),
    lastErrorCode: text("lastErrorCode"),
    createdByUserId: text("createdByUserId"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("flow_social_posts_companyId_idx").on(t.companyId, t.createdAt),
    byDue: index("flow_social_posts_status_scheduledAt_idx").on(t.status, t.scheduledAt),
  }),
)

/** L182 — comptes Instagram de la PLATEFORME (aucun tenant : super-admin seulement), un par emplacement. */
export const platformSocialAccounts = pgTable(
  "platform_social_accounts",
  {
    id: serial("id").primaryKey(),
    slot: text("slot").notNull(),
    providerUserId: text("providerUserId").notNull(),
    username: text("username").notNull(),
    tokenCiphertext: text("tokenCiphertext").notNull(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }),
    lastRefreshAt: timestamp("lastRefreshAt", { withTimezone: true }),
    connectedByUserId: text("connectedByUserId"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    bySlot: uniqueIndex("platform_social_accounts_slot_idx").on(t.slot),
  }),
)

/** L182 — file de publication de la plateforme. Mêmes statuts que `flow_social_posts`. */
export const platformSocialPosts = pgTable(
  "platform_social_posts",
  {
    id: serial("id").primaryKey(),
    slot: text("slot").notNull(),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("scheduled"),
    caption: text("caption").notNull().default(""),
    mediaPaths: jsonb("mediaPaths").$type<string[]>().notNull().default([]),
    taggedUsername: text("taggedUsername"),
    idempotencyKey: text("idempotencyKey").notNull(),
    scheduledAt: timestamp("scheduledAt", { withTimezone: true }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("nextAttemptAt", { withTimezone: true }),
    lockedAt: timestamp("lockedAt", { withTimezone: true }),
    containerId: text("containerId"),
    publishedAt: timestamp("publishedAt", { withTimezone: true }),
    providerMediaId: text("providerMediaId"),
    permalink: text("permalink"),
    lastErrorCode: text("lastErrorCode"),
    createdByUserId: text("createdByUserId"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byKey: uniqueIndex("platform_social_posts_idempotencyKey_idx").on(t.idempotencyKey),
    byDue: index("platform_social_posts_status_scheduledAt_idx").on(t.status, t.scheduledAt),
  }),
)

/* -------------------------------------------------------------------------- */
/*  L128 — Flow fait le point (scripts/flow-appels-migration.sql)             */
/* -------------------------------------------------------------------------- */

export const flowCallSettings = pgTable(
  "flow_call_settings",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    mode: text("mode").notNull().default("daily"),
    callTime: text("call_time").notNull().default("18:30"),
    inviteAnswered: boolean("invite_answered").notNull().default(false),
    retiredQuestions: jsonb("retired_questions").$type<string[]>().notNull().default([]),
    autoAnswers: jsonb("auto_answers").$type<Record<string, string>>().notNull().default({}),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: uniqueIndex("flow_call_settings_companyId_idx").on(t.companyId),
  }),
)

export const flowCallRuns = pgTable(
  "flow_call_runs",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    runKey: text("run_key").notNull(),
    bookingIds: jsonb("booking_ids").$type<number[]>().notNull().default([]),
    status: text("status").notNull().default("calling"),
    attempts: integer("attempts").notNull().default(1),
    retryAt: timestamp("retry_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyKey: uniqueIndex("flow_call_runs_companyId_run_key_idx").on(t.companyId, t.runKey),
  }),
)

export const flowJournal = pgTable(
  "flow_journal",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    bookingId: integer("bookingId")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    note: text("note"),
    auto: boolean("auto").notNull().default(false),
    outcome: text("outcome"),
    followUpAt: timestamp("follow_up_at"),
    followUpSentAt: timestamp("follow_up_sent_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyBookingQuestion: uniqueIndex("flow_journal_companyId_bookingId_question_idx").on(t.companyId, t.bookingId, t.question),
    byCompanyQuestion: index("flow_journal_companyId_question_idx").on(t.companyId, t.question, t.createdAt),
  }),
)

/* ---------------------------------------------------------------------------
 * L130 — Flow : météo et relances (scripts/flow-automatisations-migration.sql).
 * Lues et écrites par lib/flow/automation/store.ts (SQL paramétré, tolérant à
 * l'absence de la migration). Décrites ici pour la documentation du schéma.
 * ------------------------------------------------------------------------- */

/** Réglages Flow par entreprise (absence de ligne = valeurs par défaut). */
export const flowAutomationSettings = pgTable("flow_automation_settings", {
  companyId: integer("companyId")
    .primaryKey()
    .references(() => companies.id, { onDelete: "cascade" }),
  weatherEnabled: boolean("weather_enabled").notNull().default(true),
  followupsEnabled: boolean("followups_enabled").notNull().default(true),
  followupsAutoSend: boolean("followups_auto_send").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
})

/** Délai de relance choisi par prestation (delayMonths null = jamais). */
export const flowServiceFollowups = pgTable(
  "flow_service_followups",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    serviceId: integer("serviceId")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    delayMonths: integer("delay_months"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyService: uniqueIndex("flow_service_followups_company_service_idx").on(t.companyId, t.serviceId),
  }),
)

/** Propositions et messages Flow aux clients : une ligne par entreprise et par événement. */
export const flowMessages = pgTable(
  "flow_messages",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    eventKey: text("event_key").notNull(),
    // weather | followup | season_offer | season
    kind: text("kind").notNull(),
    // proposed | queued | sending | sent | failed | dismissed
    status: text("status").notNull().default("proposed"),
    bookingId: integer("bookingId"),
    serviceId: integer("serviceId"),
    contact: text("contact"),
    recipientName: text("recipient_name"),
    recipientEmail: text("recipient_email"),
    recipientPhone: text("recipient_phone"),
    channel: text("channel"),
    payload: jsonb("payload").notNull().default({}),
    reason: text("reason"),
    providerMessageId: text("provider_message_id"),
    sentAt: timestamp("sent_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyEvent: uniqueIndex("flow_messages_company_event_idx").on(t.companyId, t.eventKey),
    byCompanyStatus: index("flow_messages_company_status_idx").on(t.companyId, t.status),
    byCompanyContact: index("flow_messages_company_contact_idx").on(t.companyId, t.contact),
  }),
)

/** Clients désinscrits des relances et offres Flow (clé : e-mail ou « tel:<mobile> »). */
export const flowOptOuts = pgTable(
  "flow_opt_outs",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    contact: text("contact").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyContact: uniqueIndex("flow_opt_outs_company_contact_idx").on(t.companyId, t.contact),
  }),
)

/* ---------------------------------------------------------------------------
 * L129 — Flow propose chaque jour et apprend (scripts/flow-memoire-migration.sql).
 * Lues et écrites UNIQUEMENT via lib/flow/memory, lib/flow/daily, lib/flow/debrief
 * (companyId résolu côté serveur, lectures tolérantes à l'absence des tables).
 * ------------------------------------------------------------------------- */

/** Mémoire de Flow : réglages du point du jour, consignes, réponses, cerveau Markdown. */
export const flowMemory = pgTable(
  "flow_memory",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    activatedAt: timestamp("activated_at"),
    briefTime: text("brief_time").notNull().default("08:00"),
    smsEnabled: boolean("sms_enabled").notNull().default(true),
    rules: jsonb("rules").notNull().default([]),
    topics: jsonb("topics").notNull().default({}),
    asked: jsonb("asked").notNull().default([]),
    outcomes: jsonb("outcomes").notNull().default([]),
    notes: text("notes").notNull().default(""),
    brain: text("brain").notNull().default(""),
    summarizedAt: timestamp("summarized_at"),
    turnsDay: text("turns_day"),
    turnsCount: integer("turns_count").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: uniqueIndex("flow_memory_companyId_idx").on(t.companyId),
  }),
)

/** Point du jour : une ligne par entreprise et par jour local (garantit 1 rédaction par jour). */
export const flowProposals = pgTable(
  "flow_proposals",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    point: jsonb("point").notNull().default({}),
    // rules | ai
    source: text("source").notNull().default("rules"),
    // null | sent | skipped | failed
    smsStatus: text("sms_status"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyDay: uniqueIndex("flow_proposals_companyId_day_idx").on(t.companyId, t.day),
  }),
)

/** Débrief de fin de visite (durée, soucis, note) : un par réservation. */
export const flowDebriefs = pgTable(
  "flow_debriefs",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    bookingId: integer("bookingId")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    // as_planned | longer | shorter
    duration: text("duration").notNull(),
    issues: jsonb("issues").$type<string[]>().notNull().default([]),
    note: text("note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyBooking: uniqueIndex("flow_debriefs_companyId_bookingId_idx").on(t.companyId, t.bookingId),
  }),
)

/* ----------------------------------------------------------------------------
 * L141 — bilans de Flow (scripts/flow-bilans-migration.sql).
 * Lues et écrites UNIQUEMENT via lib/flow/bilans et lib/flow/debrief
 * (companyId résolu côté serveur, lectures tolérantes à l'absence des tables).
 * ------------------------------------------------------------------------- */

/** Historique des prix et durées appliqués depuis un bilan (annulation). */
export const flowPriceChanges = pgTable(
  "flow_price_changes",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    serviceId: integer("serviceId").notNull(),
    serviceName: text("service_name").notNull(),
    findingKey: text("finding_key").notNull(),
    // price (centimes) | duration (minutes)
    field: text("field").notNull(),
    before: jsonb("before_values").$type<{ base: number | null; tariffs: Array<{ vehicleTypeId: number; value: number }> }>().notNull(),
    after: jsonb("after_values").$type<{ base: number | null; tariffs: Array<{ vehicleTypeId: number; value: number }> }>().notNull(),
    appliedAt: timestamp("applied_at").notNull().defaultNow(),
    undoneAt: timestamp("undone_at"),
  },
  (t) => ({
    byCompany: index("flow_price_changes_companyId_idx").on(t.companyId),
  }),
)

/** Bilans coupés, réponses aux constats et dates de passage : une ligne par entreprise. */
export const flowBilanState = pgTable(
  "flow_bilan_state",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    muted: jsonb("muted").notNull().default([]),
    answers: jsonb("answers").notNull().default({}),
    seen: jsonb("seen").notNull().default({}),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: uniqueIndex("flow_bilan_state_companyId_idx").on(t.companyId),
  }),
)

/** Minutes réellement passées, une ligne par réservation. */
export const flowVisitDurations = pgTable(
  "flow_visit_durations",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    bookingId: integer("bookingId")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    minutes: integer("minutes").notNull(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyBooking: uniqueIndex("flow_visit_durations_companyId_bookingId_idx").on(t.companyId, t.bookingId),
  }),
)

/**
 * L121 — prospects pros suivis par une entreprise (étapes, relance unique après devis).
 * Migration : scripts/l121-prospection-migration.sql. Accès en SQL paramétré
 * (lib/prospection/store.ts), toujours filtré par companyId.
 */
export const prospects = pgTable(
  "prospects",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    target: text("target"),
    siret: text("siret"),
    address: text("address"),
    contactName: text("contact_name"),
    phone: text("phone"),
    email: text("email"),
    // to_contact | contacted | interested | quote_sent | client
    stage: text("stage").notNull().default("to_contact"),
    note: text("note"),
    nextAction: text("next_action"),
    nextActionDate: date("next_action_date"),
    followupEnabled: boolean("followup_enabled").notNull().default(false),
    followupDelayDays: integer("followup_delay_days").notNull().default(7),
    followupMessage: text("followup_message"),
    quoteSentAt: timestamp("quote_sent_at"),
    followupDueAt: timestamp("followup_due_at"),
    // null | pending | sending | sent | failed | cancelled
    followupStatus: text("followup_status"),
    followupReason: text("followup_reason"),
    followupSentAt: timestamp("followup_sent_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyStage: index("prospects_company_stage_idx").on(t.companyId, t.stage),
    byFollowupDue: index("prospects_followup_due_idx").on(t.followupStatus, t.followupDueAt),
  }),
)

/** L121 — adresses qui ne veulent plus de relance (gardées même si la fiche est supprimée). */
export const prospectOptOuts = pgTable(
  "prospect_opt_outs",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyEmail: uniqueIndex("prospect_opt_outs_company_email_idx").on(t.companyId, t.email),
  }),
)

/** L121 — recherches de pros : compteur (limite par heure) et résultats gardés 24 h. */
export const prospectSearches = pgTable(
  "prospect_searches",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    queryKey: text("query_key").notNull(),
    results: jsonb("results"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyCreated: index("prospect_searches_company_created_idx").on(t.companyId, t.createdAt),
  }),
)

/**
 * L105 — compte rendu de fin de visite (interne, jamais envoyé au client ni publié).
 * Un par réservation ; `photos` = chemins Blob PRIVÉS `visit-photos/company-<id>/booking-<id>/…`.
 * Migration : scripts/l105-visit-reports-migration.sql.
 */
export const visitReports = pgTable(
  "visit_reports",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    bookingId: integer("bookingId").notNull(),
    note: text("note").notNull().default(""),
    photos: jsonb("photos").$type<{ kind: "before" | "after"; pathname: string }[]>().notNull().default([]),
    /** Encaissement en cours (verrou court) : un seul encaissement à la fois par visite. */
    payingAt: timestamp("paying_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyBooking: uniqueIndex("visit_reports_company_booking_idx").on(t.companyId, t.bookingId),
  }),
)

/**
 * L92 — domaine personnalisé de la page professionnelle (un par entreprise).
 * Seul l'état ACTIVE fait afficher une entreprise sur ce domaine (lib/custom-domains).
 * Migration : scripts/l92-domaines-migration.sql.
 */
export const companyDomains = pgTable(
  "company_domains",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    // PENDING | ACTIVE | DETACHED
    status: text("status").notNull().default("PENDING"),
    verificationToken: text("verification_token").notNull(),
    vercelAddedAt: timestamp("vercel_added_at"),
    verifiedAt: timestamp("verified_at"),
    lastCheckedAt: timestamp("last_checked_at"),
    lastCheckError: text("last_check_error"),
    entitlementLostAt: timestamp("entitlement_lost_at"),
    detachedAt: timestamp("detached_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: uniqueIndex("company_domains_company_idx").on(t.companyId),
    activeDomain: uniqueIndex("company_domains_active_domain_idx")
      .on(t.domain)
      .where(sql`${t.status} = 'ACTIVE'`),
    byStatus: index("company_domains_status_idx").on(t.status),
    statusCheck: check("company_domains_status_check", sql`${t.status} IN ('PENDING', 'ACTIVE', 'DETACHED')`),
  }),
)

/* -------------------------------------------------------------------------- */
/*  L111 — Boutique : offres de fournisseurs partenaires (catalogue plateforme */
/*  géré en super-admin ; DetailFlow ne vend rien). Migration :               */
/*  scripts/boutique-partenaires-migration.sql                                 */
/* -------------------------------------------------------------------------- */

export const shopPartners = pgTable("shop_partners", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
})

export const shopProducts = pgTable(
  "shop_products",
  {
    id: serial("id").primaryKey(),
    partnerId: integer("partner_id")
      .notNull()
      .references(() => shopPartners.id),
    category: text("category").notNull(),
    name: text("name").notNull(),
    imagePathname: text("image_pathname"),
    /** Centimes entiers. */
    publicPriceCents: integer("public_price_cents"),
    /** Centimes entiers ; exclusif avec `discountBps`. */
    memberPriceCents: integer("member_price_cents"),
    /** Points de base (1500 = 15 %) ; aucun prix n'en est calculé. */
    discountBps: integer("discount_bps"),
    promoCode: text("promo_code"),
    url: text("url").notNull(),
    /** Dernier jour de l'offre (inclus, heure de Paris). */
    endsOn: date("ends_on"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byPartner: index("shop_products_partner_idx").on(t.partnerId),
  }),
)

export const shopClicks = pgTable(
  "shop_clicks",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => shopProducts.id),
    partnerId: integer("partner_id")
      .notNull()
      .references(() => shopPartners.id),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    byProduct: index("shop_clicks_product_idx").on(t.productId, t.createdAt),
    byPartnerDate: index("shop_clicks_partner_idx").on(t.partnerId, t.createdAt),
    byCompany: index("shop_clicks_company_idx").on(t.companyId),
  }),
)

/** L91 — réglages des automatisations avancées : une ligne par entreprise et par type. */
export const automationRules = pgTable(
  "automation_rules",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    // maintenance | quote | inactive | thanks
    type: text("type").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    delay: integer("delay"),
    body: text("body"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyType: uniqueIndex("automation_rules_company_type_idx").on(t.companyId, t.type),
  }),
)

/** L91 — journal des messages automatiques : une ligne par entreprise et par événement. */
export const automationSends = pgTable(
  "automation_sends",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    eventKey: text("event_key").notNull(),
    type: text("type").notNull(),
    // queued | sending | sent | failed | dismissed
    status: text("status").notNull().default("queued"),
    contact: text("contact"),
    recipientName: text("recipient_name"),
    recipientEmail: text("recipient_email"),
    recipientPhone: text("recipient_phone"),
    bookingId: integer("bookingId"),
    serviceId: integer("serviceId"),
    requestId: integer("requestId"),
    channel: text("channel"),
    payload: jsonb("payload").notNull().default({}),
    reason: text("reason"),
    providerMessageId: text("provider_message_id"),
    sentAt: timestamp("sent_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyEvent: uniqueIndex("automation_sends_company_event_idx").on(t.companyId, t.eventKey),
    byCompanyContact: index("automation_sends_company_contact_idx").on(t.companyId, t.contact),
    byCompanyStatus: index("automation_sends_company_status_idx").on(t.companyId, t.status),
  }),
)

/* -------------------------------------------------------------------------- */
/*  L90 — Campagnes et relances clients (scripts/l90-campagnes-migration.sql)  */
/*  Toutes les lignes portent companyId ; toute requête filtre par companyId. */
/* -------------------------------------------------------------------------- */

/** Une campagne e-mail ou SMS envoyée par une entreprise à ses clients. */
export const clientCampaigns = pgTable(
  "client_campaigns",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    // "inactive_3m" | "inactive_6m" | "inactive_12m" | "service" | "all"
    segment: text("segment").notNull(),
    serviceId: integer("serviceId"),
    serviceName: text("serviceName"),
    // "email" | "sms"
    channel: text("channel").notNull(),
    subject: text("subject"),
    body: text("body").notNull(),
    // "scheduled" | "sending" | "done" | "cancelled"
    status: text("status").notNull().default("scheduled"),
    scheduledAt: timestamp("scheduledAt").notNull(),
    recipientsCount: integer("recipientsCount").notNull().default(0),
    creditsReserved: integer("creditsReserved").notNull().default(0),
    createdByUserId: text("createdByUserId"),
    finishedAt: timestamp("finishedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: index("client_campaigns_company_idx").on(t.companyId),
    byDue: index("client_campaigns_due_idx").on(t.status, t.scheduledAt),
  }),
)

/** Destinataire figé à la validation (crédits SMS réservés, statut, clic). */
export const clientCampaignRecipients = pgTable(
  "client_campaign_recipients",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    campaignId: integer("campaignId")
      .notNull()
      .references(() => clientCampaigns.id, { onDelete: "cascade" }),
    // Référence aléatoire portée par les liens signés (aucune donnée personnelle).
    ref: text("ref").notNull(),
    contactKey: text("contactKey").notNull(),
    email: text("email"),
    phone: text("phone"),
    name: text("name").notNull().default(""),
    smsText: text("smsText"),
    creditsHeld: integer("creditsHeld").notNull().default(0),
    // "pending" | "sending" | "sent" | "failed" | "uncertain" | "unsubscribed" | "cancelled"
    status: text("status").notNull().default("pending"),
    attemptAt: timestamp("attemptAt"),
    sentAt: timestamp("sentAt"),
    clickedAt: timestamp("clickedAt"),
    errorCode: text("errorCode"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    byRef: uniqueIndex("client_campaign_recipients_ref_key").on(t.ref),
    byContact: uniqueIndex("client_campaign_recipients_contact_key").on(t.campaignId, t.contactKey),
    byCompany: index("client_campaign_recipients_company_idx").on(t.companyId),
    byPending: index("client_campaign_recipients_pending_idx").on(t.campaignId, t.status),
    byAttempt: index("client_campaign_recipients_attempt_idx").on(t.companyId, t.attemptAt),
  }),
)

/** Désinscription d'un contact (e-mail ou téléphone) pour toutes les campagnes d'une entreprise. */
export const clientCampaignUnsubscribes = pgTable(
  "client_campaign_unsubscribes",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    // "email" | "sms"
    channel: text("channel").notNull(),
    contact: text("contact").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    uniq: uniqueIndex("client_campaign_unsubscribes_key").on(t.companyId, t.channel, t.contact),
  }),
)

/** L155 — état des astuces du terrain de Flow : une ligne par entreprise (scripts/flow-astuces-migration.sql). */
export const flowTipsState = pgTable(
  "flow_tips_state",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(true),
    seen: jsonb("seen").$type<string[]>().notNull().default([]),
    kept: jsonb("kept").$type<string[]>().notNull().default([]),
    dismissedThemes: jsonb("dismissed_themes").$type<string[]>().notNull().default([]),
    weekKey: text("week_key"),
    weekTipId: text("week_tip_id"),
    weekClosed: boolean("week_closed").notNull().default(false),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompany: uniqueIndex("flow_tips_state_companyId_idx").on(t.companyId),
  }),
)

/* ------------------------------------------------------------------ */
/*  L110 — Le coach du detailer : le conseil du jour                  */
/* ------------------------------------------------------------------ */

/**
 * Réglages du conseil du jour, par personne ET par entreprise. Aucune ligne =
 * valeurs par défaut (carte affichée, aucun envoi). `channel` null = jamais
 * répondu. Migration : scripts/l110-coach-migration.sql.
 */
export const coachPreferences = pgTable(
  "coach_preferences",
  {
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(true),
    level: text("level"),
    channel: text("channel"),
    sendHour: integer("send_hour").notNull().default(8),
    disabledThemes: jsonb("disabled_themes").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ name: "coach_preferences_pkey", columns: [t.companyId, t.userId] }),
  }),
)

/** Un conseil par personne, par entreprise et par jour ; réponse et envoi (au plus une fois). */
export const coachHistory = pgTable(
  "coach_history",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    tipId: text("tip_id").notNull(),
    theme: text("theme").notNull(),
    reason: text("reason").notNull(),
    feedback: text("feedback"),
    feedbackAt: timestamp("feedback_at"),
    sentAt: timestamp("sent_at"),
    sentChannel: text("sent_channel"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    byCompanyUserDay: uniqueIndex("coach_history_company_user_day_idx").on(t.companyId, t.userId, t.day),
    byCompanyUser: index("coach_history_company_user_idx").on(t.companyId, t.userId),
  }),
)

/** L158 — fermeture de la fenêtre « offre de lancement » : une ligne par (entreprise, utilisateur). */
export const launchOfferDismissals = pgTable(
  "launch_offer_dismissals",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    dismissedAt: timestamp("dismissedAt").notNull().defaultNow(),
  },
  (t) => ({
    uniq: uniqueIndex("launch_offer_dismissals_company_user_idx").on(t.companyId, t.userId),
  }),
)

/* -------------------------------------------------------------------------- */
/*  L100 — Campagnes pub (phase 1, sans connexion à Meta)                      */
/*  Migration : scripts/l100-campagnes-pub-migration.sql (additive).           */
/* -------------------------------------------------------------------------- */

/**
 * Campagne préparée par le pro. Le prix « dès », le nom de la prestation et les
 * photos sont FIGÉS à la création. `code` = valeur `utm_campaign` du lien suivi.
 * Zone : `zoneMode` "radius" (radiusKm + zoneCenter) ou "communes" (communes).
 */
export const adCampaigns = pgTable(
  "ad_campaigns",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    serviceId: integer("serviceId"),
    serviceName: text("serviceName").notNull(),
    fromPriceCents: integer("fromPriceCents").notNull(),
    zoneMode: text("zoneMode").notNull(),
    radiusKm: integer("radiusKm"),
    zoneCenter: text("zoneCenter"),
    communes: text("communes"),
    photoUrls: jsonb("photoUrls").$type<string[]>().notNull(),
    adText: text("adText").notNull(),
    marginCents: integer("marginCents").notNull(),
    launchedAt: timestamp("launchedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqCode: uniqueIndex("ad_campaigns_code_idx").on(t.code),
    byCompany: index("ad_campaigns_companyId_idx").on(t.companyId),
  }),
)

/**
 * Mesures d'une campagne, une ligne par jour local (`day` = YYYY-MM-DD) :
 * `clicks` = ouvertures du lien ce jour-là ; `weekSpendCents` = budget de la
 * semaine saisi par le pro, porté par la ligne du PREMIER jour de la semaine.
 */
export const adCampaignStats = pgTable(
  "ad_campaign_stats",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    campaignId: integer("campaignId")
      .notNull()
      .references(() => adCampaigns.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    clicks: integer("clicks").notNull().default(0),
    weekSpendCents: integer("weekSpendCents"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqDay: uniqueIndex("ad_campaign_stats_campaign_day_idx").on(t.campaignId, t.day),
    byCompany: index("ad_campaign_stats_companyId_idx").on(t.companyId),
  }),
)

/** Réservation arrivée par le lien suivi d'une campagne (une seule par réservation). */
export const adCampaignBookings = pgTable(
  "ad_campaign_bookings",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    campaignId: integer("campaignId")
      .notNull()
      .references(() => adCampaigns.id, { onDelete: "cascade" }),
    bookingId: integer("bookingId")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    uniqBooking: uniqueIndex("ad_campaign_bookings_bookingId_idx").on(t.bookingId),
    byCampaign: index("ad_campaign_bookings_campaignId_idx").on(t.campaignId),
  }),
)


/* -------------------------------------------------------------------------- */
/*  L74 — Cartes cadeaux (aligné sur scripts/gift-cards-migration.sql)        */
/*  Accès via lib/gift-cards/queries.ts (SQL paramétré, toujours borné au     */
/*  tenant). Migration additive, appliquée à la main par le développeur.      */
/* -------------------------------------------------------------------------- */

export const giftCardSettings = pgTable("gift_card_settings", {
  companyId: integer("companyId")
    .primaryKey()
    .references(() => companies.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(false),
  fixedAmountsCents: integer("fixedAmountsCents").array().notNull().default(sql`ARRAY[5000, 10000, 15000]`),
  allowCustom: boolean("allowCustom").notNull().default(true),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

export const giftCardPurchases = pgTable(
  "gift_card_purchases",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    provider: text("provider").notNull().default("stripe"),
    externalPaymentId: text("externalPaymentId"),
    paymentIntentId: text("paymentIntentId"),
    amountCents: integer("amountCents").notNull(),
    currency: text("currency").notNull().default("EUR"),
    buyerName: text("buyerName").notNull(),
    buyerEmail: text("buyerEmail").notNull(),
    recipientName: text("recipientName").notNull(),
    recipientEmail: text("recipientEmail"),
    message: text("message"),
    // pending | paid | cancelled | refunded
    status: text("status").notNull().default("pending"),
    cardId: integer("cardId"),
    emails: jsonb("emails"),
    // Remboursements Stripe comptés : { "re_…": centimes }.
    refunds: jsonb("refunds"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    paidAt: timestamp("paidAt"),
  },
  (t) => ({
    byCompany: index("gift_card_purchases_company_idx").on(t.companyId),
    amountPositive: check("gift_card_purchases_amount_positive", sql`${t.amountCents} > 0`),
    statusValid: check(
      "gift_card_purchases_status_valid",
      sql`${t.status} in ('pending', 'paid', 'cancelled', 'refunded')`,
    ),
  }),
)

export const giftCards = pgTable(
  "gift_cards",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    initialCents: integer("initialCents").notNull(),
    // Solde DISPONIBLE (les montants réservés par un paiement en cours sont déduits).
    balanceCents: integer("balanceCents").notNull(),
    currency: text("currency").notNull().default("EUR"),
    // active | disabled
    status: text("status").notNull().default("active"),
    // online | manual
    source: text("source").notNull().default("online"),
    purchaseId: integer("purchaseId").references(() => giftCardPurchases.id, { onDelete: "set null" }),
    buyerName: text("buyerName"),
    buyerEmail: text("buyerEmail"),
    recipientName: text("recipientName"),
    recipientEmail: text("recipientEmail"),
    message: text("message"),
    disabledReason: text("disabledReason"),
    // Remboursé au-delà du solde disponible : retenu sur tout montant rendu à la carte.
    refundDueCents: integer("refundDueCents").notNull().default(0),
    resendCount: integer("resendCount").notNull().default(0),
    lastResendAt: timestamp("lastResendAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    expiresAt: timestamp("expiresAt").notNull(),
    disabledAt: timestamp("disabledAt"),
  },
  (t) => ({
    companyCode: uniqueIndex("gift_cards_company_code_key").on(t.companyId, t.code),
    byCompany: index("gift_cards_company_idx").on(t.companyId, t.createdAt),
    balanceBounds: check(
      "gift_cards_balance_bounds",
      sql`${t.balanceCents} >= 0 and ${t.balanceCents} <= ${t.initialCents}`,
    ),
  }),
)

export const giftCardRedemptions = pgTable(
  "gift_card_redemptions",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    cardId: integer("cardId")
      .notNull()
      .references(() => giftCards.id, { onDelete: "cascade" }),
    bookingId: integer("bookingId")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    amountCents: integer("amountCents").notNull(),
    // held | consumed | released
    status: text("status").notNull().default("held"),
    externalPaymentId: text("externalPaymentId"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    // Recrédit après annulation / remboursement total (une seule fois).
    recreditedAt: timestamp("recreditedAt"),
  },
  (t) => ({
    activeKey: uniqueIndex("gift_card_redemptions_active_key")
      .on(t.cardId, t.bookingId)
      .where(sql`${t.status} in ('held', 'consumed')`),
    byCompany: index("gift_card_redemptions_company_idx").on(t.companyId, t.bookingId),
  }),
)

export const giftCardIncidents = pgTable(
  "gift_card_incidents",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    bookingId: integer("bookingId").references(() => bookings.id, { onDelete: "set null" }),
    cardId: integer("cardId").references(() => giftCards.id, { onDelete: "set null" }),
    externalPaymentId: text("externalPaymentId").notNull(),
    // not_debited | double_payment
    kind: text("kind").notNull(),
    amountCents: integer("amountCents"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    resolvedAt: timestamp("resolvedAt"),
  },
  (t) => ({
    sessionKey: uniqueIndex("gift_card_incidents_session_key").on(t.companyId, t.externalPaymentId),
  }),
)

/* -------------------------------------------------------------------------- */
/*  L175 — Centre de formation : données PAR UTILISATEUR (jamais par entreprise) */
/*  Migration : scripts/l175-formation-migration.sql. Toute requête filtre     */
/*  `userId` pris de la session serveur, jamais du navigateur.                  */
/* -------------------------------------------------------------------------- */

export const formationProgress = pgTable(
  "formation_progress",
  {
    id: serial("id").primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    stepKey: text("stepKey").notNull(),
    doneAt: timestamp("doneAt").notNull().defaultNow(),
  },
  (t) => ({ userStep: uniqueIndex("formation_progress_user_step_key").on(t.userId, t.stepKey) }),
)

export const formationChecks = pgTable(
  "formation_checks",
  {
    id: serial("id").primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    stepKey: text("stepKey").notNull(),
    itemKey: text("itemKey").notNull(),
    checkedAt: timestamp("checkedAt").notNull().defaultNow(),
  },
  (t) => ({ userItem: uniqueIndex("formation_checks_user_step_item_key").on(t.userId, t.stepKey, t.itemKey) }),
)

export const formationAnswers = pgTable(
  "formation_answers",
  {
    id: serial("id").primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({ userKey: uniqueIndex("formation_answers_user_key_key").on(t.userId, t.key) }),
)

export const formationImports = pgTable(
  "formation_imports",
  {
    id: serial("id").primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    importedAt: timestamp("importedAt").notNull().defaultNow(),
  },
  (t) => ({ userCompany: uniqueIndex("formation_imports_user_company_key").on(t.userId, t.companyId) }),
)

/** L175 — anti-abus des liens de connexion : empreintes seulement, purgées après un jour. */
export const formationLinkRequests = pgTable(
  "formation_link_requests",
  {
    id: serial("id").primaryKey(),
    keyHash: text("keyHash").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({ keyIdx: index("formation_link_requests_key_idx").on(t.keyHash, t.createdAt) }),
)

// L184 — prix modifiés par le detailer d'un site sur mesure (sans ligne : valeur du code).
export const customSitePrices = pgTable(
  "custom_site_prices",
  {
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    cle: text("cle").notNull(),
    priceCents: integer("priceCents"),
    // exact | a_partir_de | sur_devis
    priceKind: text("priceKind").notNull().default("exact"),
    note: text("note").notNull().default(""),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ name: "custom_site_prices_pkey", columns: [t.companyId, t.cle] }),
  }),
)

/** L172 — accès à l'espace partenaire (scripts/l172-acces-partenaires-migration.sql). Un compte = une marque. */
export const shopPartnerAccess = pgTable(
  "shop_partner_access",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    partnerId: integer("partner_id")
      .notNull()
      .references(() => shopPartners.id),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    byPartner: index("shop_partner_access_partner_idx").on(t.partnerId),
  }),
)

// L168 — relances automatiques : un envoi par entreprise, blocage et numéro de rappel (idempotence).
export const relanceSends = pgTable(
  "relance_sends",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    blocker: text("blocker").notNull(),
    rank: integer("rank").notNull(),
    email: text("email").notNull(),
    subject: text("subject").notNull(),
    dayKey: date("dayKey", { mode: "string" }).notNull(),
    // sending | sent | failed | complained
    status: text("status").notNull().default("sending"),
    messageId: text("messageId"),
    openedAt: timestamp("openedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (t) => ({
    uniq: unique("relance_sends_company_blocker_rank_unique").on(t.companyId, t.blocker, t.rank),
    byDay: index("relance_sends_dayKey_idx").on(t.dayKey),
    byMessage: index("relance_sends_messageId_idx").on(t.messageId),
  }),
)

// L168 — par entreprise : pause, demande « remplir pour moi », dernière visite, horaires enregistrés.
export const relanceAccounts = pgTable("relance_accounts", {
  companyId: integer("companyId")
    .primaryKey()
    .references(() => companies.id, { onDelete: "cascade" }),
  paused: boolean("paused").notNull().default(false),
  fillRequestedAt: timestamp("fillRequestedAt"),
  lastVisitAt: timestamp("lastVisitAt"),
  hoursSavedAt: timestamp("hoursSavedAt"),
})
