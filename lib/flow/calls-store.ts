import "server-only"

/**
 * Accès base de Flow (L128). Toute requête sur une table tenant filtre par
 * `companyId` ; le companyId vient toujours de la session (actions) ou de la
 * table des réglages (cron), jamais du navigateur.
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookingItems, bookings, clients, companies, flowCallRuns, flowCallSettings, flowJournal } from "@/lib/db/schema"
import { tenantPathUrl } from "@/lib/tenant-shared"
import { getSmsBalance, confirmSmsDebit } from "@/lib/sms/credits"
import { sendSms } from "@/lib/sms/send"
import { offerNextBookingNow, requestReviewNow } from "@/lib/notifications/outbox"
import { notificationsRuntimeEnabled } from "@/lib/notifications/runtime"
import { completedAtColumnExists } from "@/lib/notifications/completion"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getFlowPack } from "./pack"
import { getVoiceProvider } from "./voice"
import { agentGate } from "./agent/settings-store"
import { gatedCallSettings } from "./lines"
import {
  STREAK_OUTCOMES,
  askedQuestions,
  normalizeFlowSettings,
  pendingVisits,
  runFlowCallPass,
  type FlowAnswerDeps,
  type FlowPassDeps,
  type FlowPassResult,
  type FlowSettings,
  type FlowTenant,
  type FlowVisit,
} from "./calls"

function rowsOf<T>(result: unknown): T[] {
  return ((result as { rows?: T[] }).rows ?? []) as T[]
}

/** Les trois tables Flow existent-elles (migration appliquée) ? */
export async function flowSchemaReady(): Promise<boolean> {
  try {
    const res = await db.execute(sql`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = ANY(current_schemas(false))
        AND table_name IN ('flow_call_settings', 'flow_call_runs', 'flow_journal')`)
    return rowsOf(res).length === 3
  } catch {
    return false
  }
}

type SettingsRow = typeof flowCallSettings.$inferSelect

const toSettings = (r: SettingsRow | undefined): FlowSettings =>
  normalizeFlowSettings(
    r && { enabled: r.enabled, mode: r.mode, callTime: r.callTime, inviteAnswered: r.inviteAnswered, retired: r.retiredQuestions, autoAnswers: r.autoAnswers },
  )

export async function getFlowSettings(companyId: number): Promise<FlowSettings> {
  const [row] = await db.select().from(flowCallSettings).where(eq(flowCallSettings.companyId, companyId)).limit(1)
  return toSettings(row)
}

export async function saveFlowSettings(companyId: number, s: FlowSettings): Promise<void> {
  const v = normalizeFlowSettings(s)
  const values = {
    enabled: v.enabled,
    mode: v.mode,
    callTime: v.callTime,
    inviteAnswered: v.inviteAnswered,
    retiredQuestions: v.retired,
    autoAnswers: v.autoAnswers as Record<string, string>,
    updatedAt: new Date(),
  }
  await db
    .insert(flowCallSettings)
    .values({ companyId, ...values })
    .onConflictDoUpdate({ target: flowCallSettings.companyId, set: values })
}

/** Lien absolu vers /admin/flow du tenant (null sans domaine racine). */
function checkinUrl(slug: string | null): string | null {
  if (!slug) return null
  const u = tenantPathUrl("/admin/flow", slug, process.env.NEXT_PUBLIC_ROOT_DOMAIN)
  return u.startsWith("https://") ? u : null
}

const appendLine = (col: typeof bookings.notes | typeof clients.notes, line: string) =>
  sql`CASE WHEN ${col} IS NULL OR ${col} = '' THEN ${line} ELSE ${col} || ${"\n"} || ${line} END`

