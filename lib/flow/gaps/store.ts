import "server-only"

/**
 * L152 — accès base de « Remplir mes jours creux ». TOUTES les requêtes filtrent par `companyId`
 * (jamais lu d'une URL ni d'un formulaire : l'appelant le tient de la session ou du cron).
 * Aucune table nouvelle : réglages dans `flow_agent_settings` (jsonb), offres dans `flow_messages`,
 * code personnel dans `promo_codes`. Logs : identifiants seulement.
 */
import { randomBytes } from "node:crypto"
import { db } from "@/lib/db"
import { usesLegacyBookingWizard } from "@/lib/company/publication-shared"
import { isOnlineBookingOpen } from "@/lib/booking/online-booking-access"
import { canUseFeature } from "@/lib/licensing/enforce"
import { promoCodes } from "@/lib/db/schema"
import { sql } from "drizzle-orm"
import { addDaysYmd, contactKey } from "@/lib/flow/automation/rules"
import { rowsOf } from "@/lib/flow/automation/store"
import { formatInTenantTimeZone, tenantLocalToInstant } from "@/lib/notifications/schedule"
import { zonedNow } from "@/lib/admin/agenda"
import { AGENDA_BLOCKING_STATUSES, computeAgendaDays, shortestDurationMin } from "@/lib/admin/agenda-slots"
import type { HabitRow } from "./habits"
import type { GapOutcomeRow } from "./learning"
import {
  DEFAULT_GAP_MAX_CENTS,
  DEFAULT_GAP_MODE,
  DEFAULT_GAP_PER_WEEK,
  GAP_CLIENT_COOLDOWN_DAYS,
  GAP_LOOKAHEAD_DAYS,
  codeFromBytes,
  countPlaces,
  isGapMaxCents,
  isGapMode,
  isGapPerWeek,
  type GapDay,
  type GapMode,
} from "./rules"

/* --------------------------------- Réglages -------------------------------- */

/** `maxSet` : montant de réduction réellement enregistré par le pro (pas la valeur par défaut). */
export type GapSettings = { mode: GapMode; maxCents: number; perWeek: number; paused: boolean; maxSet?: boolean }

export async function getGapSettings(companyId: number): Promise<GapSettings> {
  const res = await db.execute(sql`
    SELECT modes->>'gaps' AS mode, knobs->>'gapMaxCents' AS max_cents, knobs->>'gapPerWeek' AS per_week, paused
    FROM flow_agent_settings WHERE "companyId" = ${companyId}`)
  const r = rowsOf<{ mode: string | null; max_cents: string | null; per_week: string | null; paused: boolean }>(res)[0]
  const max = Number(r?.max_cents)
  const per = Number(r?.per_week)
  return {
    mode: isGapMode(r?.mode) ? r!.mode as GapMode : DEFAULT_GAP_MODE,
    maxCents: isGapMaxCents(max) ? max : DEFAULT_GAP_MAX_CENTS,
    perWeek: isGapPerWeek(per) ? per : DEFAULT_GAP_PER_WEEK,
    paused: r?.paused === true,
    maxSet: isGapMaxCents(max),
  }
}

/** Enregistre les choix du pro (valeurs validées ici : toute valeur hors liste est refusée). */
export async function saveGapSettings(companyId: number, patch: { mode?: unknown; maxCents?: unknown; perWeek?: unknown }): Promise<{ ok: boolean }> {
  const modes: Record<string, unknown> = {}
  const knobs: Record<string, unknown> = {}
  if (patch.mode !== undefined) {
    if (!isGapMode(patch.mode)) return { ok: false }
    modes.gaps = patch.mode
  }
  if (patch.maxCents !== undefined) {
    if (!isGapMaxCents(patch.maxCents)) return { ok: false }
    knobs.gapMaxCents = patch.maxCents
  }
  if (patch.perWeek !== undefined) {
    if (!isGapPerWeek(patch.perWeek)) return { ok: false }
    knobs.gapPerWeek = patch.perWeek
  }
  await db.execute(sql`INSERT INTO flow_agent_settings ("companyId") VALUES (${companyId}) ON CONFLICT ("companyId") DO NOTHING`)
  await db.execute(sql`
    UPDATE flow_agent_settings SET modes = modes || ${JSON.stringify(modes)}::jsonb, knobs = knobs || ${JSON.stringify(knobs)}::jsonb, updated_at = now()
    WHERE "companyId" = ${companyId}`)
  return { ok: true }
}

