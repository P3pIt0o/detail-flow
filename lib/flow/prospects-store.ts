/**
 * L126 — Accès base de la prospection Flow.
 *
 * SÉCURITÉ : `companyId` est TOUJOURS fourni par l'appelant depuis
 * `requireCompanyMember()` (jamais du navigateur). Chaque requête filtre par ce
 * `companyId` ; un identifiant de prospect reçu du navigateur est re-vérifié
 * (même entreprise ET source Flow) avant toute écriture.
 *
 * `leads.kind` reste hors du schéma Drizzle (décision L125) : écrite en SQL brut.
 */

import { and, desc, eq, inArray, lte, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { flowProspectDays, leadActivities, leads } from "@/lib/db/schema"
import { normalizePhone } from "@/lib/admin/client-crm"
import type { CatalogItem, StoredProspect } from "./angles"
import { PROSPECT_FOLLOW_UP_DAYS, PROSPECT_LIST_LIMIT, type FoundProspect, type ProspectStatus } from "./prospects"
import type { Point } from "./tour"

type Exec = typeof db

const rowsOf = <T>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (Array.isArray(r) ? (r as T[]) : []))

/** Migration L126 (quota) ET L125 (leads.kind) appliquées. Ne lève jamais. */
export async function prospectsReady(exec: Exec = db): Promise<boolean> {
  try {
    await exec.execute(sql`select 1 from flow_prospect_days where false`)
    await exec.execute(sql`select "kind" from leads where false`)
    return true
  } catch {
    return false
  }
}

/**
 * Réserve atomiquement une recherche pour (entreprise, jour). true si la place est
 * prise, false si le quota est atteint, "error" sur une panne (rien consommé).
 */
export async function reserveProspectSearch(companyId: number, day: string, max: number, exec: Exec = db): Promise<boolean | "error"> {
  if (!(max > 0)) return false
  try {
    const rows = await exec
      .insert(flowProspectDays)
      .values({ companyId, day, searches: 1 })
      .onConflictDoUpdate({
        target: [flowProspectDays.companyId, flowProspectDays.day],
        set: { searches: sql`${flowProspectDays.searches} + 1`, updatedAt: new Date() },
        setWhere: sql`${flowProspectDays.searches} < ${max}`,
      })
      .returning({ id: flowProspectDays.id })
    return rows.length > 0
  } catch (err) {
    console.error("[flow] réservation de recherche impossible", err)
    return "error"
  }
}

/** Rend une recherche réservée (échec de Google) : jamais sous zéro, filtré par entreprise et par jour. */
export async function releaseProspectSearch(companyId: number, day: string, exec: Exec = db): Promise<void> {
  try {
    await exec
      .update(flowProspectDays)
      .set({ searches: sql`greatest(${flowProspectDays.searches} - 1, 0)`, updatedAt: new Date() })
      .where(and(eq(flowProspectDays.companyId, companyId), eq(flowProspectDays.day, day)))
  } catch (err) {
    console.error("[flow] remise de recherche impossible", err)
  }
}

/** Recherches restantes aujourd'hui ; null si la lecture échoue (le serveur garde le dernier mot à la réservation). */
export async function remainingSearches(companyId: number, day: string, max: number, exec: Exec = db): Promise<number | null> {
  try {
    const [r] = await exec
      .select({ n: flowProspectDays.searches })
      .from(flowProspectDays)
      .where(and(eq(flowProspectDays.companyId, companyId), eq(flowProspectDays.day, day)))
      .limit(1)
    return Math.max(0, max - (r?.n ?? 0))
  } catch {
    return null
  }
}

export type ProspectSetup = {
  center: Point | null
  address: string | null
  business: string
  businessCity: string | null
  mobile: boolean
  catalog: CatalogItem[]
}

const num = (v: unknown) => (v == null || v === "" ? Number.NaN : Number(v))

