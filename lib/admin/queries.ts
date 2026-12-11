import "server-only"
import { db } from "@/lib/db"
import { bookings, bookingItems, bookingItemOptions, invoices, clients, productPurchases, payments } from "@/lib/db/schema"
import { and, count, desc, eq, gt, gte, inArray, lte, or, sql, sum } from "drizzle-orm"
import { requireAdminCompanyId } from "@/lib/admin/admin-company"
import { bookingStaff } from "@/lib/team/staff-schema"
import { computeMonthlyFinancials, COLLECTED_STATUSES, type PaymentRow } from "@/lib/admin/financials"
import { normalizeEmail, normalizePhone } from "@/lib/admin/client-crm"
import {
  netRevenueSumExpr,
  revenuePeriodDateExpr,
  revenueDocumentFilter,
  excludeCancelledOrDeletedBooking,
} from "@/lib/finance/revenue-sql"

/**
 * Lectures du dashboard administrateur — ISOLÉES PAR ENTREPRISE.
 * Chaque fonction accepte un `companyId` optionnel (résolu depuis le contexte
 * sinon). Toutes les requêtes filtrent sur `bookings.companyId`.
 *
 * Les expressions SQL du CA facturé (net des avoirs, exclusion des réservations
 * annulées, date d'affectation) sont désormais centralisées dans
 * `lib/finance/revenue-sql.ts` — UNE seule définition partagée avec le module
 * Analyse. Le comportement du tableau de bord est strictement inchangé.
 */

/** Statuts considérés comme "actifs" (comptent dans le CA / planning). */
const REVENUE_STATUSES = ["confirmed", "completed"]

function todayISO() {
  return new Date().toISOString().slice(0, 10)
}

function monthRange() {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10)
  return { start, end }
}

