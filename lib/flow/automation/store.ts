import "server-only"

/**
 * Accès base des automatisations Flow (L130). Requêtes SQL brutes paramétrées,
 * TOUTES filtrées par `companyId`. Tolérant à l'absence de la migration
 * (`flowSchemaReady`) : rien n'est lu ni écrit tant qu'elle n'est pas appliquée.
 * Logs : compteurs et identifiants seulement, jamais de coordonnées client.
 */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { getAutomationPack } from "./pack"

export function rowsOf<T = Record<string, unknown>>(result: unknown): T[] {
  return ((result as { rows?: T[] }).rows ?? []) as T[]
}

const FLOW_TABLES = ["flow_automation_settings", "flow_service_followups", "flow_messages", "flow_opt_outs"]

/** Les 4 tables Flow existent-elles ? Erreur de lecture = non (fail-closed). */
export async function flowSchemaReady(): Promise<boolean> {
  try {
    const res = await db.execute(sql`
      SELECT count(*)::int AS n FROM information_schema.tables
      WHERE table_schema = current_schema() AND table_name IN (${sql.join(FLOW_TABLES.map((t) => sql`${t}`), sql`, `)})`)
    return Number(rowsOf<{ n: number }>(res)[0]?.n ?? 0) === FLOW_TABLES.length
  } catch {
    return false
  }
}

/** La colonne `bookings.location_type` (migration lieu) existe-t-elle ? */
export async function locationTypeColumnExists(): Promise<boolean> {
  try {
    const res = await db.execute(sql`
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'bookings' AND column_name = 'location_type'`)
    return rowsOf(res).length > 0
  } catch {
    return false
  }
}

/* --------------------------------- Réglages -------------------------------- */

export type FlowSettings = { weatherEnabled: boolean; followupsEnabled: boolean; followupsAutoSend: boolean }

/** Départ : météo et relances proposées ; envoi automatique désactivé. */
export const DEFAULT_FLOW_SETTINGS: FlowSettings = { weatherEnabled: true, followupsEnabled: true, followupsAutoSend: false }

export async function getFlowSettings(companyId: number): Promise<FlowSettings> {
  const res = await db.execute(sql`
    SELECT weather_enabled, followups_enabled, followups_auto_send
    FROM flow_automation_settings WHERE "companyId" = ${companyId}`)
  const r = rowsOf<{ weather_enabled: boolean; followups_enabled: boolean; followups_auto_send: boolean }>(res)[0]
  if (!r) return { ...DEFAULT_FLOW_SETTINGS }
  return { weatherEnabled: r.weather_enabled, followupsEnabled: r.followups_enabled, followupsAutoSend: r.followups_auto_send }
}

export type FlowSettingKey = "weather" | "followups" | "autoSend"
const SETTING_COLUMN: Record<FlowSettingKey, string> = {
  weather: "weather_enabled",
  followups: "followups_enabled",
  autoSend: "followups_auto_send",
}

export function isFlowSettingKey(v: unknown): v is FlowSettingKey {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(SETTING_COLUMN, v)
}

export async function saveFlowSetting(companyId: number, key: FlowSettingKey, value: boolean): Promise<{ ok: boolean }> {
  const s = { ...(await getFlowSettings(companyId)) }
  if (key === "weather") s.weatherEnabled = value
  if (key === "followups") s.followupsEnabled = value
  if (key === "autoSend") s.followupsAutoSend = value
  await db.execute(sql`
    INSERT INTO flow_automation_settings ("companyId", weather_enabled, followups_enabled, followups_auto_send)
    VALUES (${companyId}, ${s.weatherEnabled}, ${s.followupsEnabled}, ${s.followupsAutoSend})
    ON CONFLICT ("companyId") DO UPDATE SET
      weather_enabled = EXCLUDED.weather_enabled, followups_enabled = EXCLUDED.followups_enabled,
      followups_auto_send = EXCLUDED.followups_auto_send, updated_at = now()`)
  return { ok: true }
}

/* ------------------------ Délais de relance par prestation ------------------------ */

export type ServiceFollowup = { id: number; name: string; priceCents: number; months: number | null }