/** Adresse de départ, nom, ville, déplacement et catalogue visible (prix réels) du tenant. */
export async function loadProspectSetup(companyId: number, fallbackName: string, exec: Exec = db): Promise<ProspectSetup> {
  const s = rowsOf<Record<string, unknown>>(
    await exec.execute(sql`select s."businessLat" as lat, s."businessLng" as lng, s."businessAddress" as address,
      s."businessName" as name, nullif(to_jsonb(s)->>'workshop_city', '') as city,
      to_jsonb(s)->>'mobile_service_enabled' as mobile
      from settings s where s."companyId" = ${companyId} limit 1`),
  )[0]
  const services = rowsOf<{ name: string; base: number | null; minp: number | null; maxp: number | null }>(
    await exec.execute(sql`select sv.name, sv."basePriceCents" as base,
      (select min(sp."priceCents") from service_prices sp where sp."serviceId" = sv.id and sp."priceCents" > 0) as minp,
      (select max(sp."priceCents") from service_prices sp where sp."serviceId" = sv.id and sp."priceCents" > 0) as maxp
      from services sv where sv."companyId" = ${companyId} and sv.visible = true order by sv."sortOrder", sv.id`),
  )
  const catalog: CatalogItem[] = []
  for (const r of services) {
    const prices = [Number(r.base), Number(r.minp), Number(r.maxp)].filter((p) => Number.isInteger(p) && p > 0)
    if (!prices.length || typeof r.name !== "string" || !r.name.trim()) continue
    const min = Math.min(...prices)
    catalog.push({ name: r.name.trim(), priceCents: min, fromPrice: prices.some((p) => p !== min) })
  }
  const lat = num(s?.lat)
  const lng = num(s?.lng)
  const name = typeof s?.name === "string" ? s.name.trim() : ""
  return {
    center: Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null,
    address: typeof s?.address === "string" && s.address.trim() ? s.address.trim() : null,
    business: name || fallbackName,
    businessCity: typeof s?.city === "string" && s.city.trim() ? s.city.trim() : null,
    // Même règle que lib/booking/location.ts : NULL ou absent = le pro se déplace.
    mobile: s?.mobile !== "false",
    catalog,
  }
}

/**
 * Ajoute les lieux trouvés au CRM du tenant : prospect pro, source Flow, statut
 * Nouveau. Déjà présent (même place_id Flow ou même téléphone dans l'entreprise)
 * → non ajouté. null si le schéma n'est pas prêt.
 */
export async function saveFoundProspects(
  companyId: number,
  categoryId: string,
  found: FoundProspect[],
  exec: Exec = db,
): Promise<{ added: number; existing: number } | null> {
  let added = 0
  let existing = 0
  try {
    for (const p of found) {
      const phoneNorm = normalizePhone(p.phone)
      const inserted = await exec.transaction(async (tx) => {
        const dup = rowsOf(
          await tx.execute(sql`select id from leads where "companyId" = ${companyId} and (
            ("source" = 'FLOW' and "sourceExternalId" = ${p.placeId})
            or (${phoneNorm}::text is not null and "phoneNormalized" = ${phoneNorm}::text)) limit 1`),
        )
        if (dup.length) return false
        const meta = { category: categoryId, city: p.city, distanceKm: p.distanceKm, website: p.website }
        const rows = rowsOf<{ id: number }>(
          await tx.execute(sql`insert into leads ("companyId", "status", "source", "contactName", "phone", "phoneNormalized",
              "sourceExternalId", "sourceChannel", "sourceMetadata", "kind")
            values (${companyId}, 'NEW', 'FLOW', ${p.name}, ${p.phone}, ${phoneNorm}, ${p.placeId}, 'google_places',
              ${JSON.stringify(meta)}::jsonb, 'pro')
            on conflict ("companyId", "source", "sourceExternalId") where "sourceExternalId" is not null do nothing
            returning id`),
        )
        const id = rows[0]?.id
        if (!id) return false
        await tx.insert(leadActivities).values({ companyId, leadId: Number(id), type: "CREATED", metadata: { source: "FLOW" } })
        return true
      })
      if (inserted) added++
      else existing++
    }
    return { added, existing }
  } catch (err) {
    console.error("[flow] prospects non enregistrés", err)
    return null
  }
}

const iso = (d: Date | null) => (d ? d.toISOString() : null)

/** Borne de sécurité des relances dues affichées (bien au-delà d'un usage normal). */
const PROSPECT_DUE_LIMIT = 500

