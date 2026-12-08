import "server-only"

/**
 * L147 — lecture seule des missions et de « Ce que Flow vous a rapporté ».
 * Toutes les requêtes filtrent par `companyId` (celui de la session, fourni par l'appelant).
 * Rien n'est estimé : un compte qu'on ne sait pas lire vaut 0, un montant inconnu vaut null.
 */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { rowsOf } from "@/lib/flow/automation/store"
import { loadProspectSetup } from "@/lib/flow/prospects-store"
import { loadMeasuredSavingCents } from "@/lib/flow/conso-store"
import { hasUsableLead } from "./outreach"
import { buildMission, buildResults, nextCircleOf, pickMission, type Mission, type MissionCounts, type ResultsView } from "./missions"
import { getAgentPack, type ResultCounts } from "./pack"

const DAYS = 30
const since = (now: Date) => new Date(now.getTime() - DAYS * 86_400_000).toISOString()

/** Comptes par catégorie de prospection (une ligne par prospect FLOW de l'entreprise). */
async function countsByCategory(companyId: number): Promise<Map<string, MissionCounts>> {
  const rows = rowsOf<Record<string, number | string>>(
    await db.execute(sql`
      SELECT l."sourceMetadata"->>'category' AS category,
        count(*)::int AS found,
        count(*) FILTER (WHERE l.status = 'NEW' AND (o1.status = 'no_address' OR (o1.id IS NULL AND coalesce(l."sourceMetadata"->>'website', '') = '')))::int AS no_email,
        count(*) FILTER (WHERE o1.status = 'pending')::int AS waiting,
        count(*) FILTER (WHERE o1.status IN ('sending', 'sent'))::int AS contacted,
        count(*) FILTER (WHERE o2.status = 'pending')::int AS followups_pending,
        count(*) FILTER (WHERE o1.status = 'sent' AND o1.replied_at IS NULL AND l.status = 'CONTACTED' AND o2.id IS NULL)::int AS awaiting_relaunch,
        count(*) FILTER (WHERE o1.replied_at IS NOT NULL AND (o1.answer IS NULL OR o1.answer = 'call_back'))::int AS replied_unanswered,
        count(*) FILTER (WHERE o1.answer = 'interested' AND l.status NOT IN ('CLIENT', 'APPOINTMENT_BOOKED', 'LOST'))::int AS interested_open,
        count(*) FILTER (WHERE l.status = 'CLIENT')::int AS clients
      FROM leads l
      LEFT JOIN flow_outreach o1 ON o1."leadId" = l.id AND o1."companyId" = ${companyId} AND o1.step = 1
      LEFT JOIN flow_outreach o2 ON o2."leadId" = l.id AND o2."companyId" = ${companyId} AND o2.step = 2
      WHERE l."companyId" = ${companyId} AND l.source = 'FLOW' AND coalesce(l."sourceMetadata"->>'category', '') <> ''
      GROUP BY 1`),
  )
  const out = new Map<string, MissionCounts>()
  for (const r of rows) {
    const category = String(r.category)
    out.set(category, {
      found: Number(r.found),
      noEmail: Number(r.no_email),
      waiting: Number(r.waiting),
      contacted: Number(r.contacted),
      followupsPending: Number(r.followups_pending),
      awaitingRelaunch: Number(r.awaiting_relaunch),
      repliedUnanswered: Number(r.replied_unanswered),
      interestedOpen: Number(r.interested_open),
      clients: Number(r.clients),
      usable: await hasUsableLead(companyId, [category]),
    })
  }
  return out
}

