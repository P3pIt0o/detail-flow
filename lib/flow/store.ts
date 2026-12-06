/**
 * L131 — accès base de Flow (suivi des consommables, quota d'itinéraire).
 * Toute requête filtre par `companyId`, résolu côté serveur par l'appelant.
 * Lectures tolérantes : migration absente → liste vide / null, jamais d'erreur.
 */
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm"
import { boolean, date, doublePrecision, integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core"
import { db } from "@/lib/db"
import { bookingItems, bookings, flowProductUsages, flowRouteDays, services, settings } from "@/lib/db/schema"
import { canUseFeature } from "@/lib/licensing/enforce"
import { costPerJobCents, isLow, learnUsagePerJob, pureMlPerJob, remainingJobs, type ParsedTracking } from "./products"
import { directionsUrl, orderStops, planDayRoute, stopsKey, type DayRoute, type FetchLike, type Point } from "./tour"

/**
 * Même table physique "products" que `productPurchases` (schema.ts), avec les colonnes
 * de suivi (scripts/flow-produits-migration.sql). Hors du schéma : `productPurchases`
 * reste inchangée, l'onglet Produits fonctionne même sans la migration.
 */
export const flowProducts = pgTable("products", {
  id: serial("id").primaryKey(),
  companyId: integer("companyId").notNull(),
  name: text("name").notNull(),
  priceCents: integer("priceCents").notNull().default(0),
  purchaseDate: date("purchaseDate").notNull(),
  quantity: integer("quantity").notNull().default(1),
  note: text("note"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  containerMl: integer("containerMl"),
  isConcentrate: boolean("isConcentrate").notNull().default(false),
  dilutionParts: integer("dilutionParts"),
  usagePerJobMl: integer("usagePerJobMl"),
  // Décimal : un décompte 1:100 retire moins d'un ml de produit pur.
  stockMl: doublePrecision("stockMl"),
  alertJobs: integer("alertJobs").notNull().default(10),
  serviceIds: jsonb("serviceIds").$type<number[] | null>(),
  jobsSincePurchase: integer("jobsSincePurchase").notNull().default(0),
})

/** Feature de formule qui porte le suivi des consommables (existante). */
export const PRODUCTS_FEATURE = "expense_management" as const

export type TrackedProduct = {
  id: number
  name: string
  priceCents: number
  quantity: number
  purchaseDate: string
  containerMl: number
  isConcentrate: boolean
  dilutionParts: number | null
  usagePerJobMl: number
  stockMl: number
  alertJobs: number
  serviceIds: number[] | null
  jobsSincePurchase: number
  remainingJobs: number
  costPerJobCents: number | null
  low: boolean
}

type Row = typeof flowProducts.$inferSelect

function toTracked(r: Row): TrackedProduct {
  const t = {
    containerMl: r.containerMl ?? 0,
    isConcentrate: r.isConcentrate,
    dilutionParts: r.dilutionParts,
    usagePerJobMl: r.usagePerJobMl ?? 0,
    stockMl: Math.max(0, r.stockMl ?? 0),
    alertJobs: r.alertJobs,
  }
  return {
    id: r.id,
    name: r.name,
    priceCents: r.priceCents,
    quantity: r.quantity,
    purchaseDate: r.purchaseDate,
    ...t,
    serviceIds: Array.isArray(r.serviceIds) && r.serviceIds.length ? r.serviceIds : null,
    jobsSincePurchase: r.jobsSincePurchase,
    remainingJobs: remainingJobs(t),
    costPerJobCents: costPerJobCents(r.priceCents, t),
    low: isLow(t),
  }
}

/** Produits suivis du tenant (ligne d'achat portant le suivi), par nom. */
export async function listTrackedProducts(companyId: number, exec = db): Promise<TrackedProduct[]> {
  try {
    const rows = await exec
      .select()
      .from(flowProducts)
      .where(and(eq(flowProducts.companyId, companyId), isNotNull(flowProducts.containerMl)))
      .orderBy(flowProducts.name, desc(flowProducts.id))
    return rows.map(toTracked)
  } catch {
    return []
  }
}

async function findTracked(companyId: number, productId: number, exec = db): Promise<Row | null> {
  const [row] = await exec
    .select()
    .from(flowProducts)
    .where(and(eq(flowProducts.id, productId), eq(flowProducts.companyId, companyId), isNotNull(flowProducts.containerMl)))
    .limit(1)
  return row ?? null
}

/** Ne garde que les prestations qui appartiennent au tenant (IDs venus du navigateur). */
export async function ownServiceIds(companyId: number, ids: number[], exec = db): Promise<number[]> {
  if (!ids.length) return []
  const rows = await exec
    .select({ id: services.id })
    .from(services)
    .where(and(eq(services.companyId, companyId), inArray(services.id, ids)))
  const own = new Set(rows.map((r) => r.id))
  return ids.filter((id) => own.has(id))
}

export type PurchaseInput = { name: string; priceCents: number; purchaseDate: string; quantity: number }

/** Nouveau produit suivi = nouvelle ligne d'achat (comptée dans les dépenses comme aujourd'hui). */
export async function createTrackedProduct(companyId: number, purchase: PurchaseInput, t: ParsedTracking, exec = db) {
  const serviceIds = await ownServiceIds(companyId, t.serviceIds, exec)
  await exec.insert(flowProducts).values({
    companyId,
    ...purchase,
    containerMl: t.containerMl,
    isConcentrate: t.isConcentrate,
    dilutionParts: t.dilutionParts,
    usagePerJobMl: t.usagePerJobMl,
    alertJobs: t.alertJobs,
    serviceIds: serviceIds.length ? serviceIds : null,
    stockMl: t.containerMl * purchase.quantity,
    jobsSincePurchase: 0,
  })
}

/** Modifie le réglage d'un produit suivi du tenant. false si introuvable pour ce tenant. */
export async function updateTracking(companyId: number, productId: number, name: string, t: ParsedTracking, exec = db): Promise<boolean> {
  const serviceIds = await ownServiceIds(companyId, t.serviceIds, exec)
  const rows = await exec
    .update(flowProducts)
    .set({
      name,
      containerMl: t.containerMl,
      isConcentrate: t.isConcentrate,
      dilutionParts: t.dilutionParts,
      usagePerJobMl: t.usagePerJobMl,
      alertJobs: t.alertJobs,
      serviceIds: serviceIds.length ? serviceIds : null,
    })
    .where(and(eq(flowProducts.id, productId), eq(flowProducts.companyId, companyId), isNotNull(flowProducts.containerMl)))
    .returning({ id: flowProducts.id })
  return rows.length > 0
}

/**
 * « J'en ai racheté » : nouvelle ligne d'achat qui reprend le suivi (et le reste si
 * l'ancien bidon n'est pas fini), l'ancienne ligne cesse d'être suivie. Si l'ancien
 * bidon est fini, la quantité par prestation est réajustée (apprentissage).
 */
export async function rebuyProduct(
  companyId: number,
  productId: number,
  purchase: Omit<PurchaseInput, "name">,
  finished: boolean,
  exec = db,
): Promise<boolean> {
  return exec.transaction(async (tx) => {
    const [old] = await tx
      .select()
      .from(flowProducts)
      .where(and(eq(flowProducts.id, productId), eq(flowProducts.companyId, companyId), isNotNull(flowProducts.containerMl)))
      .for("update")
      .limit(1)
    if (!old || !old.containerMl || !old.usagePerJobMl) return false
    const prev = { isConcentrate: old.isConcentrate, dilutionParts: old.dilutionParts, usagePerJobMl: old.usagePerJobMl, stockMl: Math.max(0, old.stockMl ?? 0) }
    const usagePerJobMl = finished ? learnUsagePerJob({ ...prev, jobsSincePurchase: old.jobsSincePurchase }) : old.usagePerJobMl
    await tx
      .update(flowProducts)
      .set({ containerMl: null })
      .where(and(eq(flowProducts.id, old.id), eq(flowProducts.companyId, companyId)))
    await tx.insert(flowProducts).values({
      companyId,
      name: old.name,
      note: old.note,
      ...purchase,
      containerMl: old.containerMl,
      isConcentrate: old.isConcentrate,
      dilutionParts: old.dilutionParts,
      usagePerJobMl,
      alertJobs: old.alertJobs,
      serviceIds: old.serviceIds,
      stockMl: (finished ? 0 : prev.stockMl) + old.containerMl * purchase.quantity,
      jobsSincePurchase: 0,
    })
    return true
  })
}

/**
 * Décompte d'une prestation terminée. Une prestation = un élément de réservation (booking_item) ;
 * un produit sans prestation liée sert à toutes. Registre (produit, réservation)
 * unique : jamais de double décompte. Non bloquant : toute erreur est avalée.
 */
export async function consumeForCompletedBooking(companyId: number, bookingId: number, exec = db): Promise<void> {
  try {
    if (!(await canUseFeature(companyId, PRODUCTS_FEATURE))) return
    const [booking] = await exec
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.id, bookingId),
          eq(bookings.companyId, companyId),
          eq(bookings.status, "completed"),
          eq(bookings.isDemoData, false),
        ),
      )
      .limit(1)
    if (!booking) return
    const items = await exec.select({ serviceId: bookingItems.serviceId }).from(bookingItems).where(eq(bookingItems.bookingId, booking.id))
    if (!items.length) return
    const products = await exec
      .select()
      .from(flowProducts)
      .where(and(eq(flowProducts.companyId, companyId), isNotNull(flowProducts.containerMl)))
    for (const p of products) {
      const linked = Array.isArray(p.serviceIds) && p.serviceIds.length ? new Set(p.serviceIds) : null
      const jobs = linked ? items.filter((i) => i.serviceId != null && linked.has(i.serviceId)).length : items.length
      const perJob = pureMlPerJob({ isConcentrate: p.isConcentrate, dilutionParts: p.dilutionParts, usagePerJobMl: p.usagePerJobMl ?? 0 })
      if (!jobs || !(perJob > 0)) continue
      const usedMl = perJob * jobs
      await exec.transaction(async (tx) => {
        const inserted = await tx
          .insert(flowProductUsages)
          .values({ companyId, productId: p.id, bookingId: booking.id, jobs, usedMl })
          .onConflictDoNothing()
          .returning({ id: flowProductUsages.id })
        if (!inserted.length) return
        const updated = await tx
          .update(flowProducts)
          .set({
            stockMl: sql`GREATEST(0, COALESCE(${flowProducts.stockMl}, 0) - ${usedMl})`,
            jobsSincePurchase: sql`${flowProducts.jobsSincePurchase} + ${jobs}`,
          })
          .where(and(eq(flowProducts.id, p.id), eq(flowProducts.companyId, companyId), isNotNull(flowProducts.containerMl)))
          .returning({ id: flowProducts.id })
        // Ligne plus suivie (rachat simultané) : on annule l'entrée du registre plutôt que de perdre le décompte en silence.
        if (!updated.length) tx.rollback()
      }).catch(() => {})
    }
  } catch (err) {
    console.error("[flow] décompte produits ignoré", err)
  }
}

