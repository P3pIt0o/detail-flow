import "server-only"
import { randomUUID, randomBytes } from "crypto"
import { and, eq, inArray, count, sql } from "drizzle-orm"
import { del } from "@vercel/blob"
import { db } from "@/lib/db"
import { auth } from "@/lib/auth"
import { collectCompanyAttachmentPathnames } from "@/lib/quote-photos/server"
import { collectVisitPhotoPathnames } from "@/lib/visits/store"
import {
  companies,
  companyMembers,
  settings as settingsTable,
  businessHours,
  timeOff,
  vehicleTypes,
  serviceCategories,
  services,
  servicePrices,
  options,
  bookings,
  bookingItems,
  bookingItemOptions,
  invoices,
  invoiceItems,
  invoicePayments,
  invoiceEvents,
  user as userTable,
  account as accountTable,
} from "@/lib/db/schema"
import { isValidSlug, normalizeSlug, tenantPublicUrl, tenantAdminUrl } from "@/lib/tenant-shared"
import { sendEmail } from "@/lib/email/send"
import { ownerInvitationEmail } from "@/lib/email/templates"
import { SELF_SERVICE_LICENSE_PLAN } from "@/lib/pricing/plans"
import { isCanonicalIntent } from "@/lib/onboarding/intent"
import { isBookingDistributionMode } from "@/lib/admin/primary-action"
import { bookingDistributionColumnExists } from "@/lib/company/booking-distribution"
import { findPartnerByEmail, getPartnerAccess } from "@/lib/shop/partner"

/* -------------------------------------------------------------------------- */
/*  Provisionnement d'une entreprise (tenant) — cœur du "créer en < 2 min".    */
/* -------------------------------------------------------------------------- */

export type ProvisionInput = {
  name: string
  slug: string
  ownerName: string
  ownerEmail: string
  city?: string
  country?: string
  currency?: string
  timezone?: string
  brandPrimary?: string
  brandSecondary?: string
  /** Durée du programme beta en jours (par défaut 30). */
  betaDays?: number
  /** Génère un jeu de données de démonstration complet (isDemoData=true). */
  withDemo?: boolean
}

export type ProvisionResult = {
  companyId: number
  slug: string
  /** Nom de l'entreprise réellement créée (source de vérité pour l'affichage/email). */
  companyName: string
  ownerEmail: string
  /** URL publique COMPLÈTE du tenant (https://www.<root>/?tenant=<slug>). */
  publicSiteUrl: string
  /** URL d'administration COMPLÈTE du tenant (https://www.<root>/admin?tenant=<slug>). */
  adminUrl: string
  /** Mot de passe temporaire à communiquer de façon sécurisée (affiché 1 fois). */
  tempPassword: string
  ownerCreated: boolean
}

const PARTNER_ACCOUNT_REFUSED =
  "Cette adresse est un accès partenaire : utilisez une autre adresse e-mail pour créer une entreprise."

/** Horaires par défaut : lun-sam 9h-18h, dimanche fermé. */
const DEFAULT_HOURS = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  isOpen: dayOfWeek !== 0,
  openTime: "09:00",
  closeTime: "18:00",
}))

/** Génère un mot de passe temporaire lisible mais robuste. */
function generateTempPassword(): string {
  // 18 caractères base64url : suffisant pour un mot de passe temporaire.
  return randomBytes(14).toString("base64url")
}

/**
 * Crée un compte propriétaire (OWNER) via le hachage Better Auth, SANS toucher
 * à la session courante (super-admin). L'email est marqué comme vérifié (le
 * super-admin se porte garant). Renvoie l'id + le mot de passe temporaire.
 *
 * Si un compte existe déjà pour cet email, on le réutilise (pas de doublon).
 * S'il n'a pas de mot de passe (créé par le lien de la formation), on lui en
 * crée un : `created` vaut alors vrai pour que l'invitation parte.
 */
async function ensureOwnerAccount(
  email: string,
  name: string,
): Promise<{ userId: string; tempPassword: string; created: boolean }> {
  const normalizedEmail = email.trim().toLowerCase()

  const [existing] = await db
    .select({ id: userTable.id })
    .from(userTable)
    .where(eq(userTable.email, normalizedEmail))
    .limit(1)

  if (existing) {
    const [credential] = await db
      .select({ id: accountTable.id })
      .from(accountTable)
      .where(and(eq(accountTable.userId, existing.id), eq(accountTable.providerId, "credential")))
      .limit(1)
    if (credential) return { userId: existing.id, tempPassword: "", created: false }
  }

  const tempPassword = generateTempPassword()
  // Hachage via le contexte Better Auth (même algo que l'inscription normale).
  const ctx = await auth.$context
  const hashed = await ctx.password.hash(tempPassword)

  const userId = existing?.id ?? randomUUID()
  if (!existing) {
    await db.insert(userTable).values({
      id: userId,
      name: name.trim(),
      email: normalizedEmail,
      emailVerified: true, // vouché par le super-admin
    })
  }
  await db.insert(accountTable).values({
    id: randomUUID(),
    accountId: userId,
    providerId: "credential",
    userId,
    password: hashed,
  })

  return { userId, tempPassword, created: true }
}

