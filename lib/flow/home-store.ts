import "server-only"

/**
 * L132 — lectures de la page d'accueil de Flow, TOUTES filtrées par `companyId`.
 * Journal = messages Flow envoyés (L130) + demandes d'avis envoyées (L128).
 * Table absente ou erreur : rien (la section est masquée), jamais d'erreur à l'écran.
 */
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { WEEK_DAYS, type WeekDoneCounts } from "./week-done"
import { bookings, flowJournal, flowMessages, flowSocialPosts } from "@/lib/db/schema"
import { FLOW_JOURNAL_MAX, type FlowJournalEntry } from "./home"
import type { FlowJournalKind } from "./pack"

/** `season_offer` = la proposition elle-même ; seuls les envois par client (`season`) sont racontés. */
const KIND: Record<string, FlowJournalKind> = { weather: "weather", followup: "followup", season: "season" }

async function safe<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run()
  } catch {
    console.error("[flow] home_read_skipped")
    return null
  }
}

export async function loadFlowJournal(companyId: number): Promise<FlowJournalEntry[]> {
  const [sent, reviews] = await Promise.all([
    safe(() =>
      db
        .select({ at: flowMessages.sentAt, kind: flowMessages.kind, name: flowMessages.recipientName })
        .from(flowMessages)
        // filtre `kind` avant la limite : les autres envois ne doivent pas évincer le journal
        .where(and(eq(flowMessages.companyId, companyId), eq(flowMessages.status, "sent"), isNotNull(flowMessages.sentAt), inArray(flowMessages.kind, Object.keys(KIND))))
        .orderBy(desc(flowMessages.sentAt))
        .limit(FLOW_JOURNAL_MAX),
    ),
    safe(() =>
      db
        .select({ at: flowJournal.createdAt, bookingId: flowJournal.bookingId })
        .from(flowJournal)
        .where(and(eq(flowJournal.companyId, companyId), eq(flowJournal.question, "review"), inArray(flowJournal.outcome, ["sent", "auto:sent"])))
        .orderBy(desc(flowJournal.createdAt))
        .limit(FLOW_JOURNAL_MAX),
    ),
  ])
  const ids = [...new Set((reviews ?? []).map((r) => r.bookingId))]
  const names = ids.length
    ? await safe(() =>
        db
          .select({ id: bookings.id, name: bookings.customerName })
          .from(bookings)
          .where(and(eq(bookings.companyId, companyId), inArray(bookings.id, ids))),
      )
    : null
  const nameOf = new Map((names ?? []).map((r) => [r.id, r.name]))
  return [
    ...(sent ?? []).flatMap((r) => (r.at && KIND[r.kind] ? [{ at: r.at, kind: KIND[r.kind], name: r.name }] : [])),
    ...(reviews ?? []).map((r) => ({ at: r.at, kind: "review" as const, name: nameOf.get(r.bookingId) ?? null })),
  ]
}

/** Dernière publication préparée : null = jamais, undefined = lecture impossible. */
export async function lastSocialPostAt(companyId: number): Promise<Date | null | undefined> {
  const rows = await safe(() =>
    db
      .select({ at: flowSocialPosts.createdAt })
      .from(flowSocialPosts)
      .where(eq(flowSocialPosts.companyId, companyId))
      .orderBy(desc(flowSocialPosts.createdAt))
      .limit(1),
  )
  return rows === null ? undefined : (rows[0]?.at ?? null)
}

const rowsOf = <T,>(res: unknown): T[] => ((res as { rows?: T[] } | null)?.rows ?? (Array.isArray(res) ? (res as T[]) : []))

/** L151 — « Cette semaine » : VRAIS comptes des 7 derniers jours, filtrés par `companyId`. Lecture en échec : 0. */
export async function loadWeekDoneCounts(companyId: number, now: Date): Promise<WeekDoneCounts> {
  const s = new Date(now.getTime() - WEEK_DAYS * 86_400_000).toISOString()
  const count = async (q: ReturnType<typeof sql>): Promise<number> =>
    (await safe(async () => Number(rowsOf<{ n: number }>(await db.execute(q))[0]?.n ?? 0))) ?? 0
  const [reviews, followups, emails, rain, posts] = await Promise.all([
    count(sql`SELECT count(*)::int AS n FROM flow_journal WHERE "companyId" = ${companyId} AND question = 'review' AND outcome IN ('sent', 'auto:sent') AND created_at >= ${s}`),
    count(sql`SELECT count(*)::int AS n FROM flow_messages WHERE "companyId" = ${companyId} AND kind = 'followup' AND status = 'sent' AND sent_at >= ${s}`),
    count(sql`SELECT count(*)::int AS n FROM flow_outreach WHERE "companyId" = ${companyId} AND status = 'sent' AND sent_at >= ${s}`),
    count(sql`SELECT count(*)::int AS n FROM flow_reschedules WHERE "companyId" = ${companyId} AND status = 'chosen' AND chosen_at >= ${s}`),
    count(sql`SELECT count(*)::int AS n FROM flow_social_posts WHERE "companyId" = ${companyId} AND status = 'published' AND "publishedAt" >= ${s}`),
  ])
  return { reviews, followups, emails, rain, posts }
}

/** L151 — noms (minuscules) des clients qui ont déjà reçu une demande d'avis. Table absente : aucun exclu. */
export async function loadReviewedNames(companyId: number): Promise<Set<string>> {
  const rows = await safe(() =>
    db
      .select({ name: bookings.customerName })
      .from(flowJournal)
      .innerJoin(bookings, and(eq(bookings.id, flowJournal.bookingId), eq(bookings.companyId, companyId)))
      .where(and(eq(flowJournal.companyId, companyId), eq(flowJournal.question, "review"), inArray(flowJournal.outcome, ["sent", "auto:sent"]))),
  )
  return new Set((rows ?? []).map((r) => (r.name ?? "").trim().toLowerCase()).filter(Boolean))
}