/**
 * Réserve atomiquement une place d'appel d'itinéraire pour (entreprise, jour).
 * true seulement si la place est prise ; l'appel est fait APRÈS (un échec compte).
 */
export async function reserveRouteCall(companyId: number, day: string, max: number, exec = db): Promise<boolean> {
  if (!(max > 0)) return false
  try {
    const rows = await exec
      .insert(flowRouteDays)
      .values({ companyId, day, calls: 1 })
      .onConflictDoUpdate({
        target: [flowRouteDays.companyId, flowRouteDays.day],
        set: { calls: sql`${flowRouteDays.calls} + 1`, updatedAt: new Date() },
        setWhere: sql`${flowRouteDays.calls} < ${max}`,
      })
      .returning({ id: flowRouteDays.id })
    return rows.length > 0
  } catch {
    return false
  }
}

export async function getSavedRoute(companyId: number, day: string, exec = db): Promise<{ stopsKey: string | null; result: unknown } | null> {
  try {
    const [row] = await exec
      .select({ stopsKey: flowRouteDays.stopsKey, result: flowRouteDays.result })
      .from(flowRouteDays)
      .where(and(eq(flowRouteDays.companyId, companyId), eq(flowRouteDays.day, day)))
      .limit(1)
    return row ?? null
  } catch {
    return null
  }
}