export const flowAnswerDeps: FlowAnswerDeps = {
  async visit(companyId, bookingId) {
    if (!Number.isInteger(bookingId) || bookingId <= 0) return null
    const [b] = await db
      .select({ id: bookings.id, name: bookings.customerName, email: bookings.customerEmail, phone: bookings.customerPhone, status: bookings.status })
      .from(bookings)
      .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, companyId)))
      .limit(1)
    if (!b) return null
    const items = await db.select({ name: bookingItems.serviceName }).from(bookingItems).where(eq(bookingItems.bookingId, b.id))
    return {
      id: b.id,
      customerName: b.name,
      customerEmail: b.email,
      customerPhone: b.phone,
      label: [...new Set(items.map((i) => i.name))].join(", "),
      completed: b.status === "completed",
    }
  },
  settings: getFlowSettings,
  saveSettings: saveFlowSettings,
  async claimAnswer(companyId, bookingId, question, answer, o) {
    const rows = await db
      .insert(flowJournal)
      .values({ companyId, bookingId, question, answer, note: o.note ?? null, auto: o.auto === true, followUpAt: o.followUpAt ?? null })
      .onConflictDoNothing()
      .returning({ id: flowJournal.id })
    return rows[0]?.id ?? null
  },
  async setOutcome(companyId, id, outcome) {
    await db.update(flowJournal).set({ outcome }).where(and(eq(flowJournal.id, id), eq(flowJournal.companyId, companyId)))
  },
  async releaseAnswer(companyId, id) {
    await db.delete(flowJournal).where(and(eq(flowJournal.id, id), eq(flowJournal.companyId, companyId)))
  },
  async recentManual(companyId, question) {
    const rows = await db
      .select({ answer: flowJournal.answer })
      .from(flowJournal)
      .where(
        and(
          eq(flowJournal.companyId, companyId),
          eq(flowJournal.question, question),
          eq(flowJournal.auto, false),
          inArray(flowJournal.outcome, STREAK_OUTCOMES),
        ),
      )
      .orderBy(desc(flowJournal.createdAt), desc(flowJournal.id))
      .limit(3)
    return rows.map((r) => r.answer)
  },
  async answered(companyId, bookingIds) {
    if (bookingIds.length === 0) return []
    return db
      .select({ bookingId: flowJournal.bookingId, question: flowJournal.question })
      .from(flowJournal)
      .where(and(eq(flowJournal.companyId, companyId), inArray(flowJournal.bookingId, bookingIds)))
  },
  async addNote(companyId, visit, note) {
    const line = `Flow : ${note}`
    await db
      .update(bookings)
      .set({ notes: appendLine(bookings.notes, line), updatedAt: new Date() })
      .where(and(eq(bookings.id, visit.id), eq(bookings.companyId, companyId)))
    const email = visit.customerEmail.trim().toLowerCase()
    const phone = visit.customerPhone.trim()
    const match = email
      ? sql`lower(${clients.email}) = ${email}`
      : phone
        ? eq(clients.phone, phone)
        : null
    if (!match) return
    const [client] = await db.select({ id: clients.id }).from(clients).where(and(eq(clients.companyId, companyId), match)).limit(1)
    if (!client) return
    await db
      .update(clients)
      .set({ notes: appendLine(clients.notes, line), updatedAt: new Date() })
      .where(and(eq(clients.id, client.id), eq(clients.companyId, companyId)))
  },
  requestReview: (companyId, bookingId) => requestReviewNow(companyId, bookingId),
  offerNextBooking: (companyId, bookingId) => offerNextBookingNow(companyId, bookingId, getFlowPack().calls.email),
  async hasUpcoming(companyId, visit) {
    const email = visit.customerEmail.trim().toLowerCase()
    const phone = visit.customerPhone.trim()
    const who = email
      ? sql`lower(${bookings.customerEmail}) = ${email}`
      : phone
        ? eq(bookings.customerPhone, phone)
        : null
    if (!who) return false
    const rows = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.companyId, companyId),
          inArray(bookings.status, ["confirmed", "pending_deposit"]),
          sql`${bookings.date} >= CURRENT_DATE`,
          sql`${bookings.id} <> ${visit.id}`,
          who,
        ),
      )
      .limit(1)
    return rows.length > 0
  },
}

/** SMS au propriétaire : droit `sms` (vérifié par sendSms), solde > 0, 1 crédit débité après envoi réussi. */
export async function sendOwnerSms(companyId: number, to: string, message: string): Promise<boolean> {
  const balance = await getSmsBalance(companyId).catch(() => null)
  if (!balance || balance.balance <= 0) return false
  const res = await sendSms({ to, message, companyId })
  if (!res.ok) return false
  await confirmSmsDebit(companyId)
  return true
}

