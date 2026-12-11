import "server-only"

/**
 * L121 — accès base de la prospection pro. SQL paramétré, CHAQUE requête sur
 * une table de l'entreprise filtre par `companyId` (sauf la sélection
 * planifiée des relances dues, qui renvoie le companyId de chaque ligne et
 * dont chaque écriture refiltre par companyId). Tolérant à l'absence de la
 * migration (`prospectionSchemaReady`). Logs : identifiants seulement.
 */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import type { FoundCompany } from "./search-api"
import type { ProspectInput, FollowupState } from "./rules"
import type { ProspectStage } from "./stages"
import { FOLLOWUP_MIN_DAYS_BETWEEN } from "./stages"
import { SEARCH_CACHE_HOURS } from "./targets"

function rowsOf<T = Record<string, unknown>>(result: unknown): T[] {
  return ((result as { rows?: T[] }).rows ?? []) as T[]
}

const TABLES = ["prospects", "prospect_opt_outs", "prospect_searches"]

/** Les 3 tables existent-elles ? Erreur de lecture = non (fail-closed). */
export async function prospectionSchemaReady(): Promise<boolean> {
  try {
    const res = await db.execute(sql`
      SELECT count(*)::int AS n FROM information_schema.tables
      WHERE table_schema = current_schema() AND table_name IN (${sql.join(TABLES.map((t) => sql`${t}`), sql`, `)})`)
    return Number(rowsOf<{ n: number }>(res)[0]?.n ?? 0) === TABLES.length
  } catch {
    return false
  }
}

/* -------------------------------- Prospects -------------------------------- */

export type ProspectRow = {
  id: number
  companyId: number
  name: string
  target: string | null
  siret: string | null
  address: string | null
  contactName: string | null
  phone: string | null
  email: string | null
  stage: ProspectStage
  note: string | null
  nextAction: string | null
  nextActionDate: string | null
  followupEnabled: boolean
  followupDelayDays: number
  followupMessage: string | null
  quoteSentAt: Date | null
  followupDueAt: Date | null
  followupStatus: string | null
  followupReason: string | null
  followupSentAt: Date | null
  createdAt: Date
}

type RawProspect = {
  id: number
  companyId: number
  name: string
  target: string | null
  siret: string | null
  address: string | null
  contact_name: string | null
  phone: string | null
  email: string | null
  stage: ProspectStage
  note: string | null
  next_action: string | null
  next_action_date: string | null
  followup_enabled: boolean
  followup_delay_days: number
  followup_message: string | null
  quote_sent_at: string | Date | null
  followup_due_at: string | Date | null
  followup_status: string | null
  followup_reason: string | null
  followup_sent_at: string | Date | null
  created_at: string | Date
}

const COLUMNS = sql.raw(`id, "companyId", name, target, siret, address, contact_name, phone, email, stage, note, next_action,
  next_action_date::text AS next_action_date, followup_enabled, followup_delay_days, followup_message, quote_sent_at,
  followup_due_at, followup_status, followup_reason, followup_sent_at, created_at`)