/**
 * Lien d'offre inutilisable : ancien tunnel (il ignore le code, le client verrait le plein tarif) ou
 * réservation en ligne fermée (mêmes critères que la page publique).
 */
export async function isGapLinkDead(companyId: number): Promise<boolean> {
  const res = await db.execute(sql`SELECT "customSiteKey" AS key, status, "bookingMode" AS mode FROM companies WHERE id = ${companyId}`)
  const c = rowsOf<{ key: string | null; status: string | null; mode: string | null }>(res)[0]
  if (!c || usesLegacyBookingWizard(c.key)) return true
  return !isOnlineBookingOpen({ status: c.status, bookingMode: c.mode }, await canUseFeature(companyId, "online_booking"))
}

/* ------------------------------ Créneaux libres ------------------------------ */

export type GapAgenda = { days: (GapDay & { places: number })[]; slots: Record<string, string[]> }

/** Créneaux libres et totaux des jours à venir (mêmes règles que l'agenda L103 : `computeAgendaDays`). */
export async function loadGapAgenda(companyId: number, tz: string, now: Date, fromYmd?: string, toYmd?: string, durationMin?: number, serviceId?: number): Promise<GapAgenda> {
  const today = zonedNow(tz, now).date
  const start = fromYmd ?? addDaysYmd(today, 1)
  const end = toYmd ?? addDaysYmd(today, GAP_LOOKAHEAD_DAYS)
  // Chargés à la demande (comme la météo L137) : ces modules dépendent du contexte tenant et d'Auth.
  const [{ getBookingsBetween }, { getBusinessHours, getServices, getSettings, getTimeOff }, { getExternalBusyForDate }, { getTeamContext }] = await Promise.all([
    import("@/lib/admin/queries"),
    import("@/lib/booking/queries"),
    import("@/lib/calendar-sync/store"),
    import("@/lib/team/staff"),
  ])
  // L94 — en mode équipe, une heure n'est libre que si un collaborateur présent et compétent l'est.
  const team = await getTeamContext(companyId)
  const serviceIds = serviceId ? [serviceId] : []
  const [settings, hours, timeOff, services, bookings] = await Promise.all([
    getSettings(companyId),
    getBusinessHours(companyId),
    getTimeOff(companyId),
    getServices(companyId),
    team ? getBookingsBetween(start, end, companyId, { staffId: null }) : getBookingsBetween(start, end, companyId),
  ])
  if (settings.vacationMode) return { days: [], slots: {} }
  const dates: string[] = []
  for (let d = start; d <= end; d = addDaysYmd(d, 1)) dates.push(d)
  const external = new Map<string, Awaited<ReturnType<typeof getExternalBusyForDate>>>()
  for (const d of dates) external.set(d, await getExternalBusyForDate(companyId, d))
  const base = {
    dates,
    // Détection d'un jour creux : prestation la plus courte ; heures annoncées à un client : la sienne.
    durationMin: durationMin ?? shortestDurationMin(services),
    settings,
    hours,
    timeOff,
    external: (d: string) => external.get(d) ?? { fullDay: false, ranges: [] },
    today,
    notice: zonedNow(tz, new Date(now.getTime() + settings.minNoticeHours * 3_600_000)),
  }
  const free = computeAgendaDays({ ...base, bookings, team: team ? { staff: team, serviceIds } : undefined })
  // Total = ce que les horaires permettent : seules les fermetures d'une journée entière le retirent.
  const total = computeAgendaDays({
    ...base,
    bookings: [],
    team: team ? { staff: team.map((s) => ({ ...s, timeOff: s.timeOff.filter((r) => !r.startTime || !r.endTime) })), serviceIds } : undefined,
    timeOff: timeOff.filter((r) => !r.startTime || !r.endTime),
    external: (d) => ({ fullDay: base.external(d).fullDay, ranges: [] }),
    notice: { date: "", minutes: 0 },
  })
  const slots: Record<string, string[]> = {}
  const days = dates.map((date) => {
    slots[date] = free[date]?.slots ?? []
    const booked = bookings
      .filter((b) => b.date.slice(0, 10) === date && (AGENDA_BLOCKING_STATUSES as readonly string[]).includes(b.status))
      .reduce((n, b) => n + b.vehicles, 0)
    const places = countPlaces(slots[date], base.durationMin, settings.bufferMin, settings.maxVehiclesPerDay - booked)
    return { date, free: slots[date].length, total: total[date]?.slots.length ?? 0, places }
  })
  return { days, slots }
}