/**
 * Provisionne une entreprise complète : company + settings + horaires + owner
 * + membership, et optionnellement les données de démonstration.
 */
export async function provisionCompany(input: ProvisionInput): Promise<ProvisionResult> {
  const slug = normalizeSlug(input.slug || input.name)
  if (!isValidSlug(slug)) {
    throw new Error(
      "Slug invalide : 3 à 63 caractères, minuscules/chiffres/tirets, non réservé.",
    )
  }

  // Unicité du slug (contrôle applicatif + contrainte DB en filet de sécurité).
  const [slugTaken] = await db
    .select({ id: companies.id })
    .from(companies)
    .where(eq(companies.slug, slug))
    .limit(1)
  if (slugTaken) throw new Error(`Le slug "${slug}" est déjà utilisé.`)
  // L172 : un accès partenaire ne reçoit jamais d'entreprise.
  if (await findPartnerByEmail(input.ownerEmail)) throw new Error(PARTNER_ACCOUNT_REFUSED)

  const betaDays = input.betaDays ?? 30
  const now = new Date()
  const betaEndsAt = new Date(now.getTime() + betaDays * 24 * 60 * 60 * 1000)

  // 1) Entreprise (statut BETA : Programme Beta Tester).
  const [company] = await db
    .insert(companies)
    .values({
      name: input.name.trim(),
      slug,
      status: "BETA",
      betaStartedAt: now,
      betaEndsAt,
      brandPrimary: input.brandPrimary ?? null,
      brandSecondary: input.brandSecondary ?? null,
      email: input.ownerEmail.trim().toLowerCase(),
      city: input.city ?? null,
      country: input.country ?? "FR",
      currency: input.currency ?? "EUR",
      timezone: input.timezone ?? "Europe/Paris",
      locale: "fr",
      bookingMode: "DEMO", // par défaut en démo tant que non converti en LIVE
      noindex: true, // pas d'indexation d'une entreprise beta
    })
    .returning({ id: companies.id })

  const companyId = company.id

  // 2) Réglages métier par défaut.
  await db.insert(settingsTable).values({ companyId, businessName: input.name.trim() })

  // 3) Horaires par défaut.
  await db.insert(businessHours).values(
    DEFAULT_HOURS.map((h) => ({ companyId, ...h })),
  )

  // 4) Compte propriétaire + rattachement OWNER.
  const owner = await ensureOwnerAccount(input.ownerEmail, input.ownerName)
  await db
    .insert(companyMembers)
    .values({ companyId, userId: owner.userId, role: "OWNER" })
    .onConflictDoNothing()

  // 4bis) OBJET D'ACCÈS UNIQUE — source de vérité partagée.
  // Les mêmes valeurs (nom, email, URL, mot de passe) alimentent À LA FOIS
  // l'email envoyé au propriétaire ET l'affichage dans le Super Admin (via la
  // valeur de retour). Les URL sont construites avec les MÊMES helpers que le
  // Super Admin (tenantPublicUrl / tenantAdminUrl), donc identiques au pixel :
  // https://www.<root>/?tenant=<slug> et https://www.<root>/admin?tenant=<slug>.
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN
  const companyName = input.name.trim()
  const ownerEmail = input.ownerEmail.trim().toLowerCase()
  const access = {
    companyName,
    publicSiteUrl: tenantPublicUrl(slug, rootDomain),
    adminUrl: tenantAdminUrl(slug, rootDomain),
    email: ownerEmail,
    temporaryPassword: owner.tempPassword,
  }

  // Email d'invitation au propriétaire (uniquement si nouveau compte, donc
  // uniquement quand un mot de passe en clair vient d'être généré + haché).
  // sendEmail ne lève jamais : un échec d'email ne casse pas le provisionnement.
  if (owner.created && owner.tempPassword) {
    const { subject, html } = ownerInvitationEmail({
      ownerName: input.ownerName,
      companyName: access.companyName,
      adminUrl: access.adminUrl,
      publicSiteUrl: access.publicSiteUrl,
      email: access.email,
      tempPassword: access.temporaryPassword,
    })
    await sendEmail({ to: access.email, subject, html, fromName: companyName })
  }

  // 5) Données de démonstration (optionnel).
  if (input.withDemo) {
    await seedDemoCompany(companyId)
  }

  return {
    companyId,
    slug,
    companyName: access.companyName,
    ownerEmail: access.email,
    publicSiteUrl: access.publicSiteUrl,
    adminUrl: access.adminUrl,
    tempPassword: owner.tempPassword,
    ownerCreated: owner.created,
  }
}

