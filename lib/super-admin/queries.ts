import "server-only"
import { db } from "@/lib/db"
import {
  companies,
  companyMembers,
  bookings,
  user as userTable,
  betaLeads,
  session,
  smsRechargeRequests,
  services,
} from "@/lib/db/schema"
import { and, count, desc, eq, sql } from "drizzle-orm"
import { getPublicationFlagsMap } from "@/lib/company/publication"
import { DEFAULT_PUBLICATION_FLAGS } from "@/lib/company/publication-shared"

/* -------------------------------------------------------------------------- */
/*  Lectures de super-administration (plateforme DetailFlow).                  */
/*  Ces requêtes sont volontairement GLOBALES : elles ne sont accessibles      */
/*  qu'après requireSuperAdmin() côté page/action.                             */
/* -------------------------------------------------------------------------- */

export type CompanyRow = {
  id: number
  name: string
  slug: string
  status: string
  betaStartedAt: Date | null
  betaEndsAt: Date | null
  bookingMode: string
  createdAt: Date
  ownerEmail: string | null
  phone: string | null
  city: string | null
  memberCount: number
  bookingCount: number
  /** true si le propriétaire s'est déjà connecté (une session existe). */
  ownerActivated: boolean
  /** Licence commerciale (null = tenant historique en accès LEGACY). */
  licensePlan: string | null
  licenseGeneration: string | null
  /** L157 : facturation (filtres « Payantes » / « Lifetime ») et nombre de prestations. */
  billingMode: string
  subscriptionStatus: string | null
  serviceCount: number
  /** Clé de site public personnalisé (null = site standard DetailFlow). */
  customSiteKey: string | null
  /** Site personnalisé visible publiquement (false = brouillon). */
  customSitePublished: boolean
  /** Lien de réservation autonome /book/{slug} actif. */
  bookingLinkEnabled: boolean
  /**
   * Parcours d'onboarding persisté (SOURCE DE VÉRITÉ du produit choisi) :
   * "booking_only" | "public_page" | "custom_website" | null (legacy).
   */
  onboardingIntent: string | null
}

/** Liste toutes les entreprises avec quelques compteurs utiles. */
export async function listCompanies(): Promise<CompanyRow[]> {
  const rows = await db
    .select({
      id: companies.id,
      name: companies.name,
      slug: companies.slug,
      status: companies.status,
      betaStartedAt: companies.betaStartedAt,
      betaEndsAt: companies.betaEndsAt,
      bookingMode: companies.bookingMode,
      createdAt: companies.createdAt,
      ownerEmail: companies.email,
      phone: companies.phone,
      city: companies.city,
      licensePlan: companies.licensePlan,
      licenseGeneration: companies.licenseGeneration,
      billingMode: companies.billingMode,
      subscriptionStatus: companies.subscriptionStatus,
      serviceCount: sql<number>`(
        SELECT COUNT(*) FROM ${services} sv WHERE sv."companyId" = "companies"."id"
      )`,
      customSiteKey: companies.customSiteKey,
      onboardingIntent: companies.onboardingIntent,
      // Corrélation qualifiée explicitement (`"companies"."id"`) : les tables
      // internes (company_members, bookings, session) possèdent toutes une
      // colonne `id`, donc un `id` non qualifié serait ambigu / mal résolu.
      memberCount: sql<number>`(
        SELECT COUNT(*) FROM ${companyMembers} m WHERE m."companyId" = "companies"."id"
      )`,
      bookingCount: sql<number>`(
        SELECT COUNT(*) FROM ${bookings} b WHERE b."companyId" = "companies"."id" AND b."isDemoData" = false
      )`,
      // Activation : le propriétaire (ou tout membre) possède-t-il une session ?
      ownerActivated: sql<boolean>`EXISTS (
        SELECT 1 FROM ${session} s
        JOIN ${companyMembers} m ON m."userId" = s."userId"
        WHERE m."companyId" = "companies"."id"
      )`,
    })
    .from(companies)
    .orderBy(desc(companies.createdAt))

  const flags = await getPublicationFlagsMap(rows.map((r) => r.id))

  return rows.map((r) => ({
    ...r,
    ...(flags.get(r.id) ?? DEFAULT_PUBLICATION_FLAGS),
    memberCount: Number(r.memberCount),
    bookingCount: Number(r.bookingCount),
    serviceCount: Number(r.serviceCount),
    ownerActivated: Boolean(r.ownerActivated),
  }))
}