export async function saveRoute(companyId: number, day: string, key: string, result: unknown, exec = db): Promise<void> {
  try {
    await exec
      .update(flowRouteDays)
      .set({ stopsKey: key, result, updatedAt: new Date() })
      .where(and(eq(flowRouteDays.companyId, companyId), eq(flowRouteDays.day, day)))
  } catch {
    // Non bloquant : le prochain affichage repliera en local.
  }
}

const ROUTE_STATUSES = ["confirmed", "pending_deposit"]

const num = (v: string | null) => (v == null ? Number.NaN : Number.parseFloat(v))

/** Rendez-vous géolocalisés du jour (confirmés ou en attente d'acompte), tenant uniquement. */
async function dayStops(companyId: number, day: string, exec = db) {
  const rows = await exec
    .select({ id: bookings.id, name: bookings.customerName, time: bookings.startTime, lat: bookings.addressLat, lng: bookings.addressLng })
    .from(bookings)
    .where(
      and(
        eq(bookings.companyId, companyId),
        eq(bookings.date, day),
        inArray(bookings.status, ROUTE_STATUSES),
        eq(bookings.isDemoData, false),
        isNotNull(bookings.addressLat),
        isNotNull(bookings.addressLng),
      ),
    )
  return rows
    .map((r) => ({ id: r.id, name: r.name, time: r.time, lat: num(r.lat), lng: num(r.lng) }))
    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng))
}