/* -------------------------------------------------------------------------- */
/*  Provisionnement SELF-SERVICE (inscription publique)                        */
/* -------------------------------------------------------------------------- */

export type SelfServiceProvisionInput = {
  /** Utilisateur DÉJÀ créé par Better Auth (email vérifié). */
  userId: string
  userName: string
  userEmail: string
  /** Nom de l'entreprise saisi par le propriétaire. */
  companyName: string
  /** Slug souhaité (sera normalisé + validé). Défaut : dérivé du nom. */
  slug: string
  /* -------- Champs facultatifs de l'onboarding /demarrer (colonnes existantes) --
   * Tous optionnels et écrits dans des colonnes DÉJÀ présentes de `companies`.
   * Aucun impact sur les tenants historiques (valeurs simplement omises). */
  city?: string
  country?: string
  phone?: string
  /** Site existant (parcours « réservation ») ou domaine visé (parcours « site »). */
  websiteUrl?: string
  /**
   * Parcours d'onboarding choisi avant l'inscription, en valeur CANONIQUE
   * ("booking_only" | "public_page" | "custom_website"). Optionnel : toute
   * valeur non canonique est ignorée (colonne laissée NULL → dashboard standard).
   */
  onboardingIntent?: string
  /** Choix explicite de distribution ("link" | "widget"). Toute autre valeur est ignorée. */
  bookingDistributionMode?: string
}

export type SelfServiceProvisionResult = {
  companyId: number
  slug: string
  companyName: string
  publicSiteUrl: string
  adminUrl: string
  /** Vrai si l'entreprise vient d'être créée ; faux si déjà existante (idempotence). */
  created: boolean
}

/**
 * Plan par défaut d'un compte self-service. Importé de la SOURCE UNIQUE
 * `lib/pricing/plans.ts` : marketing, onboarding et attribution ne peuvent plus
 * diverger (l'offre « Starter » affichée == le plan réellement attribué).
 */
const SELF_SERVICE_DEFAULT_PLAN = SELF_SERVICE_LICENSE_PLAN
const SELF_SERVICE_DEFAULT_GENERATION = "LIFETIME_V1" as const

/**
 * Renvoie l'entreprise dont l'utilisateur est déjà membre (la plus ancienne),
 * ou `null`. Sert de garde d'IDEMPOTENCE : un même utilisateur self-service ne
 * doit jamais provisionner deux entreprises (retry, double-clic, rechargement).
 */
async function findExistingCompanyForUser(
  userId: string,
): Promise<{ id: number; slug: string; name: string } | null> {
  const [row] = await db
    .select({ id: companies.id, slug: companies.slug, name: companies.name })
    .from(companyMembers)
    .innerJoin(companies, eq(companies.id, companyMembers.companyId))
    .where(eq(companyMembers.userId, userId))
    .orderBy(companies.createdAt)
    .limit(1)
  return row ?? null
}

/** Vrai si l'erreur PostgreSQL correspond à une violation d'unicité (23505). */
function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505"
}

/**
 * Provisionne une entreprise pour un utilisateur qui vient de s'inscrire
 * lui-même (Better Auth). Contrairement à `provisionCompany` (parcours
 * super-admin), on NE crée PAS de compte propriétaire ni de mot de passe
 * temporaire : le compte existe déjà. On se contente de créer l'entreprise,
 * ses réglages/horaires par défaut, le rattachement OWNER et la licence FREE.
 *
 * Propriétés garanties :
 *  - IDEMPOTENT : si l'utilisateur possède déjà une entreprise, on la renvoie
 *    sans rien créer (aucun doublon d'entreprise ni de membership).
 *  - TRANSACTIONNEL : entreprise + réglages + horaires + membership sont écrits
 *    dans une seule transaction (rollback complet en cas d'erreur).
 *  - MULTI-TENANT SAFE : unicité du slug contrôlée en amont ET garantie par la
 *    contrainte DB `companies.slug` (filet anti-course concurrente).
 */