/** Prestations visibles de l'entreprise avec leur délai (réglage, sinon pack). */
export async function listServiceFollowups(companyId: number): Promise<ServiceFollowup[]> {
  const pack = getAutomationPack()
  const res = await db.execute(sql`
    SELECT s.id, s.name, s."basePriceCents" AS price, f.id AS fid, f.delay_months
    FROM services s
    LEFT JOIN flow_service_followups f ON f."serviceId" = s.id AND f."companyId" = ${companyId}
    WHERE s."companyId" = ${companyId} AND s.visible = true
    ORDER BY s."sortOrder", s.id`)
  return rowsOf<{ id: number; name: string; price: number; fid: number | null; delay_months: number | null }>(res).map((r) => ({
    id: Number(r.id),
    name: r.name,
    priceCents: Number(r.price),
    months: r.fid != null ? (r.delay_months == null ? null : Number(r.delay_months)) : pack.defaultFollowupMonths(r.name),
  }))
}

export function isValidFollowupMonths(v: unknown): v is number | null {
  return v === null || (typeof v === "number" && getAutomationPack().followupChoices.includes(v))
}

/** Enregistre le délai d'une prestation (null = jamais), seulement si elle est à l'entreprise. */
export async function saveServiceFollowup(companyId: number, serviceId: number, months: number | null): Promise<{ ok: boolean }> {
  if (!Number.isInteger(serviceId) || serviceId <= 0 || !isValidFollowupMonths(months)) return { ok: false }
  const res = await db.execute(sql`
    INSERT INTO flow_service_followups ("companyId", "serviceId", delay_months)
    SELECT ${companyId}, s.id, ${months} FROM services s WHERE s.id = ${serviceId} AND s."companyId" = ${companyId}
    ON CONFLICT ("companyId", "serviceId") DO UPDATE SET delay_months = EXCLUDED.delay_months, updated_at = now()
    RETURNING id`)
  return { ok: rowsOf(res).length > 0 }
}

/* --------------------------------- Messages -------------------------------- */

/** L152 : `gap_offer` = proposition du jour creux (au pro), `gap` = offre personnelle envoyée à un client. */
export type FlowKind = "weather" | "followup" | "season_offer" | "season" | "gap_offer" | "gap"

export type FlowMessageRow = {
  id: number
  companyId: number
  kind: FlowKind
  status: string
  bookingId: number | null
  serviceId: number | null
  contact: string | null
  recipientName: string | null
  recipientEmail: string | null
  recipientPhone: string | null
  payload: Record<string, unknown>
  createdAt: Date
}

type RawRow = {
  id: number
  companyId: number
  kind: FlowKind
  status: string
  bookingId: number | null
  serviceId: number | null
  contact: string | null
  recipient_name: string | null
  recipient_email: string | null
  recipient_phone: string | null
  payload: unknown
  created_at: string | Date
}

const COLUMNS = sql.raw(
  `id, "companyId", kind, status, "bookingId", "serviceId", contact, recipient_name, recipient_email, recipient_phone, payload, created_at`,
)

function toRow(r: RawRow): FlowMessageRow {
  const payload = typeof r.payload === "string" ? (JSON.parse(r.payload) as Record<string, unknown>) : ((r.payload ?? {}) as Record<string, unknown>)
  return {
    id: Number(r.id),
    companyId: Number(r.companyId),
    kind: r.kind,
    status: r.status,
    bookingId: r.bookingId == null ? null : Number(r.bookingId),
    serviceId: r.serviceId == null ? null : Number(r.serviceId),
    contact: r.contact,
    recipientName: r.recipient_name,
    recipientEmail: r.recipient_email,
    recipientPhone: r.recipient_phone,
    payload,
    createdAt: new Date(r.created_at),
  }
}

export type NewFlowMessage = {
  eventKey: string
  kind: FlowKind
  status: "proposed" | "queued"
  bookingId?: number | null
  serviceId?: number | null
  contact?: string | null
  recipientName?: string | null
  recipientEmail?: string | null
  recipientPhone?: string | null
  payload?: Record<string, unknown>
}