/** Flow peut-il prévenir par SMS ce tenant (droit `sms` et solde > 0) ? Pour l'écran /admin/flow. */
export async function ownerSmsReady(companyId: number): Promise<boolean> {
  const [allowed, balance] = await Promise.all([
    canUseFeature(companyId, "sms").catch(() => false),
    getSmsBalance(companyId).catch(() => null),
  ])
  return allowed && (balance?.balance ?? 0) > 0
}

/** Mode « après chaque prestation » utilisable seulement si la colonne `bookings.completed_at` existe. */
export async function eachModeAvailable(): Promise<boolean> {
  return completedAtColumnExists().catch(() => false)
}

const tenantCols = {
  companyId: flowCallSettings.companyId,
  timezone: companies.timezone,
  phone: companies.phone,
  slug: companies.slug,
  row: flowCallSettings,
}

type TenantRow = { companyId: number; timezone: string; phone: string | null; slug: string; row: SettingsRow }

const toTenant = (r: TenantRow): FlowTenant => ({
  companyId: r.companyId,
  timezone: r.timezone,
  phone: r.phone,
  checkinUrl: checkinUrl(r.slug),
  settings: toSettings(r.row),
})

/**
 * L156 — avis ou rappels réglés sur « Me demande » ou « Arrêté » : leur « oui » automatique ne part plus.
 * Réglage illisible : prudence, la question est posée au lieu d'envoyer.
 */
async function gated(companyId: number, settings: FlowSettings): Promise<FlowSettings> {
  const chosen = await agentGate(companyId)
    .then((g) => g.chosen)
    .catch(() => ({ reviews: "ask" as const, followups: "ask" as const }))
  return gatedCallSettings(settings, chosen.reviews, chosen.followups)
}

const gatedTenant = async (t: FlowTenant): Promise<FlowTenant> => ({ ...t, settings: await gated(t.companyId, t.settings) })

export const passDeps = (): FlowPassDeps => ({
  voice: getVoiceProvider(),
  answers: flowAnswerDeps,
  async enabledTenants() {
    const rows = await db
      .select(tenantCols)
      .from(flowCallSettings)
      .innerJoin(companies, eq(companies.id, flowCallSettings.companyId))
      .where(eq(flowCallSettings.enabled, true))
    return Promise.all(rows.map((r) => gatedTenant(toTenant(r))))
  },
  async completedVisits(companyId, localDate) {
    // completed_at vient d'une migration séparée : absente => mode « après chaque prestation » inactif.
    const completedAt = (await completedAtColumnExists()) ? sql`completed_at` : sql`NULL AS completed_at`
    const res = await db.execute(sql`
      SELECT id, ${completedAt} FROM bookings
      WHERE "companyId" = ${companyId} AND status = 'completed' AND date = ${localDate}
      ORDER BY id`)
    return rowsOf<{ id: number; completed_at: string | Date | null }>(res).map((r) => ({
      id: Number(r.id),
      completedAt: r.completed_at ? new Date(r.completed_at) : null,
    }))
  },
  async claimRun(companyId, key, bookingIds) {
    const rows = await db
      .insert(flowCallRuns)
      .values({ companyId, runKey: key, bookingIds })
      .onConflictDoNothing()
      .returning({ id: flowCallRuns.id })
    return rows[0]?.id ?? null
  },
  async finishRun(companyId, runId, status, retryAt) {
    await db
      .update(flowCallRuns)
      .set({ status, retryAt, updatedAt: new Date() })
      .where(and(eq(flowCallRuns.id, runId), eq(flowCallRuns.companyId, companyId)))
  },
  async dueRetries(now) {
    const rows = await db
      .select({ runId: flowCallRuns.id, bookingIds: flowCallRuns.bookingIds, ...tenantCols })
      .from(flowCallRuns)
      .innerJoin(flowCallSettings, eq(flowCallSettings.companyId, flowCallRuns.companyId))
      .innerJoin(companies, eq(companies.id, flowCallRuns.companyId))
      .where(and(eq(flowCallSettings.enabled, true), eq(flowCallRuns.attempts, 1), isNotNull(flowCallRuns.retryAt), lte(flowCallRuns.retryAt, now)))
    return Promise.all(rows.map(async (r) => ({ runId: r.runId, bookingIds: r.bookingIds, tenant: await gatedTenant(toTenant(r)) })))
  },
  async claimRetry(companyId, runId, now) {
    const rows = await db
      .update(flowCallRuns)
      .set({ attempts: 2, retryAt: null, updatedAt: new Date() })
      .where(and(eq(flowCallRuns.id, runId), eq(flowCallRuns.companyId, companyId), eq(flowCallRuns.attempts, 1), lte(flowCallRuns.retryAt, now)))
      .returning({ id: flowCallRuns.id })
    return rows.length > 0
  },
  async dueFollowUps(now) {
    const rows = await db
      .select({ id: flowJournal.id, companyId: flowJournal.companyId, phone: companies.phone, customerName: bookings.customerName, outcome: flowJournal.outcome })
      .from(flowJournal)
      .innerJoin(flowCallSettings, and(eq(flowCallSettings.companyId, flowJournal.companyId), eq(flowCallSettings.enabled, true)))
      .innerJoin(companies, eq(companies.id, flowJournal.companyId))
      .innerJoin(bookings, and(eq(bookings.id, flowJournal.bookingId), eq(bookings.companyId, flowJournal.companyId)))
      .where(and(eq(flowJournal.question, "follow_up"), isNotNull(flowJournal.followUpAt), lte(flowJournal.followUpAt, now), isNull(flowJournal.followUpSentAt)))
      .orderBy(asc(flowJournal.followUpAt))
      .limit(200)
    return rows.map((r) => ({ id: r.id, companyId: r.companyId, phone: r.phone, customerName: r.customerName, url: null, outcome: r.outcome }))
  },
  async claimFollowUp(companyId, id) {
    const rows = await db
      .update(flowJournal)
      .set({ followUpSentAt: new Date() })
      .where(and(eq(flowJournal.id, id), eq(flowJournal.companyId, companyId), isNull(flowJournal.followUpSentAt)))
      .returning({ id: flowJournal.id })
    return rows.length > 0
  },
  async releaseFollowUp(companyId, id, outcome) {
    await db
      .update(flowJournal)
      .set(outcome === "abandoned" ? { outcome } : { outcome, followUpSentAt: null })
      .where(and(eq(flowJournal.id, id), eq(flowJournal.companyId, companyId)))
  },
  sendOwnerSms,
})