export async function provisionCompanyForUser(
  input: SelfServiceProvisionInput,
): Promise<SelfServiceProvisionResult> {
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN
  const companyName = input.companyName.trim()
  const ownerEmail = input.userEmail.trim().toLowerCase()

  if (!companyName) {
    throw new Error("Le nom de l'entreprise est requis.")
  }

  // Champs optionnels de l'onboarding, normalisés (chaîne vide -> null).
  const clean = (v?: string) => {
    const t = v?.trim()
    return t ? t : null
  }
  const cityValue = clean(input.city)
  const countryValue = clean(input.country) ?? "FR"
  const phoneValue = clean(input.phone)
  const websiteValue = clean(input.websiteUrl)
  // Parcours d'onboarding : persisté seulement s'il est canonique. Toute autre
  // valeur (ou absence) laisse la colonne NULL → dashboard standard inchangé.
  const intentValue = isCanonicalIntent(input.onboardingIntent) ? input.onboardingIntent : null
  const distributionValue = isBookingDistributionMode(input.bookingDistributionMode)
    ? input.bookingDistributionMode
    : null

  // L172 : un accès partenaire ne crée jamais d'entreprise.
  if (await getPartnerAccess(input.userId)) throw new Error(PARTNER_ACCOUNT_REFUSED)

  // 0) IDEMPOTENCE : l'utilisateur a-t-il déjà une entreprise ? Si oui, la
  //    renvoyer telle quelle (retry / double soumission → aucun doublon).
  const existing = await findExistingCompanyForUser(input.userId)
  if (existing) {
    return {
      companyId: existing.id,
      slug: existing.slug,
      companyName: existing.name,
      publicSiteUrl: tenantPublicUrl(existing.slug, rootDomain),
      adminUrl: tenantAdminUrl(existing.slug, rootDomain),
      created: false,
    }
  }

  const slug = normalizeSlug(input.slug || companyName)
  if (!isValidSlug(slug)) {
    throw new Error(
      "Adresse invalide : 3 à 63 caractères (lettres, chiffres et tirets), et non réservée.",
    )
  }

  // 1) Unicité applicative du slug (message clair avant la contrainte DB).
  const [slugTaken] = await db
    .select({ id: companies.id })
    .from(companies)
    .where(eq(companies.slug, slug))
    .limit(1)
  if (slugTaken) {
    throw new Error(`L'adresse « ${slug} » est déjà prise. Choisissez-en une autre.`)
  }

  const now = new Date()

  // 2) Écriture atomique : entreprise + réglages + horaires + membership OWNER.
  // Colonne hors schéma Drizzle (tolérance pré-migration) : écrite seulement si présente.
  const persistDistribution = distributionValue !== null && (await bookingDistributionColumnExists())

  let companyId: number
  try {
    companyId = await db.transaction(async (tx) => {
      const [company] = await tx
        .insert(companies)
        .values({
          name: companyName,
          slug,
          status: "ACTIVE",
          email: ownerEmail,
          city: cityValue,
          phone: phoneValue,
          websiteUrl: websiteValue,
          country: countryValue,
          currency: "EUR",
          timezone: "Europe/Paris",
          locale: "fr",
          // Nouveau compte : la vitrine est en ligne mais la prise de RDV reste
          // en démonstration tant que le propriétaire n'a pas publié/activé.
          bookingMode: "DEMO",
          noindex: true,
          // Parcours choisi avant l'inscription (source de vérité du dashboard).
          onboardingIntent: intentValue,
          // Licence par défaut (droits FREE, génération figée à l'attribution).
          licensePlan: SELF_SERVICE_DEFAULT_PLAN,
          licenseGeneration: SELF_SERVICE_DEFAULT_GENERATION,
          licenseAssignedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: companies.id })

      if (persistDistribution) {
        await tx.execute(
          sql`UPDATE companies SET "bookingDistributionMode" = ${distributionValue} WHERE id = ${company.id}`,
        )
      }

      await tx.insert(settingsTable).values({ companyId: company.id, businessName: companyName })

      await tx.insert(businessHours).values(DEFAULT_HOURS.map((h) => ({ companyId: company.id, ...h })))

      await tx
        .insert(companyMembers)
        .values({ companyId: company.id, userId: input.userId, role: "OWNER" })
        .onConflictDoNothing()

      return company.id
    })
  } catch (err) {
    // Course concurrente sur le slug (deux inscriptions simultanées) : la
    // contrainte DB a tranché. On re-vérifie l'idempotence (au cas où c'est la
    // MÊME requête rejouée), sinon on renvoie une erreur claire.
    if (isUniqueViolation(err)) {
      const retry = await findExistingCompanyForUser(input.userId)
      if (retry) {
        return {
          companyId: retry.id,
          slug: retry.slug,
          companyName: retry.name,
          publicSiteUrl: tenantPublicUrl(retry.slug, rootDomain),
          adminUrl: tenantAdminUrl(retry.slug, rootDomain),
          created: false,
        }
      }
      throw new Error(`L'adresse « ${slug} » vient d'être prise. Choisissez-en une autre.`)
    }
    throw err
  }

  return {
    companyId,
    slug,
    companyName,
    publicSiteUrl: tenantPublicUrl(slug, rootDomain),
    adminUrl: tenantAdminUrl(slug, rootDomain),
    created: true,
  }
}