/** Crée la ligne si l'événement est nouveau pour l'entreprise. Renvoie l'id ou null (doublon). */
export async function insertFlowMessage(companyId: number, m: NewFlowMessage): Promise<number | null> {
  const res = await db.execute(sql`
    INSERT INTO flow_messages ("companyId", event_key, kind, status, "bookingId", "serviceId", contact,
      recipient_name, recipient_email, recipient_phone, payload)
    VALUES (${companyId}, ${m.eventKey}, ${m.kind}, ${m.status}, ${m.bookingId ?? null}, ${m.serviceId ?? null}, ${m.contact ?? null},
      ${m.recipientName ?? null}, ${m.recipientEmail ?? null}, ${m.recipientPhone ?? null}, ${JSON.stringify(m.payload ?? {})}::jsonb)
    ON CONFLICT ("companyId", event_key) DO NOTHING
    RETURNING id`)
  const r = rowsOf<{ id: number }>(res)[0]
  return r ? Number(r.id) : null
}

export async function getFlowMessage(companyId: number, id: number): Promise<FlowMessageRow | null> {
  const res = await db.execute(sql`SELECT ${COLUMNS} FROM flow_messages WHERE id = ${id} AND "companyId" = ${companyId}`)
  const r = rowsOf<RawRow>(res)[0]
  return r ? toRow(r) : null
}

/** Propositions en attente du pro, plus anciennes d'abord. */
export async function listProposed(companyId: number, kinds: FlowKind[]): Promise<FlowMessageRow[]> {
  const res = await db.execute(sql`
    SELECT ${COLUMNS} FROM flow_messages
    WHERE "companyId" = ${companyId} AND status = 'proposed' AND kind IN (${sql.join(kinds.map((k) => sql`${k}`), sql`, `)})
    ORDER BY created_at, id LIMIT 20`)
  return rowsOf<RawRow>(res).map(toRow)
}

/** L153 — les lignes bloquées (motif temporaire) passent après les autres : elles n'occupent pas la file. */
export async function listQueued(companyId: number, kinds: FlowKind[], limit: number): Promise<FlowMessageRow[]> {
  if (kinds.length === 0) return []
  const res = await db.execute(sql`
    SELECT ${COLUMNS} FROM flow_messages
    WHERE "companyId" = ${companyId} AND status = 'queued' AND kind IN (${sql.join(kinds.map((k) => sql`${k}`), sql`, `)})
    ORDER BY (reason IS NOT NULL), updated_at, id LIMIT ${limit}`)
  return rowsOf<RawRow>(res).map(toRow)
}

export async function countQueued(companyId: number, kind: FlowKind): Promise<number> {
  const res = await db.execute(sql`
    SELECT count(*)::int AS n FROM flow_messages WHERE "companyId" = ${companyId} AND kind = ${kind} AND status = 'queued'`)
  return Number(rowsOf<{ n: number }>(res)[0]?.n ?? 0)
}

/**
 * Prise ATOMIQUE d'un message avant envoi : un seul appelant passe à
 * « sending » (double clic, crons concurrents). Renvoie la ligne ou null.
 */
export async function claimFlowMessage(companyId: number, id: number, from: Array<"proposed" | "queued">, kinds: FlowKind[]): Promise<FlowMessageRow | null> {
  const res = await db.execute(sql`
    UPDATE flow_messages SET status = 'sending', updated_at = now()
    WHERE id = ${id} AND "companyId" = ${companyId}
      AND status IN (${sql.join(from.map((s) => sql`${s}`), sql`, `)})
      AND kind IN (${sql.join(kinds.map((k) => sql`${k}`), sql`, `)})
    RETURNING ${COLUMNS}`)
  const r = rowsOf<RawRow>(res)[0]
  return r ? toRow(r) : null
}

export async function finishFlowMessage(
  companyId: number,
  id: number,
  /** « proposed » / « queued » : motif temporaire, la ligne reprend sa place. */
  outcome: { status: "sent" | "failed" | "dismissed" | "proposed" | "queued"; channel?: string | null; reason?: string | null; providerMessageId?: string | null },
): Promise<void> {
  await db.execute(sql`
    UPDATE flow_messages SET status = ${outcome.status}, channel = ${outcome.channel ?? null}, reason = ${outcome.reason ?? null},
      provider_message_id = ${outcome.providerMessageId ?? null},
      sent_at = CASE WHEN ${outcome.status} = 'sent' THEN now() ELSE sent_at END, updated_at = now()
    WHERE id = ${id} AND "companyId" = ${companyId}`)
}

