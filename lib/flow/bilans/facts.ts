import "server-only"

/**
 * L141 — Chiffres des bilans. SÉCURITÉ : `cid` est le companyId résolu côté
 * serveur ; chaque requête filtre par lui. La seule donnée d'autres entreprises
 * est la médiane anonyme de `regionPriceMedian` (au moins 5 AUTRES entreprises).
 */
import { sql, type SQL } from "drizzle-orm"
import { db } from "@/lib/db"
import { isMissingRelationError } from "@/lib/leads/server"
import { addDays, regionKey, regionPriceMedian, wordsPattern } from "../daily/facts"
import { getFlowDailyPack, getFlowDebriefPack } from "../packs"
import {
  AGENDA_WEEKS,
  PRICE_WINDOW_DAYS,
  agendaFindings,
  bookingPageFindings,
  encouragement,
  fingerprint,
  followupFindings,
  priceReport,
  reviewFindings,
  type BilanState,
  type Encouragement,
  type PriceData,
  type PriceFinding,
  type PriceReport,
  type PriceService,
  type PriceVisit,
  type SimpleFinding,
} from "./model"
import { bilanTablesReady, getBilanState } from "./store"

async function rows<T>(query: SQL): Promise<T[]> {
  return ((await db.execute(query)) as unknown as { rows: T[] }).rows
}

/** Table facultative absente → liste vide. */
async function optional<T>(query: SQL): Promise<T[]> {
  try {
    return await rows<T>(query)
  } catch (err) {
    if (isMissingRelationError(err)) return []
    throw err
  }
}

export async function loadServices(cid: number): Promise<Array<PriceService & { hasImage: boolean; hasDescription: boolean }>> {
  const services = await rows<{ id: number; name: string; visible: boolean; price: number; duration: number; image: boolean; description: boolean }>(sql`
    SELECT id, name, visible, "basePriceCents" AS price, "durationMin" AS duration,
      coalesce(image, '') <> '' AS image, coalesce(btrim(description), '') <> '' AS description
    FROM services WHERE "companyId" = ${cid} ORDER BY id`)
  // service_prices n'a pas de companyId : isolation par la prestation (et le gabarit) du tenant.
  const tariffs = await rows<{ serviceId: number; vehicleTypeId: number; name: string; price: number; duration: number }>(sql`
    SELECT p."serviceId", p."vehicleTypeId", v.name, p."priceCents" AS price, p."durationMin" AS duration
    FROM service_prices p
    JOIN services s ON s.id = p."serviceId" AND s."companyId" = ${cid}
    JOIN vehicle_types v ON v.id = p."vehicleTypeId" AND v."companyId" = ${cid}
    ORDER BY p."vehicleTypeId"`)
  return services.map((s) => ({
    id: s.id,
    name: s.name,
    visible: s.visible,
    basePriceCents: Number(s.price),
    durationMin: Number(s.duration),
    hasImage: s.image,
    hasDescription: s.description,
    tariffs: tariffs
      .filter((t) => t.serviceId === s.id)
      .map((t) => ({ vehicleTypeId: t.vehicleTypeId, name: t.name, priceCents: Number(t.price), durationMin: Number(t.duration) })),
  }))
}

async function loadVisits(cid: number, today: string): Promise<PriceVisit[]> {
  const done = sql`b."companyId" = ${cid} AND b."isDemoData" = false AND b.status = 'completed'
    AND b.date > ${addDays(today, -PRICE_WINDOW_DAYS)}::date AND b.date <= ${today}::date`
  const lines = await rows<{ bookingId: number; date: string; serviceId: number | null; vehicleTypeId: number | null; cents: number; minutes: number }>(sql`
    SELECT b.id AS "bookingId", b.date::text AS date, i."serviceId", i."vehicleTypeId",
      coalesce(sum(o."priceCents"), 0)::int AS cents, coalesce(sum(o."durationMin"), 0)::int AS minutes
    FROM bookings b
    JOIN booking_items i ON i."bookingId" = b.id
    LEFT JOIN booking_item_options o ON o."bookingItemId" = i.id
    WHERE ${done}
    GROUP BY b.id, b.date, i.id ORDER BY b.id, i.id`)
  const durations = await optional<{ bookingId: number; minutes: number }>(sql`
    SELECT d."bookingId", d.minutes FROM flow_visit_durations d
    JOIN bookings b ON b.id = d."bookingId" AND ${done}
    WHERE d."companyId" = ${cid}`)
  const surcharge = getFlowDebriefPack().surchargeIssues
  const debriefs = await optional<{ bookingId: number; issues: unknown }>(sql`
    SELECT d."bookingId", d.issues FROM flow_debriefs d
    JOIN bookings b ON b.id = d."bookingId" AND ${done}
    WHERE d."companyId" = ${cid}`)
  const real = new Map(durations.map((d) => [d.bookingId, Number(d.minutes)]))
  const dirty = new Set(debriefs.filter((d) => Array.isArray(d.issues) && d.issues.some((i) => surcharge.includes(i))).map((d) => d.bookingId))
  const visits = new Map<number, PriceVisit>()
  for (const l of lines) {
    const v = visits.get(l.bookingId) ?? {
      bookingId: l.bookingId,
      date: l.date,
      realMin: real.get(l.bookingId) ?? null,
      surchargeIssue: dirty.has(l.bookingId),
      lines: [],
    }
    v.lines.push({ serviceId: l.serviceId, vehicleTypeId: l.vehicleTypeId, optionsCents: Number(l.cents), optionsMin: Number(l.minutes) })
    visits.set(l.bookingId, v)
  }
  return [...visits.values()]
}

