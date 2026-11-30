import "server-only"

/**
 * L129 — Chiffres du point du jour. SÉCURITÉ : `cid` est TOUJOURS le companyId
 * résolu côté serveur ; chaque sous-requête filtre par lui. Les seules données
 * d'autres entreprises lues sont des MÉDIANES anonymes, calculées en base sur au
 * moins 5 AUTRES entreprises actives (hors démos) de la même région : rien
 * d'autre ne sort de la requête (ni nom, ni prix, ni nombre d'entreprises).
 * Tables facultatives (visites, relances, débriefs, avis) absentes → valeur neutre.
 */
import { sql, type SQL } from "drizzle-orm"
import { db } from "@/lib/db"
import { findEmptyDay } from "../plan"
import type { FlowProfile } from "../types"
import type { DailyFacts, FlowDailyPack } from "./types"

function rowsOf<T>(result: unknown): T[] {
  return ((result as { rows?: T[] }).rows ?? []) as T[]
}

async function tolerant<T>(fallback: T, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch {
    return fallback
  }
}

export function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Département (2 premiers chiffres) pour la France ; autre pays → pas de comparaison. */
export function regionKey(country: string | null | undefined, postalCode: string | null | undefined): { country: string; dep: string } | null {
  if ((country ?? "FR").toUpperCase() !== "FR") return null
  const digits = (postalCode ?? "").replace(/\D/g, "")
  return digits.length === 5 ? { country: "FR", dep: digits.slice(0, 2) } : null
}

/** Motif insensible à la casse pour les mots-clés d'un type de prestation (échappés). */
export function wordsPattern(words: string[]): string {
  return words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")
}

/** Filtre des AUTRES entreprises comparables : même pays, même département, actives, hors démos. */
const peers = (cid: number, region: { country: string; dep: string }): SQL => sql`
  c.id <> ${cid} AND c.country = ${region.country}
  AND left(regexp_replace(coalesce(c."postalCode", ''), '[^0-9]', '', 'g'), 2) = ${region.dep}
  AND length(regexp_replace(coalesce(c."postalCode", ''), '[^0-9]', '', 'g')) = 5
  AND c.status IN ('BETA', 'ACTIVE') AND c."bookingMode" <> 'DEMO'`

export const MIN_PEERS = 5

/**
 * Avec un nombre impair d'entreprises, la médiane EST la valeur d'un concurrent :
 * on ne montre qu'une tranche (5 points d'acompte, 5 € de prix) pour qu'aucune
 * valeur exacte d'une autre entreprise ne soit lisible.
 */
export function bucketPercent(v: number): number {
  return Math.max(5, Math.round(v / 5) * 5)
}

export function bucketCents(v: number): number {
  return Math.max(500, Math.round(v / 500) * 500)
}

/** Médiane d'acompte en % (null sous 5 autres entreprises), arrondie à la tranche de 5 points. */
export async function regionDepositMedian(cid: number, region: { country: string; dep: string } | null): Promise<number | null> {
  if (!region) return null
  return tolerant(null, async () => {
    const res = await db.execute(sql`
      SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY s."depositValue"))::int AS median
      FROM companies c JOIN settings s ON s."companyId" = c.id
      WHERE ${peers(cid, region)} AND s."depositType" = 'percent' AND s."depositValue" BETWEEN 1 AND 100
      HAVING count(DISTINCT c.id) >= ${MIN_PEERS}`)
    const v = rowsOf<{ median: number | null }>(res)[0]?.median
    return v == null ? null : bucketPercent(Number(v))
  })
}

/** Médiane du prix le plus bas par entreprise pour un type de prestation (centimes, tranche de 5 € ; null sous 5). */
export async function regionPriceMedian(
  cid: number,
  region: { country: string; dep: string } | null,
  pattern: string,
  exclude = "",
): Promise<number | null> {
  if (!region || !pattern) return null
  const without = exclude ? sql`AND sv.name !~* ${exclude}` : sql``
  return tolerant(null, async () => {
    const res = await db.execute(sql`
      SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY m.price))::int AS median
      FROM (
        SELECT c.id, min(sv."basePriceCents") AS price
        FROM companies c JOIN services sv ON sv."companyId" = c.id
        WHERE ${peers(cid, region)} AND sv.visible = true AND sv."basePriceCents" > 0 AND sv.name ~* ${pattern} ${without}
        GROUP BY c.id
      ) m
      HAVING count(*) >= ${MIN_PEERS}`)
    const v = rowsOf<{ median: number | null }>(res)[0]?.median
    return v == null ? null : bucketCents(Number(v))
  })
}