/** Heures et positions des rendez-vous du jour (lecture publique : rien de tout ça n'est renvoyé au navigateur). */
export async function sameDayPoints(companyId: number, day: string, exec = db): Promise<(Point & { time: string })[]> {
  try {
    return (await dayStops(companyId, day, exec)).map(({ lat, lng, time }) => ({ lat, lng, time }))
  } catch {
    return []
  }
}

export type DayBrief = {
  tour: {
    stops: { id: number; name: string; time: string }[]
    minutes: number
    approximate: boolean
    differsFromSchedule: boolean
    url: string
  } | null
  lowProducts: { name: string; remainingJobs: number }[]
  /** L142 — alertes de suivi des produits des 3 derniers jours (économie, rupture). */
  alerts?: { id: number; kind: string; message: string }[]
  invite: boolean
}

const INVITE_DAYS = 7

/**
 * Point du jour Flow : tournée (dès 2 arrêts géolocalisés), produits sous le seuil,
 * invitation à saisir ses produits la première semaine. Ne lève jamais.
 */
export async function loadDayBrief(
  companyId: number,
  o: { day: string; companyCreatedAt: Date | null; canProducts: boolean; now?: Date; fetchImpl?: FetchLike },
  exec = db,
): Promise<DayBrief> {
  const products = o.canProducts ? await listTrackedProducts(companyId, exec) : []
  const ageDays = o.companyCreatedAt ? ((o.now ?? new Date()).getTime() - o.companyCreatedAt.getTime()) / 86_400_000 : Infinity
  const brief: DayBrief = {
    tour: null,
    lowProducts: products.filter((p) => p.low).map((p) => ({ name: p.name, remainingJobs: p.remainingJobs })),
    invite: o.canProducts && products.length === 0 && ageDays <= INVITE_DAYS,
  }
  if (o.canProducts) {
    // Import dynamique : conso-store dépend de ce fichier. null = migration L142 absente : comportement L131.
    const conso = await (await import("./conso-store")).refreshProductAlerts(companyId, o.now ?? new Date(), exec)
    if (conso) {
      brief.alerts = conso.alerts
      // Suivi activé : la rupture est dans les alertes (3 jours) ; le rappel L131 reste pour les autres produits bas.
      if (conso.enabled) {
        const { productKey } = await import("./conso")
        const alerted = new Set(conso.stockKeys)
        brief.lowProducts = products.filter((p) => p.low && !alerted.has(productKey(p.name))).map((p) => ({ name: p.name, remainingJobs: p.remainingJobs }))
      } else {
        brief.lowProducts = [] // suivi désactivé : plus aucune alerte produit
      }
    }
  }
  try {
    const stops = await dayStops(companyId, o.day, exec)
    if (stops.length < 2) return brief
    const [s] = await exec
      .select({ lat: settings.businessLat, lng: settings.businessLng })
      .from(settings)
      .where(eq(settings.companyId, companyId))
      .limit(1)
    const lat = num(s?.lat ?? null)
    const lng = num(s?.lng ?? null)
    const origin = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
    const key = stopsKey(stops)
    const saved = await getSavedRoute(companyId, o.day, exec)
    const cached = saved?.stopsKey === key ? (saved.result as DayRoute | null) : null
    let route: DayRoute
    if (cached && Array.isArray(cached.orderIds) && cached.orderIds.length === stops.length) {
      route = cached
    } else {
      route = await planDayRoute({
        origin,
        stops,
        key: process.env.GOOGLE_MAPS_API_KEY,
        reserve: () => reserveRouteCall(companyId, o.day, routesMaxPerDay(), exec),
        fetchImpl: o.fetchImpl,
      })
      if (route.source === "google") await saveRoute(companyId, o.day, key, route, exec)
    }
    const byId = new Map(stops.map((x) => [x.id, x]))
    const ordered = route.orderIds.map((id) => byId.get(id)).filter((x): x is (typeof stops)[number] => Boolean(x))
    const schedule = orderStops(origin, stops, { keepOrder: true }).order.map((x) => x.id)
    brief.tour = {
      stops: ordered.map(({ id, name, time }) => ({ id, name, time })),
      minutes: route.minutes,
      approximate: route.source !== "google",
      differsFromSchedule: ordered.some((x, i) => x.id !== schedule[i]),
      url: directionsUrl(origin, ordered),
    }
  } catch (err) {
    console.error("[flow] tournée ignorée", err)
  }
  return brief
}

/** Plafond quotidien d'appels d'itinéraire (FLOW_ROUTES_MAX_PER_DAY, défaut 1, 0 = aucun appel). */
export function routesMaxPerDay(env: Record<string, string | undefined> = process.env): number {
  const n = Number.parseInt(env.FLOW_ROUTES_MAX_PER_DAY ?? "", 10)
  return Number.isInteger(n) && n >= 0 ? n : 1
}
