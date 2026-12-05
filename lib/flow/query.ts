/**
 * L125 — Lecture groupée des données de Flow (fragment SQL + mise en forme).
 *
 * SÉCURITÉ : `cid` est TOUJOURS le companyId résolu côté serveur par l'appelant
 * (requireCompanyMember). Chaque sous-requête filtre par ce `cid` : un nom de
 * client cité dans une action vient uniquement du tenant courant.
 */

import { sql, type SQL } from "drizzle-orm"
import { findEmptyDay, shortName, type FlowContext } from "./plan"
import { normalizeStoredProfile, type FlowProfile } from "./types"

/** Données brutes lues par `flowDataSql` (jsonb). */
export type FlowRaw = {
  profile: Record<string, unknown> | null
  openWeekdays: number[]
  bookedDates: string[]
  recentClients: string[]
  pastClients: boolean
  /** L126 — prospects Flow « Contacté » dont la relance est due. */
  prospectFollowups?: number
  /** L126 — [min, max] des jours entiers écoulés depuis « Contacté » (relances dues). */
  prospectDays?: unknown
}

export type FlowCountsRaw = {
  businessName: string | null
  city: string | null
  serviceCount: number
  openDayCount: number
  unpaidCount: number
  paymentsReady: boolean
}

function addDaysSql(today: string, days: number): string {
  const d = new Date(`${today}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Objet jsonb : profil Flow + jours ouverts + 7 prochains jours + 3 derniers clients. */
export function flowDataSql(cid: number, today: string): SQL {
  const in7 = addDaysSql(today, 7)
  return sql`jsonb_build_object(
    'profile', (select to_jsonb(f) - 'id' - 'companyId' from flow_profiles f where f."companyId" = ${cid} limit 1),
    'openWeekdays', (select coalesce(jsonb_agg(distinct "dayOfWeek"), '[]'::jsonb) from business_hours
                     where "companyId" = ${cid} and "isOpen" = true),
    'bookedDates', (select coalesce(jsonb_agg(distinct date::text), '[]'::jsonb) from bookings
                    where "companyId" = ${cid} and date > ${today}::date and date <= ${in7}::date
                      and status in ('confirmed', 'pending_deposit', 'completed')),
    'recentClients', (select coalesce(jsonb_agg(r.name order by r.last_date desc), '[]'::jsonb) from (
                        select "customerName" as name, max(date) as last_date from bookings
                        where "companyId" = ${cid} and "isDemoData" = false and status = 'completed'
                        group by "customerName" order by max(date) desc limit 3) r),
    'pastClients', exists (select 1 from bookings where "companyId" = ${cid} and "isDemoData" = false and status = 'completed'),
    'prospectFollowups', ${prospectFollowupsSql(cid)},
    'prospectDays', ${prospectDaysSql(cid)}
  )`
}

/** Relances dues du tenant `cid` (colonnes lues via to_jsonb : une base de test réduite ne casse pas la page). */
function dueFollowupsWhere(cid: number): SQL {
  return sql`l."companyId" = ${cid}
    and to_jsonb(l)->>'source' = 'FLOW' and to_jsonb(l)->>'status' = 'CONTACTED'
    and (to_jsonb(l)->>'nextFollowUpAt')::timestamp <= (now() at time zone 'utc')`
}

/** L126 — nombre de prospects Flow « Contacté » dont la relance est due (tenant `cid`). */
export function prospectFollowupsSql(cid: number): SQL {
  return sql`(select count(*)::int from leads l where ${dueFollowupsWhere(cid)})`
}

/**
 * L126 — [min, max] des jours entiers écoulés depuis « Contacté » pour ces relances (horodatages UTC,
 * indépendant du fuseau : « il y a N jours » n'est jamais faux). [null, null] sans date connue.
 */
export function prospectDaysSql(cid: number): SQL {
  return sql`(select jsonb_build_array(min(x.d), max(x.d)) from (
    select floor(extract(epoch from ((now() at time zone 'utc') - (to_jsonb(l)->>'contactedAt')::timestamp)) / 86400)::int as d
    from leads l where ${dueFollowupsWhere(cid)} and to_jsonb(l)->>'contactedAt' is not null) x)`
}

/** [min, max] lus de la base → plage de jours, null si absente ou invalide. */
function prospectDaysFromRaw(v: unknown): { min: number; max: number } | null {
  if (!Array.isArray(v) || v.length !== 2) return null
  const [min, max] = v as unknown[]
  if (typeof min !== "number" || typeof max !== "number") return null
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < min) return null
  return { min, max }
}

/** Compteurs utiles à la page Flow (l'accueil les lit déjà par ailleurs). */
export function flowCountsSql(cid: number): SQL {
  return sql`jsonb_build_object(
    'businessName', (select s."businessName" from settings s where s."companyId" = ${cid} limit 1),
    'city', (select nullif(to_jsonb(s)->>'workshop_city', '') from settings s where s."companyId" = ${cid} limit 1),
    'serviceCount', (select count(*)::int from services where "companyId" = ${cid} and visible = true),
    'openDayCount', (select count(*)::int from business_hours where "companyId" = ${cid} and "isOpen" = true),
    'unpaidCount', (select count(*)::int from invoices where "companyId" = ${cid} and "documentType" = 'invoice' and status = 'issued'),
    'paymentsReady', coalesce((select c."paymentsEnabled" and c."stripeChargesEnabled" and c."stripeAccountId" is not null
                               from companies c where c.id = ${cid} limit 1), false)
  )`
}

/** Profil enregistré (null = questionnaire jamais rempli ou table absente). */
export function profileFromRaw(raw: FlowRaw | null | undefined): FlowProfile | null {
  if (!raw?.profile) return null
  return normalizeStoredProfile(raw.profile)
}

export function contextFromRaw(raw: FlowRaw, counts: FlowCountsRaw, today: string, fallbackName: string): FlowContext {
  return {
    businessName: (counts.businessName ?? "").trim() || fallbackName,
    city: counts.city?.trim() || null,
    openDayCount: counts.openDayCount,
    serviceCount: counts.serviceCount,
    recentClients: (raw.recentClients ?? []).map(shortName).filter(Boolean).slice(0, 3),
    recentClientNames: (raw.recentClients ?? []).slice(0, 3).map((n) => (typeof n === "string" ? n : "")),
    hasPastClients: Boolean(raw.pastClients),
    emptyDay: findEmptyDay(today, raw.openWeekdays ?? [], raw.bookedDates ?? []),
    unpaidCount: counts.unpaidCount,
    paymentsReady: counts.paymentsReady === true,
    prospectFollowups: Math.max(0, Number(raw.prospectFollowups) || 0),
    prospectDays: prospectDaysFromRaw(raw.prospectDays),
  }
}
