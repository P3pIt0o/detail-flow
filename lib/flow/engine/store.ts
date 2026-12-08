import "server-only"

/**
 * L153 — accès base du moteur Flow : mesures réelles et journal unique. TOUTES les requêtes filtrent par
 * `companyId` (session ou cron, jamais le navigateur). Aucune table nouvelle.
 */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { deadRhythm, hasRecentRuleSend, rowsOf } from "@/lib/flow/automation/store"
import { firstNameOf } from "@/lib/flow/automation/rules"
import { formatInTenantTimeZone, tenantLocalToInstant } from "@/lib/notifications/schedule"
import { gapJournal, summarizeGaps } from "@/lib/flow/gaps/learning"
import { listGapOutcomes } from "@/lib/flow/gaps/store"
import { learnSlot, learnedSentence, type SendOutcome } from "./learning"
import { buildEngineJournal, type JournalEntry, type JournalLine } from "./rules"

/** Relances de rythme préparées (ou, avec `sentOnly`, parties) sur 7 jours. */
export async function countRhythmWeek(companyId: number, sentOnly = false): Promise<number> {
  const res = await db.execute(
    sentOnly
      ? sql`SELECT count(*)::int AS n FROM flow_messages WHERE "companyId" = ${companyId} AND kind = 'followup' AND payload->>'rhythm' = 'true'
          AND status = 'sent' AND sent_at >= now() - interval '7 days'`
      : sql`SELECT count(*)::int AS n FROM flow_messages WHERE "companyId" = ${companyId} AND kind = 'followup' AND payload->>'rhythm' = 'true'
          AND status IN ('proposed', 'queued', 'sending', 'sent') AND created_at >= now() - interval '7 days'`,
  )
  return Number(rowsOf<{ n: number }>(res)[0]?.n ?? 0)
}

/**
 * Une relance existe-t-elle pour ce client depuis son dernier passage ? Avec `rhythmToday` (date du jour) :
 * seulement une relance au rythme partie, encore en attente ou refusée par le pro.
 */
export async function hasFollowupSince(companyId: number, contact: string, sinceYmd: string, rhythmToday?: string): Promise<boolean> {
  const res = await db.execute(sql`
    SELECT 1 FROM flow_messages WHERE "companyId" = ${companyId} AND kind = 'followup' AND contact = ${contact}
      AND status <> 'failed' AND created_at >= ${sinceYmd}
      ${rhythmToday ? sql`AND payload->>'rhythm' = 'true' AND NOT ${deadRhythm(rhythmToday)}` : sql``} LIMIT 1`)
  return rowsOf(res).length > 0
}

export { hasRecentRuleSend }

const toOutcomes =(res: unknown): SendOutcome[] => rowsOf<{ sent_at: string | Date; ok: boolean }>(res).map((r) => ({ sentAt: new Date(r.sent_at), ok: r.ok === true }))

/** Relances de rythme parties : réussite = réservation non annulée créée dans les 30 jours qui suivent. */
export async function listRhythmOutcomes(companyId: number): Promise<SendOutcome[]> {
  return toOutcomes(
    await db.execute(sql`
      SELECT m.sent_at, EXISTS (SELECT 1 FROM bookings b WHERE b."companyId" = m."companyId" AND b.status <> 'cancelled'
        AND trim(m.recipient_email) <> '' AND lower(trim(b."customerEmail")) = lower(trim(m.recipient_email)) AND b."createdAt" > m.sent_at
        AND b."createdAt" <= m.sent_at + interval '30 days') AS ok
      FROM flow_messages m WHERE m."companyId" = ${companyId} AND m.kind = 'followup' AND m.payload->>'rhythm' = 'true'
        AND m.status = 'sent' AND m.sent_at >= now() - interval '180 days'`),
  )
}

/** Messages météo partis : réussite = rendez-vous décalé par le client au lieu d'être annulé. */
export async function listWeatherOutcomes(companyId: number): Promise<SendOutcome[]> {
  return toOutcomes(
    await db.execute(sql`
      SELECT m.sent_at, EXISTS (SELECT 1 FROM flow_reschedules r WHERE r."companyId" = m."companyId" AND r."bookingId" = m."bookingId" AND r.status = 'chosen') AS ok
      FROM flow_messages m WHERE m."companyId" = ${companyId} AND m.kind = 'weather' AND m.status = 'sent' AND m.sent_at >= now() - interval '180 days'`),
  )
}

/** Une source illisible (migration absente) ne vide pas le reste du journal. */
async function safe(run: () => Promise<JournalEntry[]>): Promise<JournalEntry[]> {
  try {
    return await run()
  } catch {
    console.error("[flow] journal_source_skipped")
    return []
  }
}

const who = (name: string | null | undefined) => firstNameOf(name) || "un client"

type AutoFlags = { rhythm?: boolean; gaps?: boolean }

const dayLabel = (ymd: string, tz: string, opts: Intl.DateTimeFormatOptions) => {
  const at = tenantLocalToInstant(ymd.slice(0, 10), "12:00", tz)
  return at ? formatInTenantTimeZone(at, tz, { ...opts, timeZone: tz }) : ymd
}

const productEntries = (companyId: number) =>
  safe(async () => {
    const res = await db.execute(sql`
      SELECT message, "createdAt" AS at FROM flow_product_alerts WHERE "companyId" = ${companyId} ORDER BY "createdAt" DESC LIMIT 10`)
    return rowsOf<{ message: string; at: string }>(res).map((r) => ({ at: new Date(r.at), text: r.message.replace(/ Vous économiseriez[^€]*€ par mois\./, "") }))
  })