/** Les colonnes `timestamp` (sans fuseau) sont écrites et relues en UTC. */
function date(v: string | Date | null): Date | null {
  if (v == null) return null
  if (v instanceof Date) return v
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${v.replace(" ", "T")}Z`)
}

function toRow(r: RawProspect): ProspectRow {
  return {
    id: Number(r.id),
    companyId: Number(r.companyId),
    name: r.name,
    target: r.target,
    siret: r.siret,
    address: r.address,
    contactName: r.contact_name,
    phone: r.phone,
    email: r.email,
    stage: r.stage,
    note: r.note,
    nextAction: r.next_action,
    nextActionDate: r.next_action_date,
    followupEnabled: Boolean(r.followup_enabled),
    followupDelayDays: Number(r.followup_delay_days),
    followupMessage: r.followup_message,
    quoteSentAt: date(r.quote_sent_at),
    followupDueAt: date(r.followup_due_at),
    followupStatus: r.followup_status,
    followupReason: r.followup_reason,
    followupSentAt: date(r.followup_sent_at),
    createdAt: date(r.created_at) ?? new Date(0),
  }
}

function iso(d: Date | null): string | null {
  return d ? d.toISOString() : null
}

export async function listProspects(companyId: number): Promise<ProspectRow[]> {
  const res = await db.execute(sql`
    SELECT ${COLUMNS} FROM prospects WHERE "companyId" = ${companyId}
    ORDER BY next_action_date NULLS LAST, updated_at DESC, id DESC LIMIT 500`)
  return rowsOf<RawProspect>(res).map(toRow)
}

export async function getProspect(companyId: number, id: number): Promise<ProspectRow | null> {
  if (!Number.isInteger(id) || id <= 0) return null
  const res = await db.execute(sql`SELECT ${COLUMNS} FROM prospects WHERE id = ${id} AND "companyId" = ${companyId}`)
  const r = rowsOf<RawProspect>(res)[0]
  return r ? toRow(r) : null
}

export type NewProspect = { name: string; target: string | null; siret: string | null; address: string | null }

/** Ajout (manuel ou depuis la recherche). Même SIRET déjà dans la liste → null. */
export async function insertProspect(companyId: number, p: NewProspect & Partial<ProspectInput>): Promise<number | null> {
  const res = await db.execute(sql`
    INSERT INTO prospects ("companyId", name, target, siret, address, contact_name, phone, email, note, next_action, next_action_date)
    SELECT c.id, ${p.name}, ${p.target}, ${p.siret}, ${p.address}, ${p.contactName ?? null}, ${p.phone ?? null}, ${p.email ?? null},
      ${p.note ?? null}, ${p.nextAction ?? null}, ${p.nextActionDate ?? null}
    FROM companies c WHERE c.id = ${companyId}
    ON CONFLICT ("companyId", siret) WHERE siret IS NOT NULL DO NOTHING
    RETURNING id`)
  const r = rowsOf<{ id: number }>(res)[0]
  return r ? Number(r.id) : null
}

/**
 * Mise à jour d'une fiche de l'entreprise. Les champs de relance ne sont
 * jamais écrasés pendant un envoi (« sending ») : le cron garde la main.
 */
export async function updateProspect(companyId: number, id: number, d: ProspectInput, f: FollowupState): Promise<boolean> {
  const res = await db.execute(sql`
    UPDATE prospects SET
      name = ${d.name}, target = ${d.target}, contact_name = ${d.contactName}, phone = ${d.phone}, email = ${d.email},
      address = ${d.address}, stage = ${d.stage}, note = ${d.note}, next_action = ${d.nextAction},
      next_action_date = ${d.nextActionDate}, followup_enabled = ${d.followupEnabled},
      followup_delay_days = ${d.followupDelayDays}, followup_message = ${d.followupMessage},
      quote_sent_at = CASE WHEN followup_status = 'sending' THEN quote_sent_at ELSE ${iso(f.quoteSentAt)}::timestamp END,
      followup_due_at = CASE WHEN followup_status = 'sending' THEN followup_due_at ELSE ${iso(f.followupDueAt)}::timestamp END,
      followup_reason = CASE WHEN followup_status = 'sending' THEN followup_reason ELSE ${f.followupReason} END,
      followup_status = CASE WHEN followup_status = 'sending' THEN followup_status ELSE ${f.followupStatus} END,
      updated_at = now()
    WHERE id = ${id} AND "companyId" = ${companyId}
    RETURNING id`)
  return rowsOf(res).length > 0
}

export async function deleteProspect(companyId: number, id: number): Promise<boolean> {
  if (!Number.isInteger(id) || id <= 0) return false
  const res = await db.execute(sql`DELETE FROM prospects WHERE id = ${id} AND "companyId" = ${companyId} RETURNING id`)
  return rowsOf(res).length > 0
}

export async function listProspectSirets(companyId: number): Promise<Set<string>> {
  const res = await db.execute(sql`SELECT siret FROM prospects WHERE "companyId" = ${companyId} AND siret IS NOT NULL`)
  return new Set(rowsOf<{ siret: string }>(res).map((r) => r.siret))
}

export type ProspectReminder = { id: number; name: string; nextAction: string | null; nextActionDate: string; stage: ProspectStage }

/** Actions prévues jusqu'à aujourd'hui (rappels de l'écran « Aujourd'hui »). */
export async function listDueReminders(companyId: number, todayYmd: string, limit = 3): Promise<{ items: ProspectReminder[]; total: number }> {
  const res = await db.execute(sql`
    SELECT id, name, next_action, next_action_date::text AS next_action_date, stage, count(*) OVER ()::int AS total
    FROM prospects
    WHERE "companyId" = ${companyId} AND next_action_date IS NOT NULL AND next_action_date <= ${todayYmd} AND stage <> 'client'
    ORDER BY next_action_date, id LIMIT ${limit}`)
  const rows = rowsOf<{ id: number; name: string; next_action: string | null; next_action_date: string; stage: ProspectStage; total: number }>(res)
  return {
    items: rows.map((r) => ({ id: Number(r.id), name: r.name, nextAction: r.next_action, nextActionDate: r.next_action_date, stage: r.stage })),
    total: Number(rows[0]?.total ?? 0),
  }
}

/* ------------------------------ Désinscriptions ------------------------------ */

export async function isProspectOptedOut(companyId: number, email: string): Promise<boolean> {
  const res = await db.execute(sql`SELECT 1 FROM prospect_opt_outs WHERE "companyId" = ${companyId} AND email = ${email} LIMIT 1`)
  return rowsOf(res).length > 0
}

/** Enregistre l'opposition (idempotent) et annule les relances encore prévues pour cette adresse. */
export async function recordProspectOptOut(companyId: number, email: string): Promise<void> {
  await db.execute(sql`
    INSERT INTO prospect_opt_outs ("companyId", email)
    SELECT c.id, ${email} FROM companies c WHERE c.id = ${companyId}
    ON CONFLICT ("companyId", email) DO NOTHING`)
  await db.execute(sql`
    UPDATE prospects SET followup_status = 'cancelled', followup_reason = 'opted_out', followup_due_at = NULL, updated_at = now()
    WHERE "companyId" = ${companyId} AND lower(email) = ${email} AND followup_status = 'pending'`)
}

/* --------------------------------- Recherches -------------------------------- */

export type CachedSearch = { id: number; queryKey: string; results: FoundCompany[] }

function parseResults(v: unknown): FoundCompany[] {
  const arr = typeof v === "string" ? (JSON.parse(v) as unknown) : v
  return Array.isArray(arr) ? (arr as FoundCompany[]) : []
}

/** Dernière recherche réussie de l'entreprise pour cette clé, de moins de 24 h. */
export async function findCachedSearch(companyId: number, queryKey: string, now: Date): Promise<CachedSearch | null> {
  const since = new Date(now.getTime() - SEARCH_CACHE_HOURS * 3_600_000).toISOString()
  const res = await db.execute(sql`
    SELECT id, query_key, results FROM prospect_searches
    WHERE "companyId" = ${companyId} AND query_key = ${queryKey} AND results IS NOT NULL AND created_at >= ${since}::timestamp
    ORDER BY created_at DESC, id DESC LIMIT 1`)
  const r = rowsOf<{ id: number; query_key: string; results: unknown }>(res)[0]
  return r ? { id: Number(r.id), queryKey: r.query_key, results: parseResults(r.results) } : null
}

/**
 * Réserve un appel à l'API si l'entreprise n'a pas atteint sa limite sur
 * l'heure glissante (une ligne = un appel, réussi ou non). Renvoie l'id ou null.
 */
export async function reserveSearchSlot(companyId: number, queryKey: string, now: Date, perHour: number): Promise<number | null> {
  const since = new Date(now.getTime() - 3_600_000).toISOString()
  const res = await db.execute(sql`
    INSERT INTO prospect_searches ("companyId", query_key, created_at)
    SELECT c.id, ${queryKey}, ${now.toISOString()}::timestamp FROM companies c
    WHERE c.id = ${companyId}
      AND (SELECT count(*) FROM prospect_searches s WHERE s."companyId" = ${companyId} AND s.created_at >= ${since}::timestamp) < ${perHour}
    RETURNING id`)
  const r = rowsOf<{ id: number }>(res)[0]
  return r ? Number(r.id) : null
}

export async function saveSearchResults(companyId: number, id: number, results: FoundCompany[]): Promise<void> {
  await db.execute(sql`
    UPDATE prospect_searches SET results = ${JSON.stringify(results)}::jsonb WHERE id = ${id} AND "companyId" = ${companyId}`)
}

/** Résultat d'une recherche récente de l'ENTREPRISE (jamais d'une autre) pour ce SIRET. */
export async function findCachedResultBySiret(companyId: number, siret: string, now: Date): Promise<{ result: FoundCompany; queryKey: string } | null> {
  const since = new Date(now.getTime() - SEARCH_CACHE_HOURS * 3_600_000).toISOString()
  const res = await db.execute(sql`
    SELECT query_key, results FROM prospect_searches
    WHERE "companyId" = ${companyId} AND results IS NOT NULL AND created_at >= ${since}::timestamp
    ORDER BY created_at DESC, id DESC LIMIT 50`)
  for (const r of rowsOf<{ query_key: string; results: unknown }>(res)) {
    const hit = parseResults(r.results).find((x) => x.siret === siret)
    if (hit) return { result: hit, queryKey: r.query_key }
  }
  return null
}

/* ------------------------------ Point de départ ------------------------------ */

export type CompanyOrigin = { lat: number | null; lng: number | null; address: string | null }

/** Coordonnées enregistrées (réglages de déplacement), sinon l'adresse à géocoder. */
export async function getCompanyOrigin(companyId: number): Promise<CompanyOrigin> {
  const res = await db.execute(sql`
    SELECT s."businessLat" AS lat, s."businessLng" AS lng, s."businessAddress" AS business_address,
      c.address, c."postalCode" AS postal_code, c.city
    FROM companies c LEFT JOIN settings s ON s."companyId" = c.id
    WHERE c.id = ${companyId} LIMIT 1`)
  const r = rowsOf<{ lat: unknown; lng: unknown; business_address: string | null; address: string | null; postal_code: string | null; city: string | null }>(res)[0]
  if (!r) return { lat: null, lng: null, address: null }
  const lat = r.lat == null ? Number.NaN : Number(r.lat)
  const lng = r.lng == null ? Number.NaN : Number(r.lng)
  const fallback = [r.address, [r.postal_code, r.city].filter(Boolean).join(" ")].map((s) => (s ?? "").trim()).filter(Boolean).join(", ")
  return {
    lat: Number.isFinite(lat) && lat !== 0 ? lat : null,
    lng: Number.isFinite(lng) && lng !== 0 ? lng : null,
    address: r.business_address?.trim() || fallback || null,
  }
}

/* ------------------------------ Relances (cron) ------------------------------ */

export type DueFollowup = { id: number; companyId: number; timezone: string }

/** Relances dues, toutes entreprises actives (chaque ligne porte son companyId). */
export async function listDueFollowups(now: Date, limit: number): Promise<DueFollowup[]> {
  const res = await db.execute(sql`
    SELECT p.id, p."companyId", c.timezone FROM prospects p JOIN companies c ON c.id = p."companyId"
    WHERE p.followup_status = 'pending' AND p.followup_due_at <= ${now.toISOString()}::timestamp
      AND c.status IN ('BETA', 'ACTIVE')
    ORDER BY p.followup_due_at, p.id LIMIT ${limit}`)
  return rowsOf<{ id: number; companyId: number; timezone: string }>(res).map((r) => ({ id: Number(r.id), companyId: Number(r.companyId), timezone: r.timezone }))
}

/**
 * Prise ATOMIQUE d'une relance (→ « sending ») : une seule passe l'obtient,
 * et seulement si elle est toujours due, activée, à l'étape « Devis envoyé ».
 */
export async function claimFollowup(companyId: number, id: number, now: Date): Promise<ProspectRow | null> {
  const res = await db.execute(sql`
    UPDATE prospects SET followup_status = 'sending', updated_at = now()
    WHERE id = ${id} AND "companyId" = ${companyId} AND followup_status = 'pending'
      AND followup_due_at <= ${now.toISOString()}::timestamp AND followup_enabled = true
      AND stage = 'quote_sent' AND email IS NOT NULL
    RETURNING ${COLUMNS}`)
  const r = rowsOf<RawProspect>(res)[0]
  return r ? toRow(r) : null
}

export async function finishFollowup(companyId: number, id: number, status: "sent" | "failed" | "cancelled", reason: string | null): Promise<void> {
  await db.execute(sql`
    UPDATE prospects SET followup_status = ${status}, followup_reason = ${reason},
      followup_sent_at = CASE WHEN ${status} = 'sent' THEN now() ELSE followup_sent_at END, updated_at = now()
    WHERE id = ${id} AND "companyId" = ${companyId} AND followup_status = 'sending'`)
}

/** Une relance a-t-elle été envoyée à cette adresse (même entreprise) dans les 30 derniers jours ? */
export async function hasRecentProspectFollowup(companyId: number, email: string, now: Date, exceptId: number): Promise<boolean> {
  const since = new Date(now.getTime() - FOLLOWUP_MIN_DAYS_BETWEEN * 86_400_000).toISOString()
  const res = await db.execute(sql`
    SELECT 1 FROM prospects
    WHERE "companyId" = ${companyId} AND lower(email) = ${email} AND id <> ${exceptId}
      AND ((followup_status = 'sent' AND followup_sent_at >= ${since}::timestamp) OR followup_status = 'sending')
    UNION ALL
    SELECT 1 FROM prospects
    WHERE "companyId" = ${companyId} AND id = ${exceptId} AND followup_sent_at >= ${since}::timestamp
    LIMIT 1`)
  return rowsOf(res).length > 0
}

/** Envois coupés en plein vol : « failed » après 15 minutes, JAMAIS renvoyés (résultat incertain). */
export async function releaseStaleProspectSending(): Promise<void> {
  await db.execute(sql`
    UPDATE prospects SET followup_status = 'failed', followup_reason = 'interrupted', updated_at = now()
    WHERE followup_status = 'sending' AND updated_at < now() - interval '15 minutes'`)
}

export type FollowupSender = { name: string; replyTo: string | null; address: string | null }

/** Identité de l'expéditeur : nom de l'entreprise, e-mail de réponse, adresse. */
export async function getFollowupSender(companyId: number): Promise<FollowupSender | null> {
  const res = await db.execute(sql`
    SELECT c.name, c.email, c.address, c."postalCode" AS postal_code, c.city,
      s."businessName" AS business_name, s."businessEmail" AS business_email
    FROM companies c LEFT JOIN settings s ON s."companyId" = c.id WHERE c.id = ${companyId} LIMIT 1`)
  const r = rowsOf<{ name: string; email: string | null; address: string | null; postal_code: string | null; city: string | null; business_name: string | null; business_email: string | null }>(res)[0]
  if (!r) return null
  const address = [r.address, [r.postal_code, r.city].filter(Boolean).join(" ")].map((s) => (s ?? "").trim()).filter(Boolean).join(", ")
  return { name: r.business_name?.trim() || r.name, replyTo: r.business_email?.trim() || r.email?.trim() || null, address: address || null }
}

/* ------------------------------ Kit de démarchage ------------------------------ */

export type KitCompany = { name: string; brandPrimary: string | null; phone: string | null; email: string | null; address: string | null; city: string | null }
export type KitService = { id: number; name: string; priceCents: number; description: string | null }

export async function getKitCompany(companyId: number): Promise<KitCompany | null> {
  const res = await db.execute(sql`
    SELECT c.name, c."brandPrimary" AS brand_primary, c.phone, c.email, c.address, c.city
    FROM companies c WHERE c.id = ${companyId} LIMIT 1`)
  const r = rowsOf<{ name: string; brand_primary: string | null; phone: string | null; email: string | null; address: string | null; city: string | null }>(res)[0]
  return r ? { name: r.name, brandPrimary: r.brand_primary, phone: r.phone, email: r.email, address: r.address, city: r.city } : null
}

/** Prestations visibles du catalogue de l'entreprise (prix repris tels quels). */
export async function listKitServices(companyId: number): Promise<KitService[]> {
  const res = await db.execute(sql`
    SELECT id, name, "basePriceCents" AS price, description FROM services
    WHERE "companyId" = ${companyId} AND visible = true ORDER BY "sortOrder", id LIMIT 30`)
  return rowsOf<{ id: number; name: string; price: number; description: string | null }>(res).map((r) => ({
    id: Number(r.id),
    name: r.name,
    priceCents: Number(r.price),
    description: r.description ?? null,
  }))
}