/** Refus du pro : seulement une proposition encore en attente. */
export async function dismissProposal(companyId: number, id: number): Promise<boolean> {
  const res = await db.execute(sql`
    UPDATE flow_messages SET status = 'dismissed', reason = 'declined', updated_at = now()
    WHERE id = ${id} AND "companyId" = ${companyId} AND status = 'proposed' RETURNING id`)
  return rowsOf(res).length > 0
}

/** Proposition d'offre acceptée : passage atomique proposed → sent (une seule fois). */
export async function acceptSeasonProposal(companyId: number, id: number, payload: Record<string, unknown>): Promise<boolean> {
  const res = await db.execute(sql`
    UPDATE flow_messages SET status = 'sent', sent_at = now(), updated_at = now(),
      payload = payload || ${JSON.stringify(payload)}::jsonb
    WHERE id = ${id} AND "companyId" = ${companyId} AND kind = 'season_offer' AND status = 'proposed' RETURNING id`)
  return rowsOf(res).length > 0
}

/**
 * Message d'une relance automatique L91 parti, en cours ou (`includeQueued`) en file depuis `days` jours.
 * Sans `remindersOnly` (relance au rythme, L153) : tous les types sauf le remerciement. Avec (relances L130,
 * L156) : entretien et clients absents seulement. Table absente = aucun message L91.
 */
export async function hasRecentRuleSend(
  companyId: number,
  contact: string,
  now: Date,
  days: number,
  { remindersOnly = false, includeQueued = true }: { remindersOnly?: boolean; includeQueued?: boolean } = {},
): Promise<boolean> {
  const ready = await db.execute(sql`SELECT to_regclass('automation_sends') IS NOT NULL AS ok`)
  if (rowsOf<{ ok: boolean }>(ready)[0]?.ok !== true) return false
  const since = new Date(now.getTime() - days * 86400000).toISOString()
  const res = await db.execute(sql`
    SELECT 1 FROM automation_sends
    WHERE "companyId" = ${companyId} AND contact = ${contact}
      AND ${remindersOnly ? sql`type IN ('maintenance', 'inactive')` : sql`type <> 'thanks'`}
      AND ((status = 'sent' AND sent_at >= ${since}) OR status = 'sending'
        ${includeQueued ? sql`OR (status = 'queued' AND created_at >= ${since})` : sql``})
    LIMIT 1`)
  return rowsOf(res).length > 0
}

/**
 * L153 — relance au rythme qui n'est jamais partie et ne partira pas (échec, écartée sans refus du pro,
 * proposition périmée) : elle ne bloque aucune autre relance.
 */
export const deadRhythm = (today: string) => sql`(coalesce(payload->>'rhythm', '') = 'true' AND (status = 'failed'
  OR (status = 'dismissed' AND coalesce(reason, '') <> 'declined')
  OR (status IN ('proposed', 'queued') AND coalesce(payload->>'dueBy', '9999') < ${today})))`

/** L153 — l'envoi automatique n'est plus autorisé : les relances au rythme en file redeviennent des propositions. */
export async function requeueRhythm(companyId: number): Promise<void> {
  await db.execute(sql`
    UPDATE flow_messages SET status = 'proposed', reason = NULL, updated_at = now()
    WHERE "companyId" = ${companyId} AND kind = 'followup' AND status = 'queued' AND payload->>'rhythm' = 'true'`)
}

/** L153 — l'envoi automatique d'entretien prime : la proposition au rythme en attente est retirée. */
export async function replaceRhythmProposals(companyId: number, contact: string): Promise<void> {
  await db.execute(sql`
    UPDATE flow_messages SET status = 'dismissed', reason = 'replaced', updated_at = now()
    WHERE "companyId" = ${companyId} AND contact = ${contact} AND kind = 'followup' AND status = 'proposed' AND payload->>'rhythm' = 'true'`)
}

/**
 * Une relance a-t-elle déjà été préparée ou envoyée à ce client dans les
 * 30 derniers jours ? (hors échecs et hors la ligne `exceptId`)
 */