/** Indicateurs clés du tableau de bord. */
export async function getDashboardStats(companyId?: number) {
  const cid = companyId ?? (await requireAdminCompanyId())
  const today = todayISO()
  const { start, end } = monthRange()

  const [upcoming, pending, monthRevenue, monthCount, totalClients, monthProducts, monthPayments] = await Promise.all([
    // Réservations à venir (confirmées, à partir d'aujourd'hui)
    db
      .select({ n: count() })
      .from(bookings)
      .where(
        and(eq(bookings.companyId, cid), gte(bookings.date, today), inArray(bookings.status, REVENUE_STATUSES)),
      ),
    // En attente d'acompte
    db
      .select({ n: count() })
      .from(bookings)
      .where(and(eq(bookings.companyId, cid), eq(bookings.status, "pending_deposit"))),
    // Chiffre d'affaires du mois = total des FACTURES PAYÉES (montant FINAL de
    // la facture : prestations/options ajoutées à la facturation incluses ;
    // l'acompte n'est pas compté deux fois car on somme le total de la facture,
    // pas booking + acompte). Recalculé depuis la facture, jamais depuis la
    // réservation d'origine. Date retenue : date de prestation, sinon émission.
    db
      .select({ total: netRevenueSumExpr })
      .from(invoices)
      .where(
        and(
          eq(invoices.companyId, cid),
          revenueDocumentFilter(cid),
          sql`${revenuePeriodDateExpr} >= ${start}`,
          sql`${revenuePeriodDateExpr} <= ${end}`,
          excludeCancelledOrDeletedBooking(cid),
        ),
      ),
    // Nombre de réservations du mois
    db
      .select({ n: count() })
      .from(bookings)
      .where(and(eq(bookings.companyId, cid), gte(bookings.date, start), lte(bookings.date, end))),
    // Clients uniques (par email)
    db
      .select({ n: sql<number>`count(distinct ${bookings.customerEmail})` })
      .from(bookings)
      .where(eq(bookings.companyId, cid)),
    // Achats de produits/consommables du mois (même période que le CA).
    // Montant par achat = priceCents * quantity (ex. 20€ x 3 = 60€ de charges).
    db
      .select({ total: sum(sql`${productPurchases.priceCents} * ${productPurchases.quantity}`) })
      .from(productPurchases)
      .where(
        and(
          eq(productPurchases.companyId, cid),
          gte(productPurchases.purchaseDate, start),
          lte(productPurchases.purchaseDate, end),
        ),
      ),
    // ENCAISSÉ : paiements réellement encaissés du tenant, retenus si leur date
    // d'encaissement (paidAt) OU de remboursement (refundedAt) tombe dans le
    // mois. Scopé companyId (isolation) + statuts réellement payés. Le calcul
    // précis (anti double comptage, dates, exclusion frais) est délégué au
    // helper PUR `computeMonthlyFinancials`.
    db
      .select({
        grossAmountCents: payments.grossAmountCents,
        refundedAmountCents: payments.refundedAmountCents,
        status: payments.status,
        paidAt: payments.paidAt,
        refundedAt: payments.refundedAt,
      })
      .from(payments)
      .where(
        and(
          eq(payments.companyId, cid),
          inArray(payments.status, [...COLLECTED_STATUSES]),
          or(
            sql`${payments.paidAt}::date >= ${start} and ${payments.paidAt}::date <= ${end}`,
            sql`${payments.refundedAt}::date >= ${start} and ${payments.refundedAt}::date <= ${end}`,
          ),
        ),
      ),
  ])

  const monthRevenueCents = Number(monthRevenue[0]?.total ?? 0)
  const monthProductsCents = Number(monthProducts[0]?.total ?? 0)

  // Indicateurs financiers centralisés dans un helper PUR et typé.
  const financials = computeMonthlyFinancials({
    invoicedRevenueCents: monthRevenueCents,
    productCostsCents: monthProductsCents,
    payments: monthPayments as PaymentRow[],
    start,
    end,
  })

  return {
    upcomingCount: upcoming[0]?.n ?? 0,
    pendingCount: pending[0]?.n ?? 0,
    // `monthRevenueCents` = CA FACTURÉ (factures payées − avoirs). Nom de champ
    // conservé pour compat (marketing/preview) ; le libellé UI devient
    // « CA facturé ce mois ». Alias explicite ajouté ci-dessous.
    monthRevenueCents,
    invoicedRevenueCents: financials.invoicedRevenueCents,
    // ENCAISSÉ ce mois (paiements réels, par paidAt, brut de frais Stripe),
    // net des remboursements réellement exécutés (par refundedAt).
    collectedGrossCents: financials.collectedGrossCents,
    refundedCents: financials.refundedCents,
    collectedNetCents: financials.collectedNetCents,
    // Frais de paiement : source fiable à venir → null (jamais 0 artificiel).
    paymentFeesCents: financials.paymentFeesCents,
    monthBookingsCount: monthCount[0]?.n ?? 0,
    totalClients: Number(totalClients[0]?.n ?? 0),
    // Charges produits/consommables + résultat estimé (CA facturé − achats). Ne
    // modifie pas le calcul du CA lui-même, basé sur les factures payées.
    monthProductsCents,
    monthResultCents: monthRevenueCents - monthProductsCents,
  }
}

/**
 * Compteur OPÉRATIONNEL : réservations en attente d'acompte.
 *
 * Isolé de `getDashboardStats` car il alimente une ALERTE d'action (bloc « À
 * surveiller ») et non une statistique métier premium : il doit rester
 * disponible même quand la feature `business_stats` n'est pas incluse. Scopé par
 * companyId (isolation multi-tenant), requête paramétrée Drizzle.
 */
export async function getPendingDepositCount(companyId?: number): Promise<number> {
  const cid = companyId ?? (await requireAdminCompanyId())
  const [row] = await db
    .select({ n: count() })
    .from(bookings)
  .where(and(eq(bookings.companyId, cid), eq(bookings.status, "pending_deposit")))
  return row?.n ?? 0
  }

  /**
   * Nombre TOTAL de réservations (tous statuts) de l'entreprise. Léger (COUNT),
   * utilisé par l'onboarding pour cocher « parcours de réservation testé ».
   */
  export async function getBookingCount(companyId?: number): Promise<number> {
  const cid = companyId ?? (await requireAdminCompanyId())
  const [row] = await db
  .select({ n: count() })
  .from(bookings)
  .where(eq(bookings.companyId, cid))
  return row?.n ?? 0
  }

  /** Prochaines réservations (pour l'aperçu du tableau de bord). */