/** Toutes les relances dues du tenant d'abord, puis les 50 prospects Flow les plus récents. */
export async function listFlowProspects(
  companyId: number,
  now: Date,
  o: { placeIds?: string[] } = {},
  exec: Exec = db,
): Promise<StoredProspect[]> {
  if (o.placeIds && o.placeIds.length === 0) return []
  const cols = {
    id: leads.id,
    name: leads.contactName,
    phone: leads.phone,
    status: leads.status,
    contactedAt: leads.contactedAt,
    nextFollowUpAt: leads.nextFollowUpAt,
    meta: leads.sourceMetadata,
  }
  const base = and(
    eq(leads.companyId, companyId),
    eq(leads.source, "FLOW"),
    o.placeIds ? inArray(leads.sourceExternalId, o.placeIds) : undefined,
  )
  // Toutes les relances dues (même anciennes) : l'action « Relancez N prospects » ouvre cette liste.
  const dueRows = await exec
    .select(cols)
    .from(leads)
    .where(and(base, eq(leads.status, "CONTACTED"), lte(leads.nextFollowUpAt, now)))
    .orderBy(leads.nextFollowUpAt, leads.id)
    .limit(PROSPECT_DUE_LIMIT)
  const recentRows = await exec.select(cols).from(leads).where(base).orderBy(desc(leads.createdAt), desc(leads.id)).limit(PROSPECT_LIST_LIMIT)
  const seen = new Set<number>()
  const rows = [...dueRows, ...recentRows].filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
  const list = rows.map((r) => {
    const m = (r.meta && typeof r.meta === "object" ? r.meta : {}) as Record<string, unknown>
    const due = r.status === "CONTACTED" && !!r.nextFollowUpAt && r.nextFollowUpAt.getTime() <= now.getTime()
    return {
      id: r.id,
      name: r.name,
      phone: r.phone,
      status: r.status,
      contactedAt: iso(r.contactedAt),
      nextFollowUpAt: iso(r.nextFollowUpAt),
      categoryId: typeof m.category === "string" ? m.category : null,
      city: typeof m.city === "string" ? m.city : null,
      distanceKm: typeof m.distanceKm === "number" ? m.distanceKm : null,
      website: typeof m.website === "string" ? m.website : null,
      due,
    }
  })
  return [...list.filter((p) => p.due), ...list.filter((p) => !p.due)]
}

/** Nombre de prospects Flow et de relances dues (carte de la page Flow). Ne lève jamais. */
export async function prospectCounts(companyId: number, now: Date, exec: Exec = db): Promise<{ total: number; due: number }> {
  try {
    const [r] = await exec
      .select({
        total: sql<number>`count(*)::int`,
        due: sql<number>`count(*) filter (where ${leads.status} = 'CONTACTED' and ${leads.nextFollowUpAt} <= ${now.toISOString()}::timestamp)::int`,
      })
      .from(leads)
      .where(and(eq(leads.companyId, companyId), eq(leads.source, "FLOW")))
    return { total: Number(r?.total ?? 0), due: Number(r?.due ?? 0) }
  } catch {
    return { total: 0, due: 0 }
  }
}

/**
 * Suivi d'un prospect Flow du tenant. « Contacté » : date enregistrée et relance
 * à J+3 ; autre statut : relance retirée. false si le prospect n'appartient pas
 * au tenant (ou n'est pas un prospect Flow).
 */
export async function markFlowProspect(
  companyId: number,
  leadId: number,
  status: ProspectStatus,
  now: Date,
  actorUserId: string | null = null,
  exec: Exec = db,
): Promise<{ nextFollowUpAt: Date | null } | null> {
  if (!Number.isInteger(leadId) || leadId <= 0) return null
  return exec.transaction(async (tx) => {
    const [lead] = await tx
      .select({ id: leads.id, status: leads.status })
      .from(leads)
      .where(and(eq(leads.id, leadId), eq(leads.companyId, companyId), eq(leads.source, "FLOW")))
      .limit(1)
    if (!lead) return null
    const next = status === "CONTACTED" ? new Date(now.getTime() + PROSPECT_FOLLOW_UP_DAYS * 86_400_000) : null
    const patch: Partial<typeof leads.$inferInsert> = { status, nextFollowUpAt: next, updatedAt: now }
    if (status === "CONTACTED") patch.contactedAt = now
    if (status === "APPOINTMENT_BOOKED") patch.appointmentBookedAt = now
    if (status === "CLIENT") patch.convertedAt = now
    if (status === "LOST") patch.lostAt = now
    await tx
      .update(leads)
      .set(patch)
      .where(and(eq(leads.id, leadId), eq(leads.companyId, companyId), eq(leads.source, "FLOW")))
    if (lead.status !== status) {
      await tx
        .insert(leadActivities)
        .values({ companyId, leadId, type: "STATUS_CHANGED", metadata: { from: lead.status, to: status }, createdByUserId: actorUserId })
    }
    await tx.insert(leadActivities).values({
      companyId,
      leadId,
      type: next ? "FOLLOW_UP_SET" : "FOLLOW_UP_CLEARED",
      metadata: next ? { at: next.toISOString() } : null,
      createdByUserId: actorUserId,
    })
    return { nextFollowUpAt: next }
  })
}