/** Jours creux : le compte rendu des offres, ou seulement ce que Flow en a appris. */
const gapEntries = (companyId: number, tz: string, now: Date, auto: boolean, learnedOnly: boolean) =>
  safe(async () => {
    const rows = await listGapOutcomes(companyId)
    const lines: JournalEntry[] = learnedOnly
      ? []
      : gapJournal(rows, (d) => dayLabel(d, tz, { day: "numeric", month: "long" }), now, tz).map(({ at, text }) => ({ at, text }))
    const summary = summarizeGaps(rows, tz, now, auto)
    if (summary.learned) lines.push({ at: new Date(Math.max(...rows.map((r) => r.sentAt.getTime()))), text: `Jours creux : ${summary.sentence}` })
    return lines
  })

const sendLearnings = (companyId: number, tz: string, auto: AutoFlags) => [
  safe(async () => learned(await listRhythmOutcomes(companyId), tz, auto.rhythm === true, "Relances")),
  safe(async () => learned(await listWeatherOutcomes(companyId), tz, false, "Météo")),
]

/**
 * L156 — ce que « Ce que Flow a fait » (onglet Aujourd'hui) ajoute à ses envois : alertes produits et
 * apprentissages du moteur. Les envois et leurs réservations y figurent déjà.
 */
export async function loadEngineExtras(companyId: number, tz: string, now: Date, auto: AutoFlags = {}): Promise<JournalEntry[]> {
  const sources = await Promise.all([productEntries(companyId), gapEntries(companyId, tz, now, auto.gaps === true, true), ...sendLearnings(companyId, tz, auto)])
  return sources.flat()
}

export async function loadEngineJournal(companyId: number, tz: string, now: Date, auto: AutoFlags = {}): Promise<JournalLine[]> {
  const day = (ymd: string, opts: Intl.DateTimeFormatOptions) => dayLabel(ymd, tz, opts)
  const sources = await Promise.all([
    safe(async () => {
      const res = await db.execute(sql`
        SELECT m.recipient_name AS name, m.sent_at, bk.at AS booked_at, bk.date, bk.time
        FROM flow_messages m
        LEFT JOIN LATERAL (
          SELECT b."createdAt" AS at, b.date::text AS date, b."startTime" AS time FROM bookings b
          WHERE b."companyId" = ${companyId} AND b.status <> 'cancelled' AND trim(m.recipient_email) <> '' AND lower(trim(b."customerEmail")) = lower(trim(m.recipient_email))
            AND b."createdAt" > m.sent_at AND b."createdAt" <= m.sent_at + interval '30 days'
          ORDER BY b."createdAt" LIMIT 1
        ) bk ON true
        WHERE m."companyId" = ${companyId} AND m.kind = 'followup' AND m.status = 'sent' ORDER BY m.sent_at DESC LIMIT 15`)
      return rowsOf<{ name: string | null; sent_at: string; booked_at: string | null; date: string | null; time: string | null }>(res).flatMap((r) => [
        { at: new Date(r.sent_at), text: `Relance envoyée à ${who(r.name)}.` },
        ...(r.booked_at && r.date
          ? [{ at: new Date(r.booked_at), text: `${who(r.name)} a réservé ${day(r.date, { weekday: "long", day: "numeric", month: "long" })} à ${r.time} après la relance.` }]
          : []),
      ])
    }),
    safe(async () => {
      const res = await db.execute(sql`
        SELECT m.recipient_name AS name, m.sent_at, m.payload->>'weather' AS weather, r.chosen_at
        FROM flow_messages m
        LEFT JOIN flow_reschedules r ON r."companyId" = ${companyId} AND r."bookingId" = m."bookingId" AND r.status = 'chosen'
        WHERE m."companyId" = ${companyId} AND m.kind = 'weather' AND m.status = 'sent' ORDER BY m.sent_at DESC LIMIT 15`)
      return rowsOf<{ name: string | null; sent_at: string; weather: string | null; chosen_at: string | null }>(res).map((r) => {
        const cause = r.weather === "frost" ? "gel" : "pluie"
        return r.chosen_at
          ? { at: new Date(r.chosen_at), text: `Le rendez-vous de ${who(r.name)} a été décalé au lieu d'être annulé (${cause}).` }
          : { at: new Date(r.sent_at), text: `Message météo (${cause}) envoyé à ${who(r.name)}.` }
      })
    }),
    safe(async () => {
      const res = await db.execute(sql`
        SELECT b."customerName" AS name, o.updated_at AS at FROM notification_outbox o
        JOIN bookings b ON b.id = o."bookingId" AND b."companyId" = ${companyId}
        WHERE o."companyId" = ${companyId} AND o.type = 'review_request' AND o.status = 'sent' ORDER BY o.updated_at DESC LIMIT 15`)
      return rowsOf<{ name: string | null; at: string }>(res).map((r) => ({ at: new Date(r.at), text: `Demande d'avis envoyée à ${who(r.name)}.` }))
    }),
    productEntries(companyId),
    gapEntries(companyId, tz, now, auto.gaps === true, false),
    ...sendLearnings(companyId, tz, auto),
  ])
  return buildEngineJournal(sources.flat(), tz)
}

/** Apprentissage écrit en clair, daté du dernier envoi mesuré. */
function learned(rows: SendOutcome[], tz: string, auto: boolean, label: string): JournalEntry[] {
  const sentence = learnedSentence(learnSlot(rows, tz), auto)
  return sentence ? [{ at: new Date(Math.max(...rows.map((r) => r.sentAt.getTime()))), text: `${label} : ${sentence}` }] : []
}