/** « demain », sinon le jour daté (« mardi 15 décembre ») : « mardi » seul serait ambigu à 8-14 jours. */
export function gapDayWord(date: string, today: string, tz: string): string {
  if (date === addDaysYmd(today, 1)) return "demain"
  const at = tenantLocalToInstant(date, "12:00", tz)
  return at ? formatInTenantTimeZone(at, tz, { weekday: "long", day: "numeric", month: "long", timeZone: tz }) : date
}

/** Créneaux libres d'UN jour pour la prestation et le gabarit du client, recalculés au moment de l'envoi. */
export async function freeSlotsFor(companyId: number, tz: string, date: string, now: Date, serviceId: number, vehicleTypeId: number): Promise<string[]> {
  const service = await getServicePrice(companyId, serviceId, vehicleTypeId)
  if (!service) return []
  return (await loadGapAgenda(companyId, tz, now, date, date, service.durationMin, serviceId)).slots[date] ?? []
}

/* ---------------------------- Offres et plafonds ---------------------------- */

/** Jours déjà traités (même refusés ou expirés) : jamais reproposés. Un échec d'envoi libère le jour après 24 h. */
export async function listGapDates(companyId: number): Promise<Set<string>> {
  const res = await db.execute(sql`
    SELECT payload->>'date' AS date FROM flow_messages
    WHERE "companyId" = ${companyId} AND kind = 'gap_offer' AND created_at >= now() - interval '60 days'
      AND NOT (status = 'failed' AND updated_at < now() - interval '24 hours')`)
  return new Set(rowsOf<{ date: string | null }>(res).map((r) => r.date ?? "").filter(Boolean))
}

/** Jours traités (proposés ou envoyés) sur les 7 derniers jours : plafond par semaine glissante. */
export async function countGapWeek(companyId: number): Promise<number> {
  const res = await db.execute(sql`
    SELECT count(*)::int AS n FROM flow_messages
    WHERE "companyId" = ${companyId} AND kind = 'gap_offer' AND status IN ('proposed', 'sent') AND created_at >= now() - interval '7 days'`)
  return Number(rowsOf<{ n: number }>(res)[0]?.n ?? 0)
}

/** Offres réellement lancées sur 7 jours : une proposition ancienne ne contourne pas le plafond. */
export async function countGapSentWeek(companyId: number): Promise<number> {
  const res = await db.execute(sql`
    SELECT count(*)::int AS n FROM flow_messages
    WHERE "companyId" = ${companyId} AND kind = 'gap_offer' AND status = 'sent' AND sent_at >= now() - interval '7 days'`)
  return Number(rowsOf<{ n: number }>(res)[0]?.n ?? 0)
}

/** Clients ayant reçu (ou sur le point de recevoir) une offre ou une relance de rythme depuis 30 jours. */
export async function listRecentlyOffered(companyId: number, exceptId = 0): Promise<Set<string>> {
  const res = await db.execute(sql`
    SELECT DISTINCT contact FROM flow_messages
    WHERE "companyId" = ${companyId} AND (kind = 'gap' OR (kind = 'followup' AND payload->>'rhythm' = 'true'))
      AND id <> ${exceptId} AND contact IS NOT NULL AND status IN ('queued', 'sending', 'sent')
      AND coalesce(sent_at, created_at) >= now() - ${GAP_CLIENT_COOLDOWN_DAYS} * interval '1 day'`)
  return new Set(rowsOf<{ contact: string }>(res).map((r) => r.contact))
}

/** Acceptation atomique de la proposition (une seule fois) : proposed → sent. */
export async function acceptGapOffer(companyId: number, id: number, payload: Record<string, unknown>): Promise<boolean> {
  const res = await db.execute(sql`
    UPDATE flow_messages SET status = 'sent', sent_at = now(), updated_at = now(), payload = payload || ${JSON.stringify(payload)}::jsonb
    WHERE id = ${id} AND "companyId" = ${companyId} AND kind = 'gap_offer' AND status = 'proposed' RETURNING id`)
  return rowsOf(res).length > 0
}

/**
 * Aucun message n'est parti : l'offre ne compte plus dans le plafond et libère ses clés (`event_key`) pour
 * une nouvelle proposition du même jour. Sans effet s'il reste un message en file, en cours ou envoyé.
 */