export type BetaLeadRow = {
  id: number
  businessName: string
  contactName: string
  email: string
  phone: string | null
  city: string | null
  message: string | null
  status: string
  createdAt: Date
}

/** Liste les demandes du Programme Beta (formulaire public), plus récentes d'abord. */
export async function listBetaLeads(): Promise<BetaLeadRow[]> {
  return db
    .select({
      id: betaLeads.id,
      businessName: betaLeads.businessName,
      contactName: betaLeads.contactName,
      email: betaLeads.email,
      phone: betaLeads.phone,
      city: betaLeads.city,
      message: betaLeads.message,
      status: betaLeads.status,
      createdAt: betaLeads.createdAt,
    })
    .from(betaLeads)
    .orderBy(desc(betaLeads.createdAt))
}

export type PlatformStats = {
  total: number
  beta: number
  active: number
  suspended: number
  archived: number
  betaExpired: number
  totalBookings: number
}

/** Statistiques agrégées de la plateforme (tableau de bord super-admin). */
export async function getPlatformStats(): Promise<PlatformStats> {
  const now = new Date()
  const [row] = await db
    .select({
      total: count(),
      beta: sql<number>`COUNT(*) FILTER (WHERE ${companies.status} = 'BETA')`,
      active: sql<number>`COUNT(*) FILTER (WHERE ${companies.status} = 'ACTIVE')`,
      suspended: sql<number>`COUNT(*) FILTER (WHERE ${companies.status} = 'SUSPENDED')`,
      archived: sql<number>`COUNT(*) FILTER (WHERE ${companies.status} = 'ARCHIVED')`,
      betaExpired: sql<number>`COUNT(*) FILTER (WHERE ${companies.status} = 'BETA' AND ${companies.betaEndsAt} IS NOT NULL AND ${companies.betaEndsAt} < ${now})`,
    })
    .from(companies)

  const [bk] = await db.select({ n: count() }).from(bookings)

  return {
    total: Number(row?.total ?? 0),
    beta: Number(row?.beta ?? 0),
    active: Number(row?.active ?? 0),
    suspended: Number(row?.suspended ?? 0),
    archived: Number(row?.archived ?? 0),
    betaExpired: Number(row?.betaExpired ?? 0),
    totalBookings: Number(bk?.n ?? 0),
  }
}

export type SmsRechargeRow = {
  id: number
  companyId: number
  companyName: string
  companyEmail: string | null
  reference: string
  quantity: number
  amountCents: number
  status: string
  createdAt: Date
}

/** Demandes de recharge SMS en attente (les plus récentes d'abord). */
export async function listPendingSmsRecharges(): Promise<SmsRechargeRow[]> {
  return db
    .select({
      id: smsRechargeRequests.id,
      companyId: smsRechargeRequests.companyId,
      companyName: companies.name,
      companyEmail: companies.email,
      reference: smsRechargeRequests.reference,
      quantity: smsRechargeRequests.quantity,
      amountCents: smsRechargeRequests.amountCents,
      status: smsRechargeRequests.status,
      createdAt: smsRechargeRequests.createdAt,
    })
    .from(smsRechargeRequests)
    .innerJoin(companies, eq(companies.id, smsRechargeRequests.companyId))
    // Fallback manuel uniquement : les recharges Stripe sont pilotées par le webhook.
    .where(and(eq(smsRechargeRequests.status, "pending"), eq(smsRechargeRequests.paymentProvider, "manual")))
    .orderBy(desc(smsRechargeRequests.createdAt))
}

/** Détail d'une entreprise + ses membres (pour la fiche super-admin). */
export async function getCompanyDetail(companyId: number) {
  const [company] = await db.select().from(companies).where(eq(companies.id, companyId)).limit(1)
  if (!company) return null

  const members = await db
    .select({
      userId: companyMembers.userId,
      role: companyMembers.role,
      name: userTable.name,
      email: userTable.email,
      emailVerified: userTable.emailVerified,
    })
    .from(companyMembers)
    .innerJoin(userTable, eq(userTable.id, companyMembers.userId))
    .where(eq(companyMembers.companyId, companyId))

  const [demo] = await db
    .select({ n: count() })
    .from(bookings)
    .where(and(eq(bookings.companyId, companyId), eq(bookings.isDemoData, true)))

  return { company, members, demoBookingCount: Number(demo?.n ?? 0) }
}