/* -------------------------------------------------------------------------- */
/*  Données de démonstration                                                   */
/* -------------------------------------------------------------------------- */

const DEMO_VEHICLE_TYPES = [
  { name: "Citadine", slug: "citadine", sortOrder: 1 },
  { name: "Berline", slug: "berline", sortOrder: 2 },
  { name: "SUV / 4x4", slug: "suv", sortOrder: 3 },
  { name: "Utilitaire", slug: "utilitaire", sortOrder: 4 },
]

const DEMO_SERVICES = [
  { name: "Lavage Premium Extérieur", slug: "lavage-premium", base: 4900, dur: 60 },
  { name: "Nettoyage Intérieur Complet", slug: "interieur-complet", base: 7900, dur: 90 },
  { name: "Detailing Intégral", slug: "detailing-integral", base: 19900, dur: 240 },
]

const DEMO_OPTIONS = [
  { name: "Traitement cuir", slug: "traitement-cuir", price: 2900, dur: 30 },
  { name: "Lustrage jantes", slug: "lustrage-jantes", price: 1900, dur: 20 },
  { name: "Désinfection ozone", slug: "desinfection-ozone", price: 3900, dur: 30 },
]

const DEMO_CUSTOMERS = [
  { name: "Julien Marchand", email: "julien.demo@example.com", phone: "0610000001", city: "Lyon", brand: "Peugeot", model: "308", plate: "AB-123-CD" },
  { name: "Sophie Lefevre", email: "sophie.demo@example.com", phone: "0610000002", city: "Villeurbanne", brand: "Renault", model: "Clio", plate: "EF-456-GH" },
  { name: "Marc Dubois", email: "marc.demo@example.com", phone: "0610000003", city: "Bron", brand: "BMW", model: "X3", plate: "IJ-789-KL" },
  { name: "Amélie Roux", email: "amelie.demo@example.com", phone: "0610000004", city: "Écully", brand: "Audi", model: "A4", plate: "MN-012-OP" },
]

/** Renvoie une date (YYYY-MM-DD) décalée de `offsetDays` par rapport à aujourd'hui. */
function dateOffset(offsetDays: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return d.toISOString().slice(0, 10)
}

/**
 * Peuple une entreprise avec un catalogue et des réservations de démonstration.
 * TOUTES les réservations sont marquées `isDemoData=true` pour un nettoyage
 * sélectif avant passage en production. Idempotent par slug (onConflictDoNothing).
 */