/** Prospects contactés qui attendent une réponse notée (les plus récents d'abord). */
async function loadToAnswer(companyId: number, category: string): Promise<Array<{ id: number; name: string }>> {
  return rowsOf<{ id: number; name: string }>(
    await db.execute(sql`
      SELECT o.id, l."contactName" AS name FROM flow_outreach o JOIN leads l ON l.id = o."leadId" AND l."companyId" = ${companyId}
      WHERE o."companyId" = ${companyId} AND o.step = 1 AND o.status = 'sent' AND (o.answer IS NULL OR o.answer = 'call_back')
        AND l."sourceMetadata"->>'category' = ${category} AND l.status IN ('CONTACTED', 'NEW')
      ORDER BY o.id DESC LIMIT 5`),
  ).map((r) => ({ id: Number(r.id), name: r.name }))
}

/** Prospects sans e-mail public : à appeler (numéro public) ou à passer. */
async function loadNoEmail(companyId: number, category: string): Promise<Array<{ id: number; name: string; phone: string | null }>> {
  return rowsOf<{ id: number; name: string; phone: string | null }>(
    await db.execute(sql`
      SELECT l.id, l."contactName" AS name, l.phone FROM leads l
      LEFT JOIN flow_outreach o1 ON o1."leadId" = l.id AND o1."companyId" = ${companyId} AND o1.step = 1
      WHERE l."companyId" = ${companyId} AND l.source = 'FLOW' AND l.status = 'NEW' AND l."sourceMetadata"->>'category' = ${category}
        AND (o1.status = 'no_address' OR (o1.id IS NULL AND coalesce(l."sourceMetadata"->>'website', '') = ''))
      ORDER BY l.id DESC LIMIT 5`),
  ).map((r) => ({ id: Number(r.id), name: r.name, phone: r.phone ?? null }))
}

export type MissionView = Mission & {
  toAnswer: Array<{ id: number; name: string }>
  noEmailLeads: Array<{ id: number; name: string; phone: string | null }>
  sourceCategory: string | null
}

/** null : colonne absente (migration non appliquée) ou erreur de lecture — la page reste intacte. */
export async function loadMission(
  companyId: number,
  mode: "off" | "ask" | "auto",
  planProspectAngleKey: string | null,
): Promise<MissionView | null> {
  try {
    const pack = getAgentPack()
    const byCategory = await countsByCategory(companyId)
    const prospects = pack.angles.filter((a) => a.kind === "prospect" && a.category)
    const entries = prospects.flatMap((angle) => {
      const counts = byCategory.get(angle.category!)
      return counts ? [{ angle, counts }] : []
    })
    const planAngle = prospects.find((a) => a.key === planProspectAngleKey) ?? null
    const picked = pickMission(entries, planAngle)
    if (!picked) return null
    const setup = await loadProspectSetup(companyId, "")
    const next = nextCircleOf(picked.angle, pack, new Set(byCategory.keys()))
    const mission = buildMission({ angle: picked.angle, counts: picked.counts, mode, nextCircle: next, catalog: setup.catalog, pack })
    const toAnswer = picked.counts && picked.angle.category ? await loadToAnswer(companyId, picked.angle.category) : []
    const noEmailLeads = picked.counts && picked.counts.noEmail > 0 && picked.angle.category ? await loadNoEmail(companyId, picked.angle.category) : []
    return { ...mission, toAnswer, noEmailLeads, sourceCategory: picked.angle.category ?? null }
  } catch {
    return null
  }
}

const count = async (q: ReturnType<typeof sql>): Promise<number> => {
  try {
    return Number(rowsOf<{ n: number }>(await db.execute(q))[0]?.n ?? 0)
  } catch {
    return 0
  }
}