export async function hasRecentFollowup(companyId: number, contact: string, now: Date, days: number, exceptId?: number): Promise<boolean> {
  const since = new Date(now.getTime() - days * 86400000).toISOString()
  const res = await db.execute(sql`
    SELECT 1 FROM flow_messages
    WHERE "companyId" = ${companyId} AND kind = 'followup' AND contact = ${contact}
      AND id <> ${exceptId ?? 0}
      AND NOT ${deadRhythm(now.toISOString().slice(0, 10))}
      AND (
        (status = 'sent' AND sent_at >= ${since})
        OR (status IN ('proposed', 'queued', 'sending', 'dismissed') AND created_at >= ${since})
      )
    LIMIT 1`)
  return rowsOf(res).length > 0 || hasRecentRuleSend(companyId, contact, now, days, { remindersOnly: true })
}

/** Une relance a-t-elle été ENVOYÉE (ou est en cours) à ce client dans les 30 jours ? */
export async function hasRecentFollowupSent(companyId: number, contact: string, now: Date, days: number, exceptId: number): Promise<boolean> {
  const since = new Date(now.getTime() - days * 86400000).toISOString()
  const res = await db.execute(sql`
    SELECT 1 FROM flow_messages
    WHERE "companyId" = ${companyId} AND kind = 'followup' AND contact = ${contact} AND id <> ${exceptId}
      AND ((status = 'sent' AND sent_at >= ${since}) OR status = 'sending')
    LIMIT 1`)
  return rowsOf(res).length > 0 || hasRecentRuleSend(companyId, contact, now, days, { remindersOnly: true, includeQueued: false })
}

/* -------------------------------- Désinscription ------------------------------- */

export async function isOptedOut(companyId: number, contact: string): Promise<boolean> {
  const res = await db.execute(sql`SELECT 1 FROM flow_opt_outs WHERE "companyId" = ${companyId} AND contact = ${contact} LIMIT 1`)
  if (rowsOf(res).length > 0) return true
  return (await listCampaignOptedOut(companyId)).has(contact)
}

export async function listOptedOut(companyId: number): Promise<Set<string>> {
  const res = await db.execute(sql`SELECT contact FROM flow_opt_outs WHERE "companyId" = ${companyId}`)
  const flow = rowsOf<{ contact: string }>(res).map((r) => r.contact)
  return new Set([...flow, ...(await listCampaignOptedOut(companyId))])
}

/**
 * Désinscrits des campagnes (L90, lecture seule), au format des clés Flow :
 * e-mail, sinon « tel:<mobile> ». Table absente (migration non appliquée) =
 * aucun ; toute autre erreur remonte (aucun envoi sur une lecture ratée).
 */
async function listCampaignOptedOut(companyId: number): Promise<Set<string>> {
  const ready = await db.execute(sql`SELECT to_regclass('client_campaign_unsubscribes') IS NOT NULL AS ok`)
  if (rowsOf<{ ok: boolean }>(ready)[0]?.ok !== true) return new Set()
  const res = await db.execute(sql`SELECT channel, contact FROM client_campaign_unsubscribes WHERE "companyId" = ${companyId}`)
  return new Set(rowsOf<{ channel: string; contact: string }>(res).map((r) => (r.channel === "sms" ? `tel:${r.contact}` : r.contact)))
}

export async function recordOptOut(companyId: number, contact: string): Promise<void> {
  await db.execute(sql`
    INSERT INTO flow_opt_outs ("companyId", contact)
    SELECT c.id, ${contact} FROM companies c WHERE c.id = ${companyId}
    ON CONFLICT ("companyId", contact) DO NOTHING`)
}

/* ---------------------------------- SMS ---------------------------------- */

/**
 * SMS offerts encore disponibles pour Flow (fiche : « dans les SMS offerts »).
 * La consommation offerts/achetés n'est pas séparée : Flow ne prend un SMS que
 * si le solde dépasse le total des SMS achetés, donc jamais un SMS acheté.
 */
export async function getOfferedSmsLeft(companyId: number): Promise<number> {
  const res = await db.execute(sql`SELECT balance, purchased FROM sms_credits WHERE "companyId" = ${companyId}`)
  const r = rowsOf<{ balance: number; purchased: number }>(res)[0]
  return r ? Math.max(0, Number(r.balance) - Number(r.purchased ?? 0)) : 0
}