export async function seedDemoCompany(companyId: number): Promise<void> {
  // Catégorie.
  const [category] = await db
    .insert(serviceCategories)
    .values({ companyId, name: "Prestations", slug: "prestations", sortOrder: 1 })
    .onConflictDoNothing()
    .returning({ id: serviceCategories.id })

  // Types de véhicules.
  const vtRows = await db
    .insert(vehicleTypes)
    .values(DEMO_VEHICLE_TYPES.map((v) => ({ companyId, ...v })))
    .onConflictDoNothing()
    .returning({ id: vehicleTypes.id, slug: vehicleTypes.slug })

  // Services.
  const svcRows = await db
    .insert(services)
    .values(
      DEMO_SERVICES.map((s) => ({
        companyId,
        categoryId: category?.id ?? null,
        name: s.name,
        slug: s.slug,
        basePriceCents: s.base,
        durationMin: s.dur,
        sortOrder: DEMO_SERVICES.indexOf(s) + 1,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: services.id, slug: services.slug, base: services.basePriceCents, dur: services.durationMin })

  // Tarifs par type de véhicule (majoration progressive selon le gabarit).
  const vtMultiplier: Record<string, number> = { citadine: 1, berline: 1.2, suv: 1.4, utilitaire: 1.6 }
  const priceRows: Array<{ serviceId: number; vehicleTypeId: number; priceCents: number; durationMin: number }> = []
  for (const svc of svcRows) {
    for (const vt of vtRows) {
      const mult = vtMultiplier[vt.slug] ?? 1
      priceRows.push({
        serviceId: svc.id,
        vehicleTypeId: vt.id,
        priceCents: Math.round((svc.base * mult) / 100) * 100,
        durationMin: svc.dur,
      })
    }
  }
  if (priceRows.length) await db.insert(servicePrices).values(priceRows).onConflictDoNothing()

  // Options.
  await db
    .insert(options)
    .values(DEMO_OPTIONS.map((o, i) => ({ companyId, name: o.name, slug: o.slug, priceCents: o.price, durationMin: o.dur, sortOrder: i + 1 })))
    .onConflictDoNothing()

  // Réservations de démonstration variées (passées, à venir, statuts divers).
  const statuses: Array<{ status: string; offset: number }> = [
    { status: "completed", offset: -21 },
    { status: "completed", offset: -12 },
    { status: "confirmed", offset: 2 },
    { status: "confirmed", offset: 5 },
    { status: "pending_deposit", offset: 8 },
    { status: "cancelled", offset: -3 },
  ]

  for (let i = 0; i < statuses.length; i++) {
    const { status, offset } = statuses[i]
    const cust = DEMO_CUSTOMERS[i % DEMO_CUSTOMERS.length]
    const svc = svcRows[i % svcRows.length]
    const vt = vtRows[i % vtRows.length]
    const price = svc.base
    const deposit = Math.round(price * 0.3)

    const [booking] = await db
      .insert(bookings)
      .values({
        companyId,
        reference: `DEMO-${companyId}-${1000 + i}`,
        isDemoData: true,
        customerName: cust.name,
        customerEmail: cust.email,
        customerPhone: cust.phone,
        address: `${10 + i} rue de la Démo, ${cust.city}`,
        servicesCents: price,
        subtotalCents: price,
        totalCents: price,
        depositCents: deposit,
        date: dateOffset(offset),
        startTime: "10:00",
        endTime: "12:00",
        totalDurationMin: svc.dur,
        status,
      })
      .onConflictDoNothing()
      .returning({ id: bookings.id })

    if (booking) {
      await db.insert(bookingItems).values({
        bookingId: booking.id,
        serviceId: svc.id,
        serviceName: DEMO_SERVICES.find((s) => s.slug === svc.slug)?.name ?? "Prestation",
        vehicleTypeId: vt.id,
        vehicleTypeName: DEMO_VEHICLE_TYPES.find((v) => v.slug === vt.slug)?.name ?? "Véhicule",
        vehicleBrand: cust.brand,
        vehicleModel: cust.model,
        vehiclePlate: cust.plate,
        priceCents: price,
        durationMin: svc.dur,
      })
    }
  }
}

/**
 * Réinitialise le mot de passe temporaire du propriétaire d'une entreprise.
 * Génère un nouveau mot de passe, met à jour le hash Better Auth du compte
 * `credential`, et renvoie le mot de passe en clair (à afficher UNE seule fois).
 * Scopé par `companyId` : on ne cible que le membre OWNER de cette entreprise.
 */
export async function resetOwnerPassword(
  companyId: number,
): Promise<{ tempPassword: string; ownerEmail: string }> {
  // 1) Trouver le propriétaire (OWNER) de l'entreprise.
  const [owner] = await db
    .select({ userId: companyMembers.userId, email: userTable.email })
    .from(companyMembers)
    .innerJoin(userTable, eq(userTable.id, companyMembers.userId))
    .where(and(eq(companyMembers.companyId, companyId), eq(companyMembers.role, "OWNER")))
    .limit(1)

  if (!owner) throw new Error("Aucun propriétaire rattaché à cette entreprise.")

  // 2) Générer + hacher le nouveau mot de passe (même algo que l'inscription).
  const tempPassword = generateTempPassword()
  const ctx = await auth.$context
  const hashed = await ctx.password.hash(tempPassword)

  // 3) Mettre à jour le compte credential existant, ou le créer s'il manque.
  const [existingAccount] = await db
    .select({ id: accountTable.id })
    .from(accountTable)
    .where(and(eq(accountTable.userId, owner.userId), eq(accountTable.providerId, "credential")))
    .limit(1)

  if (existingAccount) {
    await db.update(accountTable).set({ password: hashed }).where(eq(accountTable.id, existingAccount.id))
  } else {
    await db.insert(accountTable).values({
      id: randomUUID(),
      accountId: owner.userId,
      providerId: "credential",
      userId: owner.userId,
      password: hashed,
    })
  }

  return { tempPassword, ownerEmail: owner.email }
}

/**
 * Supprime UNIQUEMENT les données fictives (`isDemoData=true`) d'une entreprise.
 * Conserve branding, prestations, tarifs, horaires, réglages et le compte owner.
 * Renvoie le nombre de réservations de démo supprimées.
 */
export async function removeDemoData(companyId: number): Promise<number> {
  // Récupère les réservations de démo de CETTE entreprise (scopé companyId).
  const demoBookings = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.companyId, companyId), eq(bookings.isDemoData, true)))

  if (!demoBookings.length) return 0

  // Suppression des lignes enfants puis des réservations.
  for (const b of demoBookings) {
    await db.delete(bookingItems).where(eq(bookingItems.bookingId, b.id))
  }
  await db
    .delete(bookings)
    .where(and(eq(bookings.companyId, companyId), eq(bookings.isDemoData, true)))

  return demoBookings.length
}