export async function getUpcomingBookings(limit = 6, companyId?: number) {
  const cid = companyId ?? (await requireAdminCompanyId())
  const today = todayISO()
  return db
    .select()
    .from(bookings)
    .where(and(eq(bookings.companyId, cid), gte(bookings.date, today)))
    .orderBy(bookings.date, bookings.startTime)
    .limit(limit)
}

/** Prochain rendez-vous enrichi (prestations + véhicules), multi-items compatible. */
export type UpcomingBookingDetailed = {
  id: number
  reference: string
  customerName: string
  date: string
  startTime: string
  status: string
  totalCents: number
  /** Adresse d'intervention (LOT D : bouton itinéraire dans le cockpit). */
  address: string
  /** Téléphone client (LOT D : clic-pour-appeler). */
  customerPhone: string | null
  /** Prestations distinctes (snapshot serviceName), toutes lignes confondues. */
  services: string[]
  /** Véhicules distincts (marque/modèle si renseignés), ordre d'apparition. */
  vehicles: string[]
}

/**
 * Prochains rendez-vous pour le cockpit : à partir d'aujourd'hui, confirmés ou
 * en attente d'acompte, avec la liste des prestations et des véhicules.
 * Une réservation = 1 rendez-vous, mais N lignes (véhicules × prestations) :
 * on ne suppose JAMAIS une seule prestation. Deux requêtes seulement.
 */
export async function getUpcomingBookingsDetailed(
  limit = 5,
  companyId?: number,
): Promise<UpcomingBookingDetailed[]> {
  const cid = companyId ?? (await requireAdminCompanyId())
  const today = todayISO()
  const rows = await db
    .select({
      id: bookings.id,
      reference: bookings.reference,
      customerName: bookings.customerName,
      date: bookings.date,
      startTime: bookings.startTime,
      status: bookings.status,
      totalCents: bookings.totalCents,
      address: bookings.address,
      customerPhone: bookings.customerPhone,
    })
    .from(bookings)
    .where(
      and(
        eq(bookings.companyId, cid),
        gte(bookings.date, today),
        inArray(bookings.status, ["confirmed", "pending_deposit"]),
      ),
    )
    .orderBy(bookings.date, bookings.startTime)
    .limit(limit)

  return withServicesAndVehicles(rows)
}

type BookingSummaryRow = Omit<UpcomingBookingDetailed, "services" | "vehicles">

const bookingSummaryColumns = {
  id: bookings.id,
  reference: bookings.reference,
  customerName: bookings.customerName,
  date: bookings.date,
  startTime: bookings.startTime,
  status: bookings.status,
  totalCents: bookings.totalCents,
  address: bookings.address,
  customerPhone: bookings.customerPhone,
}

/** L77 : statuts comptés dans « Aujourd'hui » (les annulés sont exclus). */
export const TODAY_BOOKING_STATUSES = ["confirmed", "pending_deposit", "completed"] as const

/** Date du jour (AAAA-MM-JJ) dans le fuseau de l'entreprise. */
export function todayInTimezone(timezone: string | null | undefined, now = new Date()): string {
  try {
    return now.toLocaleDateString("en-CA", { timeZone: timezone || "Europe/Paris" })
  } catch {
    // Fuseau stocké invalide : on ne casse jamais l'accueil.
    return now.toLocaleDateString("en-CA", { timeZone: "Europe/Paris" })
  }
}

/** Plafond défensif de la liste « Aujourd'hui ». */
export const TODAY_BOOKINGS_MAX = 100

/** Total prévu du jour, en centimes : les rendez-vous annulés ne comptent jamais. */
/**
 * Date d'une visite telle que la maquette : « aujourd'hui », « hier », sinon
 * « lun. 23 nov. » (année ajoutée seulement si elle diffère). Dates AAAA-MM-JJ.
 */