/** Débit d'un SMS offert APRÈS un envoi réussi ; ne descend jamais sous les SMS achetés. */
export async function debitOneSms(companyId: number): Promise<boolean> {
  const res = await db.execute(sql`
    UPDATE sms_credits SET balance = balance - 1, "updatedAt" = now()
    WHERE "companyId" = ${companyId} AND balance > 0 AND balance > purchased RETURNING id`)
  return rowsOf(res).length > 0
}

/* ------------------------------ Entreprises / RDV ------------------------------ */

export type FlowCompany = { id: number; name: string; slug: string; timezone: string; city: string | null }

export async function getFlowCompany(companyId: number): Promise<FlowCompany | null> {
  const res = await db.execute(sql`SELECT id, name, slug, timezone, city FROM companies WHERE id = ${companyId}`)
  const r = rowsOf<FlowCompany>(res)[0]
  return r ? { ...r, id: Number(r.id) } : null
}

/** Entreprises actives avec leurs réglages Flow (défauts si aucune ligne). */
export async function listActiveCompanies(): Promise<Array<FlowCompany & FlowSettings>> {
  const res = await db.execute(sql`
    SELECT c.id, c.name, c.slug, c.timezone, c.city,
      COALESCE(s.weather_enabled, true) AS weather_enabled,
      COALESCE(s.followups_enabled, true) AS followups_enabled,
      COALESCE(s.followups_auto_send, false) AS followups_auto_send
    FROM companies c LEFT JOIN flow_automation_settings s ON s."companyId" = c.id
    WHERE c.status IN ('BETA', 'ACTIVE')
    ORDER BY c.id`)
  return rowsOf<FlowCompany & { weather_enabled: boolean; followups_enabled: boolean; followups_auto_send: boolean }>(res).map((r) => ({
    id: Number(r.id),
    name: r.name,
    slug: r.slug,
    timezone: r.timezone,
    city: r.city,
    weatherEnabled: r.weather_enabled,
    followupsEnabled: r.followups_enabled,
    followupsAutoSend: r.followups_auto_send,
  }))
}

export type UpcomingVisit = {
  id: number
  date: string
  startTime: string
  endTime: string
  name: string
  email: string
  phone: string
}

/** RDV confirmés chez le client entre deux dates (incluses). */
export async function listClientLocationVisits(companyId: number, fromYmd: string, toYmd: string): Promise<UpcomingVisit[]> {
  const res = await db.execute(sql`
    SELECT id, date::text AS date, "startTime" AS start_time, "endTime" AS end_time,
      "customerName" AS name, "customerEmail" AS email, "customerPhone" AS phone
    FROM bookings
    WHERE "companyId" = ${companyId} AND status = 'confirmed' AND location_type = 'client'
      AND date >= ${fromYmd} AND date <= ${toYmd}
    ORDER BY date, "startTime", id`)
  return rowsOf<{ id: number; date: string; start_time: string; end_time: string; name: string; email: string; phone: string }>(res).map((r) => ({
    id: Number(r.id),
    date: r.date,
    startTime: r.start_time,
    endTime: r.end_time,
    name: r.name,
    email: r.email,
    phone: r.phone,
  }))
}

/** RDV encore confirmé (relu avant l'envoi d'un message météo), avec son jeton de gestion. */
export async function getConfirmedVisit(
  companyId: number,
  bookingId: number,
): Promise<{ manageToken: string | null; date: string; startTime: string } | null> {
  const res = await db.execute(sql`
    SELECT "manageToken" AS manage_token, date::text AS date, "startTime" AS start_time FROM bookings
    WHERE id = ${bookingId} AND "companyId" = ${companyId} AND status = 'confirmed'`)
  const r = rowsOf<{ manage_token: string | null; date: string; start_time: string }>(res)[0]
  return r ? { manageToken: r.manage_token, date: r.date, startTime: r.start_time } : null
}

/** Proposition périmée (RDV passé ou déplacé, relance hors délai) : retirée sans envoi. */
export async function expireProposal(companyId: number, id: number): Promise<void> {
  await db.execute(sql`
    UPDATE flow_messages SET status = 'dismissed', reason = 'expired', updated_at = now()
    WHERE id = ${id} AND "companyId" = ${companyId} AND status = 'proposed'`)
}