/* -------------------------------------------------------------------------- */
/*  Suppression DÉFINITIVE et complète d'une entreprise (super-admin)          */
/* -------------------------------------------------------------------------- */

export const ISSUED_INVOICES_DELETE_REFUSED =
  "Suppression impossible : cette entreprise a des factures émises, à conserver 10 ans."

export type DeleteCompanyResult = {
  companyId: number
  slug: string
  name: string
  /** Nombre d'utilisateurs supprimés (membres rattachés à cette seule entreprise). */
  deletedUsers: number
  /** Nombre de fichiers Blob supprimés (logos, favicons, PDF de factures, images). */
  deletedBlobs: number
}

/**
 * Supprime IRRÉVERSIBLEMENT une entreprise et TOUTES ses données liées, sans
 * laisser d'orphelin en base ni de fichier résiduel dans le Blob.
 *
 * Ordre : petits-enfants (sans FK) → enfants directs (companyId) → entreprise,
 * le tout dans UNE transaction (rollback complet en cas d'erreur). Les
 * utilisateurs membres UNIQUEMENT de cette entreprise (et non super-admins)
 * sont supprimés (cascade DB sur `account` et `session`). Les fichiers Blob
 * sont supprimés après le commit (best-effort, sans bloquer la suppression).
 *
 * Le slug de l'entreprise disparaît : l'URL du tenant renvoie donc un 404.
 */