type CoreRaw = {
  bookings7: number
  bookingsPrev7: number
  completed7: number
  completedTotal: number
  abandoned30: number
  depositType: string | null
  depositValue: number | null
  mobile: boolean
  openWeekdays: number[]
  bookedDates: string[]
  formerClients: number
  services: Array<{ name: string; price: number }> | null
  postalCode: string | null
  country: string | null
  businessName: string | null
  city: string | null
}

export async function loadFacts(
  cid: number,
  o: { today: string; now: Date; profile: FlowProfile | null; fallbackName: string; pack: FlowDailyPack; surchargeIssues: string[] },
): Promise<DailyFacts> {
  const { today, now } = o
  const since7 = new Date(now.getTime() - 7 * 86_400_000)
  const since14 = new Date(now.getTime() - 14 * 86_400_000)
  const since30 = new Date(now.getTime() - 30 * 86_400_000)
  const in7 = addDays(today, 7)
  const core = rowsOf<{ f: CoreRaw }>(
    await db.execute(sql`SELECT jsonb_build_object(
      'bookings7', (SELECT count(*)::int FROM bookings WHERE "companyId" = ${cid} AND "isDemoData" = false AND "createdAt" >= ${since7}),
      'bookingsPrev7', (SELECT count(*)::int FROM bookings WHERE "companyId" = ${cid} AND "isDemoData" = false
                          AND "createdAt" >= ${since14} AND "createdAt" < ${since7}),
      'completed7', (SELECT count(*)::int FROM bookings WHERE "companyId" = ${cid} AND "isDemoData" = false AND status = 'completed'
                       AND date > ${addDays(today, -7)}::date AND date <= ${today}::date),
      'completedTotal', (SELECT count(*)::int FROM bookings WHERE "companyId" = ${cid} AND "isDemoData" = false AND status = 'completed'),
      'abandoned30', (SELECT count(*)::int FROM payments p WHERE p."companyId" = ${cid} AND p.status = 'cancelled' AND p."createdAt" >= ${since30}
                        AND NOT EXISTS (SELECT 1 FROM payments q WHERE q."companyId" = ${cid} AND q."bookingId" = p."bookingId"
                                        AND q.status IN ('paid', 'processing', 'refunded', 'partially_refunded'))),
      'depositType', (SELECT s."depositType" FROM settings s WHERE s."companyId" = ${cid} LIMIT 1),
      'depositValue', (SELECT s."depositValue" FROM settings s WHERE s."companyId" = ${cid} LIMIT 1),
      'mobile', coalesce((SELECT to_jsonb(s)->>'mobile_service_enabled' FROM settings s WHERE s."companyId" = ${cid} LIMIT 1), 'true') <> 'false',
      'businessName', (SELECT s."businessName" FROM settings s WHERE s."companyId" = ${cid} LIMIT 1),
      'city', (SELECT nullif(to_jsonb(s)->>'workshop_city', '') FROM settings s WHERE s."companyId" = ${cid} LIMIT 1),
      'openWeekdays', (SELECT coalesce(jsonb_agg(DISTINCT "dayOfWeek"), '[]'::jsonb) FROM business_hours WHERE "companyId" = ${cid} AND "isOpen" = true),
      'bookedDates', (SELECT coalesce(jsonb_agg(DISTINCT date::text), '[]'::jsonb) FROM bookings
                      WHERE "companyId" = ${cid} AND date > ${today}::date AND date <= ${in7}::date
                        AND status IN ('confirmed', 'pending_deposit', 'completed')),
      'formerClients', (SELECT count(*)::int FROM (
                          SELECT lower(coalesce(nullif("customerEmail", ''), "customerPhone")) AS k FROM bookings
                          WHERE "companyId" = ${cid} AND "isDemoData" = false AND status = 'completed'
                          GROUP BY 1 HAVING max(date) < ${addDays(today, -60)}::date) x WHERE x.k IS NOT NULL AND x.k <> ''),
      'services', (SELECT jsonb_agg(jsonb_build_object('name', name, 'price', "basePriceCents")) FROM services
                   WHERE "companyId" = ${cid} AND visible = true),
      'postalCode', (SELECT c."postalCode" FROM companies c WHERE c.id = ${cid}),
      'country', (SELECT c.country FROM companies c WHERE c.id = ${cid})
    ) AS f`),
  )[0].f

  const analytics = await tolerant<{ visits: number | null; clicks: number | null }>({ visits: null, clicks: null }, async () => {
    const r = rowsOf<{ visits: number | null; clicks: number | null; n: number }>(
      await db.execute(sql`SELECT sum("uniqueVisitors")::int AS visits, sum("bookingClicks")::int AS clicks, count(*)::int AS n
        FROM tenant_analytics_daily WHERE "companyId" = ${cid} AND date >= ${addDays(today, -7)} AND date < ${today}`),
    )[0]
    return r && Number(r.n) > 0 ? { visits: Number(r.visits ?? 0), clicks: Number(r.clicks ?? 0) } : { visits: null, clicks: null }
  })

  const followups = await tolerant({ pending: 0, sent: 0 }, async () => {
    const r = rowsOf<{ pending: number; sent: number }>(
      await db.execute(sql`SELECT
        count(*) FILTER (WHERE status = 'proposed')::int AS pending,
        count(*) FILTER (WHERE status = 'sent' AND sent_at >= ${new Date(now.getTime() - 86_400_000)})::int AS sent
        FROM flow_messages WHERE "companyId" = ${cid} AND kind = 'followup'`),
    )[0]
    return { pending: Number(r?.pending ?? 0), sent: Number(r?.sent ?? 0) }
  })

  const reviewCandidates = await tolerant(0, async () => {
    const r = rowsOf<{ n: number }>(
      await db.execute(sql`SELECT count(*)::int AS n FROM bookings b
        WHERE b."companyId" = ${cid} AND b."isDemoData" = false AND b.status = 'completed'
          AND b.date >= ${addDays(today, -3)}::date AND b.date <= ${today}::date
          AND coalesce(b."customerEmail", '') <> ''
          AND NOT EXISTS (SELECT 1 FROM notification_outbox n WHERE n."companyId" = ${cid} AND n."bookingId" = b.id AND n.type = 'review_request')`),
    )[0]
    return Number(r?.n ?? 0)
  })

  const issueList = o.surchargeIssues.length ? sql.join(o.surchargeIssues.map((k) => sql`${k}`), sql`, `) : sql`NULL`
  const debriefs = await tolerant({ longer: null as { name: string; count: number } | null, surcharge: 0, issues: 0 }, async () => {
    const longer = rowsOf<{ name: string; n: number }>(
      await db.execute(sql`SELECT bi."serviceName" AS name, count(DISTINCT d."bookingId")::int AS n
        FROM flow_debriefs d
        JOIN bookings b ON b.id = d."bookingId" AND b."companyId" = ${cid}
        JOIN booking_items bi ON bi."bookingId" = b.id
        WHERE d."companyId" = ${cid} AND d.duration = 'longer' AND d.created_at >= ${since30}
        GROUP BY bi."serviceName" ORDER BY n DESC, name LIMIT 1`),
    )[0]
    const counts = rowsOf<{ surcharge: number; issues: number }>(
      await db.execute(sql`SELECT
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM jsonb_array_elements_text(d.issues) e WHERE e IN (${issueList})))::int AS surcharge,
        count(*) FILTER (WHERE jsonb_array_length(d.issues) > 0)::int AS issues
        FROM flow_debriefs d WHERE d."companyId" = ${cid} AND d.created_at >= ${since30}`),
    )[0]
    return {
      longer: longer && longer.name ? { name: longer.name, count: Number(longer.n) } : null,
      surcharge: Number(counts?.surcharge ?? 0),
      issues: Number(counts?.issues ?? 0),
    }
  })

  const region = regionKey(core.country, core.postalCode)
  const depositPercent = core.depositType === "percent" && core.depositValue != null && core.depositValue > 0 ? Number(core.depositValue) : null
  const depositMedian = depositPercent != null ? await regionDepositMedian(cid, region) : null

  // Prix : seulement si la région compte assez d'entreprises ; la prestation la plus au-dessus de la médiane.
  let servicePrice: DailyFacts["servicePrice"] = null
  if (region && core.services?.length) {
    for (const t of o.pack.serviceTypes) {
      const re = new RegExp(wordsPattern(t.words), "i")
      const exclude = t.exclude?.length ? wordsPattern(t.exclude) : ""
      const not = exclude ? new RegExp(exclude, "i") : null
      const mine = core.services.filter((s) => s.price > 0 && re.test(s.name) && !not?.test(s.name)).sort((a, b) => a.price - b.price)[0]
      if (!mine) continue
      const median = await regionPriceMedian(cid, region, wordsPattern(t.words), exclude)
      if (median == null || median <= 0) continue
      const ratio = mine.price / median
      if (!servicePrice || ratio > servicePrice.priceEuros / servicePrice.medianEuros) {
        servicePrice = { name: mine.name, priceEuros: Math.round(mine.price / 100), medianEuros: Math.round(median / 100) }
      }
    }
  }

  const empty = findEmptyDay(today, core.openWeekdays ?? [], core.bookedDates ?? [])
  const open = new Set(core.openWeekdays ?? [])
  const booked = new Set(core.bookedDates ?? [])
  let emptyDays7 = 0
  for (let i = 1; i <= 7; i++) {
    const d = addDays(today, i)
    if (open.has(new Date(`${d}T12:00:00Z`).getUTCDay()) && !booked.has(d)) emptyDays7++
  }

  return {
    today,
    weekday: new Date(`${today}T12:00:00Z`).getUTCDay(),
    month: Number(today.slice(5, 7)),
    visits7: analytics.visits,
    bookingClicks7: analytics.clicks,
    bookings7: Number(core.bookings7 ?? 0),
    bookingsPrev7: Number(core.bookingsPrev7 ?? 0),
    completed7: Number(core.completed7 ?? 0),
    completedTotal: Number(core.completedTotal ?? 0),
    reviewCandidates,
    abandonedPayments30: Number(core.abandoned30 ?? 0),
    depositPercent,
    regionDepositMedian: depositMedian,
    emptyDay: empty,
    emptyDays7,
    formerClients: Number(core.formerClients ?? 0),
    pendingFollowups: followups.pending,
    followupsSent24h: followups.sent,
    servicePrice,
    longerService: debriefs.longer,
    surchargeIssues: debriefs.surcharge,
    debriefIssues30: debriefs.issues,
    serviceCount: core.services?.length ?? 0,
    mobile: core.mobile !== false,
    stage: o.profile?.stage ?? "starting",
    partnersChannel: o.profile?.channels.includes("partners") ?? true,
    city: core.city?.trim() || null,
    businessName: (core.businessName ?? "").trim() || o.fallbackName,
  }
}

/** Réservations terminées récemment, sans demande d'avis (tenant seul ; au plus 10). */
export async function recentReviewBookings(cid: number, today: string): Promise<number[]> {
  return tolerant([], async () => {
    const res = await db.execute(sql`SELECT b.id FROM bookings b
      WHERE b."companyId" = ${cid} AND b."isDemoData" = false AND b.status = 'completed'
        AND b.date >= ${addDays(today, -3)}::date AND b.date <= ${today}::date AND coalesce(b."customerEmail", '') <> ''
        AND NOT EXISTS (SELECT 1 FROM notification_outbox n WHERE n."companyId" = ${cid} AND n."bookingId" = b.id AND n.type = 'review_request')
      ORDER BY b.date DESC, b.id DESC LIMIT 10`)
    return rowsOf<{ id: number }>(res).map((r) => Number(r.id))
  })
}