export function visitDateLabel(date: string, todayYmd: string): string {
  const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`)
  const daysAgo = Math.round((day(todayYmd).getTime() - day(date).getTime()) / 86_400_000)
  if (daysAgo === 0) return "aujourd'hui"
  if (daysAgo === 1) return "hier"
  return new Intl.DateTimeFormat("fr-FR", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: date.slice(0, 4) === todayYmd.slice(0, 4) ? undefined : "numeric",
    timeZone: "UTC",
  }).format(day(date))
}

/**
 * Message de « Prochains rendez-vous » quand la liste est vide : « premiers
 * rendez-vous » seulement si rien aujourd'hui et aucune visite passée.
 */
export function noLaterBookingsText(todayCount: number, visitCount: number): { title: string; hint?: string } {
  if (todayCount > 0 || visitCount > 0) return { title: "Aucun rendez-vous les jours suivants." }
  return {
    title: "Aucun rendez-vous à venir.",
    hint: "Partagez votre lien de réservation pour recevoir vos premiers rendez-vous.",
  }
}

export function todayTotalCents(list: { status: string; totalCents: number }[]): number {
  return list
    .filter((b) => (TODAY_BOOKING_STATUSES as readonly string[]).includes(b.status))
    .reduce((acc, b) => acc + (Number.isFinite(b.totalCents) ? b.totalCents : 0), 0)
}

/**
 * L77 — Rendez-vous du jour (fuseau de l'entreprise), tous ceux non annulés,
 * triés par heure. `companyId` résolu côté serveur par l'appelant.
 */
export async function getTodayBookings(
  companyId: number,
  timezone?: string | null,
): Promise<UpcomingBookingDetailed[]> {
  const today = todayInTimezone(timezone)
  const rows = await db
    .select(bookingSummaryColumns)
    .from(bookings)
    .where(
      and(
        eq(bookings.companyId, companyId),
        eq(bookings.date, today),
        inArray(bookings.status, [...TODAY_BOOKING_STATUSES]),
      ),
    )
    .orderBy(bookings.startTime)
    .limit(TODAY_BOOKINGS_MAX)
  return withServicesAndVehicles(rows)
}

/**
 * L77 — Prochains rendez-vous : jours SUIVANTS seulement (fuseau de l'entreprise),
 * pour que la liste reste remplie même quand le jour est chargé.
 */
export async function getLaterBookings(
  companyId: number,
  timezone?: string | null,
  limit = 5,
): Promise<UpcomingBookingDetailed[]> {
  const today = todayInTimezone(timezone)
  const rows = await db
    .select(bookingSummaryColumns)
    .from(bookings)
    .where(
      and(
        eq(bookings.companyId, companyId),
        gt(bookings.date, today),
        inArray(bookings.status, ["confirmed", "pending_deposit"]),
      ),
    )
    .orderBy(bookings.date, bookings.startTime)
    .limit(limit)
  return withServicesAndVehicles(rows)
}

/** L77 — Dernières visites : 5 derniers rendez-vous terminés de l'entreprise. */
export async function getRecentVisits(companyId: number, limit = 5): Promise<UpcomingBookingDetailed[]> {
  const rows = await db
    .select(bookingSummaryColumns)
    .from(bookings)
    .where(and(eq(bookings.companyId, companyId), eq(bookings.status, "completed")))
    .orderBy(desc(bookings.date), desc(bookings.startTime))
    .limit(limit)
  return withServicesAndVehicles(rows)
}

/** Ajoute prestations et véhicules distincts (lignes des seules réservations reçues). */
async function withServicesAndVehicles(rows: BookingSummaryRow[]): Promise<UpcomingBookingDetailed[]> {
  if (rows.length === 0) return []

  const ids = rows.map((r) => r.id)
  // Lignes (bookingItems) des seules réservations affichées — snapshots inclus.
  const items = await db
    .select({
      bookingId: bookingItems.bookingId,
      serviceName: bookingItems.serviceName,
      vehicleBrand: bookingItems.vehicleBrand,
      vehicleModel: bookingItems.vehicleModel,
      vehicleTypeName: bookingItems.vehicleTypeName,
    })
    .from(bookingItems)
    .where(inArray(bookingItems.bookingId, ids))

  const itemsByBooking = new Map<number, typeof items>()
  for (const it of items) {
    const list = itemsByBooking.get(it.bookingId) ?? []
    list.push(it)
    itemsByBooking.set(it.bookingId, list)
  }

  return rows.map((r) => {
    const list = itemsByBooking.get(r.id) ?? []
    const services = Array.from(new Set(list.map((i) => i.serviceName).filter(Boolean))) as string[]
    const vehicles = Array.from(
      new Set(
        list
          .map((i) => [i.vehicleBrand, i.vehicleModel].filter(Boolean).join(" ").trim() || i.vehicleTypeName || "")
          .filter(Boolean),
      ),
    ) as string[]
    return { ...r, services, vehicles }
  })
}

/**
 * Aperçu de la semaine pour le cockpit : pour chaque jour, l'état issu du MÊME
 * moteur de disponibilité que le tunnel de réservation (horaires, congés,
 * blocages horaires, capacité) + les réservations du jour. Aucune règle de
 * planning dupliquée : on interroge `getAvailability`.
 */
export type DashboardWeekDay = {
  date: string
  /** "closed" | "time_off" | "full" | "past" | "open" | "partial" */
  state: "closed" | "time_off" | "full" | "past" | "open" | "partial"
  bookingsCount: number
  /** Réservations du jour (résumé léger). */
  bookings: { id: number; startTime: string; customerName: string; status: string }[]
}

export async function getDashboardWeek(companyId?: number): Promise<DashboardWeekDay[]> {
  const cid = companyId ?? (await requireAdminCompanyId())
  const { getAvailability } = await import("@/lib/booking/availability")

  // Lundi de la semaine courante (lundi = début).
  const now = new Date()
  const monday = new Date(now)
  monday.setHours(0, 0, 0, 0)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday)
    d.setDate(monday.getDate() + i)
    return iso(d)
  })

  const startDate = week[0]
  const endDate = week[6]

  const dayBookings = await db
    .select({
      id: bookings.id,
      date: bookings.date,
      startTime: bookings.startTime,
      customerName: bookings.customerName,
      status: bookings.status,
    })
    .from(bookings)
    .where(
      and(
        eq(bookings.companyId, cid),
        gte(bookings.date, startDate),
        lte(bookings.date, endDate),
        inArray(bookings.status, ["confirmed", "pending_deposit", "completed"]),
      ),
    )
    .orderBy(bookings.date, bookings.startTime)

  const bookingsByDate = new Map<string, typeof dayBookings>()
  for (const b of dayBookings) {
    const key = b.date.slice(0, 10)
    const list = bookingsByDate.get(key) ?? []
    list.push(b)
    bookingsByDate.set(key, list)
  }

  // État de chaque jour via le moteur partagé. Durée sonde = 60 min (juste pour
  // savoir s'il reste au moins un créneau ; la vraie dispo dépend des durées).
  const results = await Promise.all(
    week.map(async (date) => {
      const list = (bookingsByDate.get(date) ?? []).map((b) => ({
        id: b.id,
        startTime: b.startTime,
        customerName: b.customerName,
        status: b.status,
      }))
      const avail = await getAvailability(date, 60, 1)
      let state: DashboardWeekDay["state"]
      if (avail.reason === "closed") state = "closed"
      else if (avail.reason === "time_off") state = "time_off"
      else if (avail.reason === "past") state = "past"
      else if (avail.reason === "full") state = "full"
      else state = list.length > 0 ? "partial" : "open"
      return { date, state, bookingsCount: list.length, bookings: list }
    }),
  )
  return results
}

/**
 * Répartition du CA par mois (graphique) — sur la même base que le tableau de
 * bord : total des FACTURES PAYÉES, groupé par mois de prestation (sinon
 * émission). Cohérent avec getDashboardStats.
 */
export async function getRevenueByMonth(companyId?: number) {
  const cid = companyId ?? (await requireAdminCompanyId())
  // Même affectation de date que le tableau de bord : avoir => mois d'émission,
  // facture => mois de prestation (sinon émission/création).
  const monthExpr = sql<string>`to_char(${revenuePeriodDateExpr}, 'YYYY-MM')`
  const rows = await db
    .select({
      month: monthExpr,
      total: netRevenueSumExpr,
    })
    .from(invoices)
    .where(
      and(eq(invoices.companyId, cid), revenueDocumentFilter(cid), excludeCancelledOrDeletedBooking(cid)),
    )
    .groupBy(monthExpr)
    .orderBy(monthExpr)
  return rows.map((r) => ({ month: r.month, totalCents: Number(r.total ?? 0) }))
}

/**
 * Réservations d'une plage de dates (pour le calendrier), avec le nombre de
 * véhicules par réservation.
 */
/**
 * L94 — `staff` (mode équipe seulement, décidé par le SERVEUR) : ajoute `staffId` à chaque rendez-vous.
 * `{ staffId }` ne garde que ceux de ce collaborateur ; `"none"` n'en garde aucun (Collaborateur sans profil).
 * Sans `staff` : requête et résultat strictement inchangés.
 */
export type StaffScope = { staffId: number | null } | "none"

export async function getBookingsBetween(startDate: string, endDate: string, companyId?: number, staff?: StaffScope) {
  if (staff === "none") return []
  const cid = companyId ?? (await requireAdminCompanyId())
  const rows = await db
    .select({
      id: bookings.id,
      reference: bookings.reference,
      customerName: bookings.customerName,
      date: bookings.date,
      startTime: bookings.startTime,
      endTime: bookings.endTime,
      status: bookings.status,
      totalCents: bookings.totalCents,
      totalDurationMin: bookings.totalDurationMin,
    })
    .from(bookings)
    .where(and(eq(bookings.companyId, cid), gte(bookings.date, startDate), lte(bookings.date, endDate)))
    .orderBy(bookings.date, bookings.startTime)

  if (rows.length === 0) return []

  // Nombre de véhicules (lignes) par réservation, en une seule requête groupée.
  const ids = rows.map((r) => r.id)
  const counts = await db
    .select({ bookingId: bookingItems.bookingId, n: count() })
    .from(bookingItems)
    .where(inArray(bookingItems.bookingId, ids))
    .groupBy(bookingItems.bookingId)

  const countMap = new Map(counts.map((c) => [c.bookingId, Number(c.n)]))
  const withVehicles = rows.map((r) => ({ ...r, vehicles: countMap.get(r.id) ?? 1 }))
  if (!staff) return withVehicles as Array<(typeof withVehicles)[number] & { staffId?: number | null }>

  const assigned = await db
    .select({ bookingId: bookingStaff.bookingId, staffId: bookingStaff.staffId })
    .from(bookingStaff)
    .where(and(eq(bookingStaff.companyId, cid), inArray(bookingStaff.bookingId, ids)))
  const staffOf = new Map(assigned.map((a) => [a.bookingId, a.staffId]))
  const all = withVehicles.map((r) => ({ ...r, staffId: staffOf.get(r.id) ?? (null as number | null) }))
  // Sans attribution (antérieur au mode équipe) : visible du gérant seulement (staff.staffId === null = tous).
  return staff.staffId == null ? all : all.filter((r) => r.staffId === staff.staffId)
}

/** Toutes les réservations (liste admin), triées par date de création. */
export async function getAllBookings(companyId?: number) {
  const cid = companyId ?? (await requireAdminCompanyId())
  return db
    .select()
    .from(bookings)
    .where(eq(bookings.companyId, cid))
    .orderBy(desc(bookings.createdAt))
}

/** Détail complet d'une réservation (avec lignes + options), scopé entreprise. */
export async function getBookingDetail(id: number, companyId?: number) {
  const cid = companyId ?? (await requireAdminCompanyId())
  const rows = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.id, id), eq(bookings.companyId, cid)))
    .limit(1)
  if (!rows.length) return null
  const items = await db.select().from(bookingItems).where(eq(bookingItems.bookingId, id))
  const itemIds = items.map((i) => i.id)
  const options = itemIds.length
    ? await db
        .select()
        .from(bookingItemOptions)
        .where(inArray(bookingItemOptions.bookingItemId, itemIds))
    : []
  const itemsWithOptions = items.map((it) => ({
    ...it,
    options: options.filter((o) => o.bookingItemId === it.id),
  }))
  return { booking: rows[0], items: itemsWithOptions }
}

/**
 * Clients agrégés par email : nombre de réservations, « Montant réservé » et
 * réservation représentative servant d'ancrage à la fiche virtuelle.
 *
 * « Montant réservé » = somme des réservations NON annulées et NON marquées
 * comme données de démonstration (jamais « CA » / « encaissé »). L'ancrage
 * (`anchorBookingId`) est un id de réservation du tenant courant, dont
 * l'appartenance est revérifiée côté serveur à l'ouverture de la fiche.
 */
export async function getClients(companyId?: number) {
  const cid = companyId ?? (await requireAdminCompanyId())
  const rows = await db
    .select({
      email: bookings.customerEmail,
      name: sql<string>`max(${bookings.customerName})`,
      phone: sql<string>`max(${bookings.customerPhone})`,
      bookingsCount: count(),
      reserved: sql<string>`coalesce(sum(case when ${bookings.status} <> 'cancelled' and ${bookings.isDemoData} = false then ${bookings.totalCents} else 0 end), 0)`,
      anchorBookingId: sql<number>`max(${bookings.id})`,
      lastDate: sql<string>`max(${bookings.date})`,
    })
    .from(bookings)
    .where(eq(bookings.companyId, cid))
    .groupBy(bookings.customerEmail)
    .orderBy(desc(sql`max(${bookings.date})`))
  return rows.map((r) => ({
    ...r,
    reservedCents: Number(r.reserved ?? 0),
    anchorBookingId: r.anchorBookingId != null ? Number(r.anchorBookingId) : null,
  }))
}

/**
 * L106 : véhicules et plaques de chaque réservation du tenant (recherche client).
 * Plaque lue via `to_jsonb` (colonne ajoutée par migration : jamais d'erreur si absente).
 */
async function getClientVehicles(companyId: number) {
  return db
    .select({
      email: bookings.customerEmail,
      phone: bookings.customerPhone,
      vehicle: sql<string>`concat_ws(' ', nullif(btrim(${bookingItems.vehicleBrand}), ''), nullif(btrim(${bookingItems.vehicleModel}), ''),
        nullif(btrim(to_jsonb(${sql.identifier("booking_items")})->>'vehiclePlate'), ''))`,
    })
    .from(bookingItems)
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .where(eq(bookings.companyId, companyId))
}

/** Client fusionné pour l'affichage : carnet d'adresses + agrégat réservations. */
export type MergedClient = {
  key: string
  /** id dans la table `clients` si le client a une fiche manuelle, sinon null. */
  clientId: number | null
  /** Réservation représentative (ancrage d'une fiche virtuelle), sinon null. */
  anchorBookingId: number | null
  name: string
  email: string | null
  phone: string | null
  address: string | null
  notes: string | null
  bookingsCount: number
  /** Montant réservé (réservations non annulées et hors données de démo). */
  reservedCents: number
  lastDate: string | null
  source: "manual" | "booking" | "both"
  /** L106 : véhicules (marque, modèle, plaque) vus dans ses réservations, pour la recherche. */
  vehicles: string[]
}

// Normalisations partagées (source unique de vérité dans le module CRM pur).
const normEmail = normalizeEmail
const normPhone = normalizePhone

/**
 * Liste des clients de l'entreprise : fiches créées manuellement (table
 * `clients`) FUSIONNÉES avec les clients agrégés des réservations.
 * Dédoublonnage prioritaire sur l'email, sinon sur le téléphone.
 */
export async function getMergedClients(companyId?: number): Promise<MergedClient[]> {
  const cid = companyId ?? (await requireAdminCompanyId())
  const [manual, aggregated, vehicleRows] = await Promise.all([
    db.select().from(clients).where(eq(clients.companyId, cid)).orderBy(desc(clients.createdAt)),
    getClients(cid),
    getClientVehicles(cid),
  ])

  const records: MergedClient[] = []
  const byEmail = new Map<string, MergedClient>()
  const byPhone = new Map<string, MergedClient>()

  const findExisting = (email: string | null, phone: string | null): MergedClient | null => {
    if (email && byEmail.has(email)) return byEmail.get(email)!
    if (phone && byPhone.has(phone)) return byPhone.get(phone)!
    return null
  }
  const indexRecord = (rec: MergedClient, email: string | null, phone: string | null): void => {
    if (email && !byEmail.has(email)) byEmail.set(email, rec)
    if (phone && !byPhone.has(phone)) byPhone.set(phone, rec)
  }

  // Fiches manuelles d'abord : source canonique des coordonnées (adresse/notes).
  for (const m of manual) {
    const email = normEmail(m.email)
    const phone = normPhone(m.phone)
    let rec = findExisting(email, phone)
    if (!rec) {
      rec = {
        key: `client-${m.id}`,
        clientId: m.id,
        anchorBookingId: null,
        name: m.name,
        email: m.email?.trim() || null,
        phone: m.phone?.trim() || null,
        address: m.address ?? null,
        notes: m.notes ?? null,
        bookingsCount: 0,
        reservedCents: 0,
        lastDate: null,
        source: "manual",
        vehicles: [],
      }
      records.push(rec)
    } else {
      rec.clientId = rec.clientId ?? m.id
      rec.email = rec.email ?? (m.email?.trim() || null)
      rec.phone = rec.phone ?? (m.phone?.trim() || null)
      rec.address = rec.address ?? (m.address ?? null)
      rec.notes = rec.notes ?? (m.notes ?? null)
      rec.source = rec.source === "booking" ? "both" : rec.source
    }
    indexRecord(rec, email, phone)
  }

  // Agrégats des réservations : ajoutent les statistiques (nb résas, total, date).
  for (const a of aggregated) {
    const email = normEmail(a.email)
    const phone = normPhone(a.phone)
    let rec = findExisting(email, phone)
    if (!rec) {
      rec = {
        key: email ? `email-${email}` : phone ? `phone-${phone}` : `booking-${a.email}`,
        clientId: null,
        anchorBookingId: a.anchorBookingId,
        name: a.name,
        email: a.email?.trim() || null,
        phone: a.phone?.trim() || null,
        address: null,
        notes: null,
        bookingsCount: a.bookingsCount,
        reservedCents: a.reservedCents,
        lastDate: a.lastDate ?? null,
        source: "booking",
        vehicles: [],
      }
      records.push(rec)
    } else {
      rec.name = rec.name || a.name
      rec.email = rec.email ?? (a.email?.trim() || null)
      rec.phone = rec.phone ?? (a.phone?.trim() || null)
      rec.anchorBookingId = rec.anchorBookingId ?? a.anchorBookingId
      rec.bookingsCount += a.bookingsCount
      rec.reservedCents += a.reservedCents
      if (a.lastDate && (!rec.lastDate || a.lastDate > rec.lastDate)) rec.lastDate = a.lastDate
      rec.source = rec.source === "manual" ? "both" : rec.source
    }
    indexRecord(rec, email, phone)
  }

  // Véhicules rattachés réservation par réservation : les réservations sans e-mail,
  // agrégées ensemble ci-dessus, sont départagées par leur téléphone.
  for (const v of vehicleRows) {
    const rec = findExisting(normEmail(v.email), normPhone(v.phone))
    if (rec && v.vehicle && !rec.vehicles.includes(v.vehicle)) rec.vehicles.push(v.vehicle)
  }

  records.sort((a, b) => {
    const la = a.lastDate ?? ""
    const lb = b.lastDate ?? ""
    if (la !== lb) return lb.localeCompare(la)
    return a.name.localeCompare(b.name)
  })
  return records
}

/** Achats de produits/consommables de l'entreprise, du plus récent au plus ancien. */
export async function getProductPurchases(companyId?: number) {
  const cid = companyId ?? (await requireAdminCompanyId())
  return db
    .select()
    .from(productPurchases)
    .where(eq(productPurchases.companyId, cid))
    .orderBy(desc(productPurchases.purchaseDate), desc(productPurchases.id))
}