/** Les 30 derniers jours, vraies données seulement. */
export async function loadResultCounts(companyId: number, now: Date): Promise<ResultCounts> {
  const s = since(now)
  // Rendez-vous de clients relancés : même définition que `followupCounts` (réservation non annulée créée après l'envoi).
  const booked = await db
    .execute(sql`
      SELECT count(*)::int AS n, sum(b."totalCents")::int AS cents FROM bookings b
      WHERE b."companyId" = ${companyId} AND b.status <> 'cancelled' AND b."createdAt" >= ${s}
        AND EXISTS (SELECT 1 FROM flow_messages m WHERE m."companyId" = ${companyId} AND m.kind = 'followup' AND m.status = 'sent'
          AND m.sent_at >= ${s} AND trim(m.recipient_email) <> '' AND lower(trim(m.recipient_email)) = lower(trim(b."customerEmail")) AND b."createdAt" > m.sent_at)`)
    .then((r) => rowsOf<{ n: number; cents: number | null }>(r)[0])
    .catch(() => undefined)
  const [saved, partners, meetings, prices] = await Promise.all([
    count(sql`SELECT count(*)::int AS n FROM flow_reschedules WHERE "companyId" = ${companyId} AND status = 'chosen' AND chosen_at >= ${s}`),
    // Vraies dates de changement de statut du CRM (pas "updatedAt", qui bouge à chaque note).
    count(sql`
      SELECT count(*)::int AS n FROM leads l WHERE l."companyId" = ${companyId} AND l.status = 'CLIENT' AND l."convertedAt" >= ${s}
        AND EXISTS (SELECT 1 FROM flow_outreach o WHERE o."companyId" = ${companyId} AND o."leadId" = l.id AND o.sent_at IS NOT NULL)`),
    count(sql`
      SELECT count(*)::int AS n FROM leads l WHERE l."companyId" = ${companyId} AND l.status = 'APPOINTMENT_BOOKED' AND l."appointmentBookedAt" >= ${s}
        AND EXISTS (SELECT 1 FROM flow_outreach o WHERE o."companyId" = ${companyId} AND o."leadId" = l.id AND o.sent_at IS NOT NULL)`),
    // Le gain de L141 est simulé : on compte seulement les changements acceptés et non annulés, sans montant.
    count(sql`SELECT count(*)::int AS n FROM flow_price_changes WHERE "companyId" = ${companyId} AND applied_at >= ${s} AND undone_at IS NULL`),
  ])
  // L153 — réservations faites avec le code d'un jour creux, sans recompter celles déjà comptées en relance.
  const gap = await db
    .execute(sql`
      SELECT count(*)::int AS n, sum(b."totalCents")::int AS cents FROM bookings b
      WHERE b."companyId" = ${companyId} AND b.status IN ('confirmed', 'completed') AND b."createdAt" >= ${s}
        AND EXISTS (SELECT 1 FROM flow_messages g WHERE g."companyId" = ${companyId} AND g.kind = 'gap' AND g.status = 'sent'
          AND g.payload->>'promoCodeId' = b."promoCodeId"::text)
        AND NOT EXISTS (SELECT 1 FROM flow_messages m WHERE m."companyId" = ${companyId} AND m.kind = 'followup' AND m.status = 'sent'
          AND m.sent_at >= ${s} AND trim(m.recipient_email) <> '' AND lower(trim(m.recipient_email)) = lower(trim(b."customerEmail")) AND b."createdAt" > m.sent_at)`)
    .then((r) => rowsOf<{ n: number; cents: number | null }>(r)[0])
    .catch(() => undefined)
  const savings = await loadMeasuredSavingCents(companyId, new Date(s))
  const n = Number(booked?.n ?? 0)
  const gapBookings = Number(gap?.n ?? 0)
  return {
    ...(gapBookings > 0 ? { gapBookings, gapCents: Number(gap?.cents ?? 0) } : {}),
    ...(savings > 0 ? { productSavingCents: savings } : {}),
    followupBookings: n,
    followupCents: n > 0 && booked?.cents != null ? Number(booked.cents) : null,
    savedFromRain: saved,
    partners,
    partnerMeetings: meetings,
    priceChanges: prices,
  }
}

export async function loadResults(companyId: number, now: Date, missionNext: string | null): Promise<ResultsView | null> {
  try {
    return buildResults(await loadResultCounts(companyId, now), missionNext, getAgentPack())
  } catch {
    return null
  }
}