export async function failGapOffer(companyId: number, id: number): Promise<void> {
  await db.execute(sql`
    WITH offer AS (
      UPDATE flow_messages o SET status = 'failed', event_key = o.event_key || ':' || o.id, updated_at = now()
      WHERE o.id = ${id} AND o."companyId" = ${companyId} AND o.kind = 'gap_offer' AND o.status IN ('proposed', 'sent')
        AND NOT EXISTS (
          SELECT 1 FROM flow_messages l WHERE l."companyId" = ${companyId} AND l.kind = 'gap'
            AND l.payload->>'date' = o.payload->>'date' AND l.status IN ('queued', 'sending', 'sent'))
      RETURNING o.payload->>'date' AS date
    )
    UPDATE flow_messages m SET event_key = m.event_key || ':' || m.id, updated_at = now()
    FROM offer WHERE m."companyId" = ${companyId} AND m.kind = 'gap' AND m.payload->>'date' = offer.date
      AND m.status IN ('failed', 'dismissed')`)
}

/** Offres lancées dont tous les messages ont échoué plus tard (envoi différé par le cron). */
export async function listDeadGapOffers(companyId: number): Promise<number[]> {
  const res = await db.execute(sql`
    SELECT o.id FROM flow_messages o
    WHERE o."companyId" = ${companyId} AND o.kind = 'gap_offer' AND o.status = 'sent'
      AND EXISTS (
        SELECT 1 FROM flow_messages m WHERE m."companyId" = ${companyId} AND m.kind = 'gap' AND m.payload->>'date' = o.payload->>'date')
      AND NOT EXISTS (
        SELECT 1 FROM flow_messages l WHERE l."companyId" = ${companyId} AND l.kind = 'gap'
          AND l.payload->>'date' = o.payload->>'date' AND l.status IN ('queued', 'sending', 'sent'))`)
  return rowsOf<{ id: number }>(res).map((r) => Number(r.id))
}

/** Anciens rendez-vous (24 mois) et à venir du tenant : base des habitudes. */
export async function listHabitRows(companyId: number, sinceYmd: string): Promise<HabitRow[]> {
  const res = await db.execute(sql`
    SELECT b.id AS booking_id, b."customerName" AS name, b."customerEmail" AS email, b."customerPhone" AS phone,
      b.date::text AS date, b.status, i."serviceId" AS service_id, i."serviceName" AS service_name,
      i."vehicleTypeId" AS vehicle_type_id, i."vehicleTypeName" AS vehicle_type_name,
      trim(concat_ws(' ', i."vehicleBrand", i."vehicleModel")) AS model
    FROM bookings b JOIN booking_items i ON i."bookingId" = b.id
    WHERE b."companyId" = ${companyId} AND b."isDemoData" = false
      AND b.status IN ('completed', 'confirmed', 'pending_deposit') AND b.date >= ${sinceYmd}
    ORDER BY b.date DESC, b.id DESC, i.id DESC LIMIT 20000`)
  // La limite coupe les plus anciens ; le calcul des habitudes reçoit l'ordre chronologique.
  return rowsOf<{
    booking_id: number
    name: string
    email: string
    phone: string
    date: string
    status: string
    service_id: number | null
    service_name: string
    vehicle_type_id: number | null
    vehicle_type_name: string
    model: string
  }>(res).reverse().map((r) => ({
    bookingId: Number(r.booking_id),
    name: r.name,
    email: r.email,
    phone: r.phone,
    date: r.date,
    status: r.status,
    serviceId: r.service_id == null ? null : Number(r.service_id),
    serviceName: r.service_name,
    vehicleTypeId: r.vehicle_type_id == null ? null : Number(r.vehicle_type_id),
    vehicleTypeName: r.vehicle_type_name,
    vehicleModel: r.model ?? "",
  }))
}

/**
 * Prix réel (centimes) de la prestation pour ce gabarit, grille du tenant (tarif du gabarit, sinon prix de base).
 * Null si la prestation n'est plus visible ou le gabarit inactif chez CE tenant.
 */
export async function getServicePrice(companyId: number, serviceId: number, vehicleTypeId: number): Promise<{ name: string; priceCents: number; durationMin: number } | null> {
  const res = await db.execute(sql`
    SELECT s.name, CASE WHEN sp.id IS NULL THEN s."basePriceCents" ELSE sp."priceCents" END AS price,
      CASE WHEN sp.id IS NULL THEN s."durationMin" ELSE sp."durationMin" END AS duration
    FROM services s
    LEFT JOIN service_prices sp ON sp."serviceId" = s.id AND sp."vehicleTypeId" = ${vehicleTypeId}
    WHERE s.id = ${serviceId} AND s."companyId" = ${companyId} AND s.visible = true
      AND EXISTS (SELECT 1 FROM vehicle_types v WHERE v.id = ${vehicleTypeId} AND v."companyId" = ${companyId} AND v.active = true)`)
  const r = rowsOf<{ name: string; price: number; duration: number }>(res)[0]
  return r ? { name: r.name, priceCents: Number(r.price), durationMin: Number(r.duration) } : null
}