/** Envois coupés en plein vol (délai de la fonction dépassé) : « failed » après 15 minutes. */
export async function releaseStaleSending(): Promise<void> {
  await db.execute(sql`
    UPDATE flow_messages SET status = 'failed', reason = 'interrupted', updated_at = now()
    WHERE status = 'sending' AND updated_at < now() - interval '15 minutes'`)
}

export type DoneService = {
  bookingId: number
  date: string
  serviceId: number
  serviceName: string
  name: string
  email: string
  phone: string
  /** Le client a-t-il un autre RDV (non annulé) après celui-ci ? */
  cameBack: boolean
}

/** Prestations terminées depuis `sinceYmd`, avec l'indicateur « revenu depuis ». */
export async function listDoneServices(companyId: number, sinceYmd: string): Promise<DoneService[]> {
  const res = await db.execute(sql`
    SELECT b.id AS booking_id, b.date::text AS date, i."serviceId" AS service_id, s.name AS service_name,
      b."customerName" AS name, b."customerEmail" AS email, b."customerPhone" AS phone,
      EXISTS (
        SELECT 1 FROM bookings l
        WHERE l."companyId" = ${companyId} AND l.status <> 'cancelled' AND l.id <> b.id
          AND lower(trim(l."customerEmail")) = lower(trim(b."customerEmail")) AND l.date > b.date
      ) AS came_back
    FROM bookings b
    JOIN booking_items i ON i."bookingId" = b.id
    JOIN services s ON s.id = i."serviceId" AND s."companyId" = ${companyId}
    WHERE b."companyId" = ${companyId} AND b.status = 'completed' AND b."isDemoData" = false AND b.date >= ${sinceYmd}
    ORDER BY b.date, b.id, i.id`)
  return rowsOf<{
    booking_id: number
    date: string
    service_id: number
    service_name: string
    name: string
    email: string
    phone: string
    came_back: boolean
  }>(res).map((r) => ({
    bookingId: Number(r.booking_id),
    date: r.date,
    serviceId: Number(r.service_id),
    serviceName: r.service_name,
    name: r.name,
    email: r.email,
    phone: r.phone,
    cameBack: Boolean(r.came_back),
  }))
}

/** Délais réglés par prestation (absence = défaut du pack). */
export async function getFollowupOverrides(companyId: number): Promise<Map<number, number | null>> {
  const res = await db.execute(sql`SELECT "serviceId" AS service_id, delay_months FROM flow_service_followups WHERE "companyId" = ${companyId}`)
  return new Map(rowsOf<{ service_id: number; delay_months: number | null }>(res).map((r) => [Number(r.service_id), r.delay_months == null ? null : Number(r.delay_months)]))
}

export type FormerClient = { name: string; email: string; phone: string; lastVisit: string }

/**
 * Anciens clients : au moins une prestation terminée, aucun RDV (non annulé)
 * depuis `idleSinceYmd` ni à venir. Regroupés par e-mail.
 */
export async function listFormerClients(companyId: number, idleSinceYmd: string): Promise<FormerClient[]> {
  const res = await db.execute(sql`
    SELECT max("customerName") AS name, lower(trim("customerEmail")) AS email, max("customerPhone") AS phone, max(date)::text AS "lastVisit"
    FROM bookings
    WHERE "companyId" = ${companyId} AND status <> 'cancelled' AND "isDemoData" = false AND trim("customerEmail") <> ''
    GROUP BY lower(trim("customerEmail"))
    HAVING bool_or(status = 'completed') AND max(date) < ${idleSinceYmd}
    ORDER BY 2`)
  return rowsOf<FormerClient>(res)
}

export async function getVisibleService(companyId: number, serviceId: number): Promise<{ id: number; name: string; priceCents: number } | null> {
  if (!Number.isInteger(serviceId) || serviceId <= 0) return null
  const res = await db.execute(sql`
    SELECT id, name, "basePriceCents" AS price FROM services WHERE id = ${serviceId} AND "companyId" = ${companyId} AND visible = true`)
  const r = rowsOf<{ id: number; name: string; price: number }>(res)[0]
  return r ? { id: Number(r.id), name: r.name, priceCents: Number(r.price) } : null
}