export async function deleteCompanyCompletely(companyId: number): Promise<DeleteCompanyResult> {
  // 1) Charger l'entreprise + ses pathnames Blob privés.
  const [company] = await db
    .select({
      id: companies.id,
      slug: companies.slug,
      name: companies.name,
      logoUrl: companies.logoUrl,
      faviconUrl: companies.faviconUrl,
    })
    .from(companies)
    .where(eq(companies.id, companyId))
    .limit(1)
  if (!company) throw new Error("Entreprise introuvable.")

  // 2) Collecter tous les identifiants enfants + cibles Blob AVANT suppression.
  //    Les photos de demandes de devis (Blob privé) sont collectées ici : les
  //    lignes seront supprimées par cascade (FK companyId), mais les fichiers
  //    Blob doivent être retirés explicitement (best-effort, observable).
  const quoteAttachmentPathnames = await collectCompanyAttachmentPathnames(companyId)
  // L105 : photos de fin de visite (Blob privé) ; les lignes partent par cascade (FK companyId).
  const visitPhotoPathnames = await collectVisitPhotoPathnames(companyId)
  const [companyBookings, companyInvoices, companyServices, companyVehicleTypes, members, settingsRow] =
    await Promise.all([
      db.select({ id: bookings.id }).from(bookings).where(eq(bookings.companyId, companyId)),
      db
        .select({ id: invoices.id, issuerLogoPathname: invoices.issuerLogoPathname, pdfPathname: invoices.pdfPathname })
        .from(invoices)
        .where(eq(invoices.companyId, companyId)),
      db.select({ id: services.id, image: services.image }).from(services).where(eq(services.companyId, companyId)),
      db.select({ id: vehicleTypes.id }).from(vehicleTypes).where(eq(vehicleTypes.companyId, companyId)),
      db.select({ userId: companyMembers.userId }).from(companyMembers).where(eq(companyMembers.companyId, companyId)),
      db
        .select({ invoiceLogoPathname: settingsTable.invoiceLogoPathname })
        .from(settingsTable)
        .where(eq(settingsTable.companyId, companyId))
        .limit(1),
    ])

  const bookingIds = companyBookings.map((b) => b.id)
  const invoiceIds = companyInvoices.map((i) => i.id)
  const serviceIds = companyServices.map((s) => s.id)
  const vehicleTypeIds = companyVehicleTypes.map((v) => v.id)
  const memberUserIds = members.map((m) => m.userId)

  // Identifiants des lignes de réservation (pour supprimer leurs options).
  let bookingItemIds: number[] = []
  if (bookingIds.length) {
    const items = await db
      .select({ id: bookingItems.id })
      .from(bookingItems)
      .where(inArray(bookingItems.bookingId, bookingIds))
    bookingItemIds = items.map((i) => i.id)
  }

  // 3) Suppression transactionnelle (petits-enfants → enfants → entreprise).
  const deletedUsers = await db.transaction(async (tx) => {
    // L326 : conservation 10 ans. Refus s'il existe une facture ou un avoir
    // numéroté. Verrou de la ligne settings = même verrou que l'émission :
    // aucune facture ne peut être émise entre ce contrôle et la suppression.
    await tx.select({ id: settingsTable.id }).from(settingsTable).where(eq(settingsTable.companyId, companyId)).for("update")
    const [numbered] = await tx
      .select({ n: count() })
      .from(invoices)
      .where(and(eq(invoices.companyId, companyId), sql`${invoices.number} IS NOT NULL`))
    if (Number(numbered?.n ?? 0) > 0) throw new Error(ISSUED_INVOICES_DELETE_REFUSED)

    // 3a) Petits-enfants sans contrainte FK (sinon orphelins).
    if (bookingItemIds.length) {
      await tx.delete(bookingItemOptions).where(inArray(bookingItemOptions.bookingItemId, bookingItemIds))
    }
    if (bookingIds.length) {
      await tx.delete(bookingItems).where(inArray(bookingItems.bookingId, bookingIds))
    }
    if (invoiceIds.length) {
      await tx.delete(invoiceItems).where(inArray(invoiceItems.invoiceId, invoiceIds))
      await tx.delete(invoicePayments).where(inArray(invoicePayments.invoiceId, invoiceIds))
      await tx.delete(invoiceEvents).where(inArray(invoiceEvents.invoiceId, invoiceIds))
    }
    if (serviceIds.length) {
      await tx.delete(servicePrices).where(inArray(servicePrices.serviceId, serviceIds))
    }
    if (vehicleTypeIds.length) {
      await tx.delete(servicePrices).where(inArray(servicePrices.vehicleTypeId, vehicleTypeIds))
    }

    // 3b) Enfants directs (scopés companyId).
    await tx.delete(bookings).where(eq(bookings.companyId, companyId))
    await tx.delete(invoices).where(eq(invoices.companyId, companyId))
    await tx.delete(services).where(eq(services.companyId, companyId))
    await tx.delete(options).where(eq(options.companyId, companyId))
    await tx.delete(serviceCategories).where(eq(serviceCategories.companyId, companyId))
    await tx.delete(vehicleTypes).where(eq(vehicleTypes.companyId, companyId))
    await tx.delete(businessHours).where(eq(businessHours.companyId, companyId))
    await tx.delete(timeOff).where(eq(timeOff.companyId, companyId))
    await tx.delete(settingsTable).where(eq(settingsTable.companyId, companyId))
    await tx.delete(companyMembers).where(eq(companyMembers.companyId, companyId))

    // 3c) L'entreprise elle-même (le slug/tenant disparaît → URL en 404).
    await tx.delete(companies).where(eq(companies.id, companyId))

    // 3d) Utilisateurs rattachés UNIQUEMENT à cette entreprise et non super-admins.
    //     (account + session sont supprimés par cascade DB sur user.id.)
    let removed = 0
    for (const uid of memberUserIds) {
      const [remaining] = await tx
        .select({ n: count() })
        .from(companyMembers)
        .where(eq(companyMembers.userId, uid))
      if ((remaining?.n ?? 0) > 0) continue // encore membre d'une autre entreprise

      const [u] = await tx
        .select({ superAdmin: userTable.superAdmin })
        .from(userTable)
        .where(eq(userTable.id, uid))
        .limit(1)
      if (!u || u.superAdmin) continue // ne jamais supprimer un super-admin

      await tx.delete(userTable).where(eq(userTable.id, uid))
      removed++
    }
    return removed
  })

  // 4) Suppression des fichiers Blob (après commit, best-effort).
  const privatePathnames = [
    company.logoUrl,
    company.faviconUrl,
    settingsRow[0]?.invoiceLogoPathname,
    ...companyInvoices.flatMap((i) => [i.issuerLogoPathname, i.pdfPathname]),
    ...quoteAttachmentPathnames,
    ...visitPhotoPathnames,
  ].filter((p): p is string => Boolean(p))

  // Images de prestations : Blob PUBLIC (URL http). On ignore les valeurs non-Blob.
  const publicUrls = companyServices
    .map((s) => s.image)
    .filter((img): img is string => Boolean(img) && /^https?:\/\//.test(img ?? ""))

  const blobTargets = Array.from(new Set([...privatePathnames, ...publicUrls]))
  let deletedBlobs = 0
  for (const target of blobTargets) {
    try {
      await del(target)
      deletedBlobs++
    } catch (e) {
      // Un échec de suppression Blob ne doit pas casser la suppression (déjà commitée).
      console.log("[v0] Échec suppression Blob:", target, e instanceof Error ? e.message : e)
    }
  }

  return { companyId: company.id, slug: company.slug, name: company.name, deletedUsers, deletedBlobs }
}