/**
 * Promotion personnelle : code aléatoire non devinable, remise fixe, UNE utilisation, valable pour la seule
 * prestation et le seul jour visés (jusqu'à la fin de ce jour, heure du pro). Moteur promo existant.
 */
export async function createPersonalPromo(
  companyId: number,
  p: { discountCents: number; serviceId: number; date: string; timezone: string; email: string | null; phone: string | null },
): Promise<{ id: number; code: string } | null> {
  const contacts = [contactKey(p.email, null), contactKey(null, p.phone)].filter(Boolean)
  const endsAt = tenantLocalToInstant(p.date, "23:59", p.timezone)
  if (!endsAt) return null
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = codeFromBytes(randomBytes(16))
    try {
      const [row] = await db
        .insert(promoCodes)
        .values({
          companyId,
          code,
          active: true,
          discountType: "fixed",
          discountValue: p.discountCents,
          startsAt: new Date(),
          endsAt,
          maxUses: 1,
          rules: { serviceIds: [p.serviceId], onlyDate: p.date, personal: true, contacts },
        })
        .returning({ id: promoCodes.id })
      return row ? { id: row.id, code } : null
    } catch {
      // Collision de code (contrainte unique) : nouveau tirage.
    }
  }
  return null
}

/** Désactive un code personnel dont le message n'a pas pu être créé. */
export async function deactivatePromo(companyId: number, promoCodeId: number): Promise<void> {
  await db.execute(sql`UPDATE promo_codes SET active = false, "updatedAt" = now() WHERE id = ${promoCodeId} AND "companyId" = ${companyId}`)
}

/** Offres envoyées depuis `sinceDays` jours et réservations réellement faites avec leur code. */
export async function listGapOutcomes(companyId: number, sinceDays = 180): Promise<GapOutcomeRow[]> {
  const res = await db.execute(sql`
    SELECT m.sent_at, m.payload->>'date' AS date, m.payload->>'serviceName' AS service, bk.booked_at, bk.total, bk.name, bk.bdate, bk.btime
    FROM flow_messages m
    LEFT JOIN LATERAL (
      SELECT b."createdAt" AS booked_at, b."totalCents" AS total, b."customerName" AS name, b."date" AS bdate, b."startTime" AS btime FROM bookings b
      WHERE b."companyId" = m."companyId" AND b."promoCodeId"::text = m.payload->>'promoCodeId' AND b.status IN ('confirmed', 'completed')
      ORDER BY b."createdAt" LIMIT 1
    ) bk ON true
    WHERE m."companyId" = ${companyId} AND m.kind = 'gap' AND m.status = 'sent' AND m.sent_at >= now() - ${sinceDays} * interval '1 day'
    ORDER BY m.sent_at DESC LIMIT 2000`)
  return rowsOf<{ service: string | null; sent_at: string | Date; date: string | null; booked_at: string | Date | null; total: number | null; name: string | null; bdate: string | Date | null; btime: string | null }>(res)
    .filter((r) => r.date)
    .map((r) => ({
      sentAt: new Date(r.sent_at),
      date: r.date as string,
      bookedAt: r.booked_at ? new Date(r.booked_at) : null,
      totalCents: r.total == null ? null : Number(r.total),
      customerName: r.name ?? null,
      serviceName: r.service ?? null,
      bookingDate: r.bdate ? (r.bdate instanceof Date ? r.bdate.toISOString().slice(0, 10) : String(r.bdate).slice(0, 10)) : null,
      bookingTime: r.btime ?? null,
    }))
}

/** Nombre de messages personnels en file pour ce tenant (pour le message « partira à 9 h »). */
export async function countQueuedGaps(companyId: number): Promise<number> {
  const res = await db.execute(sql`SELECT count(*)::int AS n FROM flow_messages WHERE "companyId" = ${companyId} AND kind = 'gap' AND status = 'queued'`)
  return Number(rowsOf<{ n: number }>(res)[0]?.n ?? 0)
}