/**
 * Passe cron Flow. Même interrupteur que les notifications du cron
 * (NOTIFICATIONS_ENABLED ≠ "true" => aucun accès base) ; sans migration, rien.
 */
export async function processFlowCalls(now: Date = new Date()): Promise<{ ran: boolean; reason?: string } & Partial<FlowPassResult>> {
  if (!notificationsRuntimeEnabled()) return { ran: false, reason: "disabled" }
  if (!(await flowSchemaReady())) return { ran: false, reason: "migration_pending" }
  return { ran: true, ...(await runFlowCallPass(now, passDeps())) }
}

/* ------------------------------ Écran /admin/flow ------------------------------ */

export type CheckinItem = FlowVisit & { questions: string[]; canFollowUp: boolean }

/** Prestations des passages des 3 derniers jours encore à faire le point (tenant seul). */
export async function listPendingCheckins(companyId: number, now: Date = new Date()): Promise<CheckinItem[]> {
  const since = new Date(now.getTime() - 3 * 86400000)
  const runs = await db
    .select({ bookingIds: flowCallRuns.bookingIds })
    .from(flowCallRuns)
    .where(and(eq(flowCallRuns.companyId, companyId), sql`${flowCallRuns.createdAt} >= ${since}`))
  const ids = [...new Set(runs.flatMap((r) => (Array.isArray(r.bookingIds) ? r.bookingIds : [])).filter(Number.isInteger))]
  if (ids.length === 0) return []
  const s = await gated(companyId, await getFlowSettings(companyId))
  const asked = askedQuestions(s)
  const pending = await pendingVisits(flowAnswerDeps, companyId, ids, asked)
  const done = new Set((await flowAnswerDeps.answered(companyId, pending)).map((r) => `${r.bookingId}:${r.question}`))
  const out: CheckinItem[] = []
  for (const id of pending.slice(0, 20)) {
    const v = await flowAnswerDeps.visit(companyId, id)
    if (v?.completed) {
      out.push({ ...v, questions: asked.filter((q) => !done.has(`${id}:${q}`)), canFollowUp: !(await flowAnswerDeps.hasUpcoming(companyId, v)) })
    }
  }
  return out
}