/** Comparaison anonyme par type de prestation : mon prix le plus bas contre la médiane de la région. */
async function loadRegion(cid: number, services: PriceService[]): Promise<PriceData["region"]> {
  const [company] = await rows<{ country: string | null; postalCode: string | null }>(sql`SELECT country, "postalCode" FROM companies WHERE id = ${cid}`)
  const region = regionKey(company?.country, company?.postalCode)
  if (!region) return []
  const out: PriceData["region"] = []
  for (const t of getFlowDailyPack().serviceTypes) {
    const pattern = wordsPattern(t.words)
    const re = new RegExp(pattern, "i")
    const mine = services.filter((s) => s.visible && s.basePriceCents > 0 && re.test(s.name)).sort((a, b) => a.basePriceCents - b.basePriceCents)[0]
    if (!mine) continue
    const medianCents = await regionPriceMedian(cid, region, pattern)
    if (medianCents != null) out.push({ typeKey: t.key, serviceName: mine.name, mineCents: mine.basePriceCents, medianCents })
  }
  return out
}

async function loadAgenda(cid: number, today: string) {
  const [row] = await rows<{ open: number[]; booked: string[] }>(sql`SELECT
    (SELECT coalesce(jsonb_agg(DISTINCT "dayOfWeek"), '[]'::jsonb) FROM business_hours WHERE "companyId" = ${cid} AND "isOpen" = true) AS open,
    (SELECT coalesce(jsonb_agg(DISTINCT date::text), '[]'::jsonb) FROM bookings
      WHERE "companyId" = ${cid} AND "isDemoData" = false AND status IN ('confirmed', 'completed')
        AND date >= ${addDays(today, -7 * AGENDA_WEEKS)}::date AND date < ${today}::date) AS booked`)
  return { openWeekdays: row.open.map(Number), bookedDates: row.booked }
}

export async function loadPriceData(cid: number, today: string): Promise<PriceData> {
  const services = await loadServices(cid)
  const [visits, agenda, region] = [await loadVisits(cid, today), await loadAgenda(cid, today), await loadRegion(cid, services)]
  return { today, services, visits, ...agenda, region }
}

/** Constat avec l'empreinte de la grille vue (jamais renvoyée telle quelle par le navigateur sans contrôle). */
export type ShownPriceFinding = PriceFinding & { fingerprint: string }

export type BilansData = {
  ready: boolean
  state: BilanState
  prices: { findings: ShownPriceFinding[]; enough: PriceReport["enough"] }
  services: PriceService[]
  visits: PriceVisit[]
  today: string
  others: { booking_page: SimpleFinding[]; reviews: SimpleFinding[]; agenda: SimpleFinding[]; followups: SimpleFinding[] }
  encouragement: Encouragement
}

export async function loadBilans(cid: number, o: { today: string; now: Date }): Promise<BilansData> {
  const state = await getBilanState(cid)
  const data = await loadPriceData(cid, o.today)
  const report = priceReport(data, state, o.now)
  const services = await loadServices(cid)
  const real = sql`"companyId" = ${cid} AND "isDemoData" = false`
  const client = sql`lower(coalesce(nullif("customerEmail", ''), "customerPhone"))`
  const [counts] = await rows<{ deposit: string | null; clients: number; returning: number; completed: number; followups: number }>(sql`
    WITH c AS (
      SELECT ${client} AS k, count(*) FILTER (WHERE status = 'completed') AS n,
        max(date) FILTER (WHERE status = 'completed') AS last,
        bool_or(status IN ('confirmed', 'pending_deposit') AND date >= ${o.today}::date) AS upcoming
      FROM bookings WHERE ${real} GROUP BY 1)
    SELECT (SELECT "depositType" FROM settings WHERE "companyId" = ${cid} LIMIT 1) AS deposit,
      count(*) FILTER (WHERE n > 0)::int AS clients,
      count(*) FILTER (WHERE n > 1)::int AS returning,
      coalesce(sum(n), 0)::int AS completed,
      count(*) FILTER (WHERE n > 0 AND NOT upcoming AND last < (${o.today}::date - interval '3 months'))::int AS followups
    FROM c WHERE coalesce(k, '') <> ''`)
  const reviews = await optional<{ n: number }>(sql`SELECT count(*)::int AS n FROM bookings b
    WHERE b."companyId" = ${cid} AND b."isDemoData" = false AND b.status = 'completed'
      AND b.date >= ${addDays(o.today, -30)}::date AND b.date <= ${o.today}::date AND coalesce(b."customerEmail", '') <> ''
      AND NOT EXISTS (SELECT 1 FROM notification_outbox x WHERE x."companyId" = ${cid} AND x."bookingId" = b.id AND x.type = 'review_request')`)
  return {
    ready: await bilanTablesReady(),
    state,
    prices: {
      enough: report.enough,
      findings: report.findings.map((f) => {
        const s = f.change && "serviceId" in f ? data.services.find((x) => x.id === f.serviceId) : undefined
        return { ...f, fingerprint: s && f.change ? fingerprint(s, f.change.field, f.change.delta) : "" }
      }),
    },
    services: data.services,
    visits: data.visits,
    today: o.today,
    others: {
      booking_page: bookingPageFindings({
        depositType: counts.deposit,
        services: services.map((s) => ({ ...s, hasPrice: s.basePriceCents > 0 || s.tariffs.some((t) => t.priceCents > 0) })),
      }),
      reviews: reviewFindings(Number(reviews[0]?.n ?? 0)),
      agenda: agendaFindings(o.today, data.openWeekdays, data.bookedDates),
      followups: followupFindings(Number(counts.followups)),
    },
    encouragement: encouragement({ clients: Number(counts.clients), returning: Number(counts.returning), completed: Number(counts.completed) }),
  }
}
