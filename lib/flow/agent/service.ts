import "server-only"

/**
 * L137 — plan de la semaine d'UNE entreprise : création, validation, suivi,
 * bilan du vendredi et résumé du travail fait. `companyId` est fourni par
 * l'appelant serveur (session ou passe planifiée).
 */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { canUseFeature } from "@/lib/licensing/enforce"
import { outreachDomain } from "@/lib/brand"
import { loadProspectSetup } from "@/lib/flow/prospects-store"
import { localClock } from "@/lib/flow/calls"
import { rowsOf } from "@/lib/flow/automation/store"
import { addDaysYmd } from "@/lib/flow/automation/rules"
import { getAccount } from "@/lib/flow/social/store"
import { addOutcome } from "@/lib/flow/memory/model"
import { getMemory, saveMemory } from "@/lib/flow/memory/store"
import { getFlowProfile } from "@/lib/flow/server"
import { buildPlan, mondayOf, reviewSentence, type ActionKind } from "./plan"
import { ensureWeekPlan, getWeekPlan, listPlans, markExecuted, markOutcome, validatePlan, type WeekPlan } from "./plan-store"
import { getAgentSettings, type AgentSettings } from "./settings-store"
import { syncOutcomes } from "./outreach"
import { getAgentPack } from "./pack"

/** Autorisation « Prospection » du questionnaire L125 (vraie tant qu'il n'est pas rempli). */
export async function prospectingAllowed(companyId: number): Promise<boolean> {
  return (await getFlowProfile(companyId).catch(() => null))?.permissions.prospecting !== false
}

export async function loadSettings(companyId: number): Promise<AgentSettings> {
  return getAgentSettings(companyId, await prospectingAllowed(companyId))
}

/** Types d'actions possibles : automatisation active, droit de la formule et moyens en place. */
async function availableKinds(companyId: number, s: AgentSettings): Promise<Set<ActionKind>> {
  const kinds = new Set<ActionKind>(["manual"])
  if (s.modes.followups !== "off") kinds.add("followups")
  if (s.modes.reviews !== "off" && (await canUseFeature(companyId, "review_requests").catch(() => false))) kinds.add("reviews")
  if (s.modes.instagram !== "off" && (await getAccount(companyId).catch(() => null))) kinds.add("instagram")
  if (s.modes.prospecting !== "off" && outreachDomain()) kinds.add("prospect")
  return kinds
}

export type LocalNow = { date: string; week: string; weekday: number; minutes: number }

export function localNow(now: Date, timezone: string | null | undefined): LocalNow {
  const c = localClock(now, timezone || "Europe/Paris")
  return { date: c.date, week: mondayOf(c.date), weekday: new Date(`${c.date}T12:00:00Z`).getUTCDay(), minutes: c.minutes }
}

/**
 * Plan de la semaine en cours, créé à partir du lundi à l'heure réglée.
 * « Flow s'en occupe » le valide aussitôt. null : désactivé ou pas encore l'heure.
 */
export async function currentPlan(companyId: number, now: Date, timezone: string | null | undefined): Promise<WeekPlan | null> {
  const settings = await loadSettings(companyId)
  if (settings.modes.plan === "off") return null
  const clock = localNow(now, timezone)
  const existing = await getWeekPlan(companyId, clock.week)
  if (!existing && clock.weekday === 1 && clock.minutes < settings.knobs.planHour * 60) return null
  let plan =
    existing ??
    (await ensureWeekPlan(companyId, clock.week, async () => {
      await syncOutcomes(companyId)
      const [history, kinds, setup] = await Promise.all([listPlans(companyId), availableKinds(companyId, settings), loadProspectSetup(companyId, "")])
      return buildPlan(history, { kinds, catalog: setup.catalog, now }, getAgentPack())
    }))
  if (plan?.status === "proposed" && settings.modes.plan === "auto" && !settings.paused) {
    await acceptPlan(companyId, plan.id, [], now)
    plan = await getWeekPlan(companyId, clock.week)
  }
  return plan
}

/** « Je valide » : les idées à mener à la main commencent leur essai tout de suite. */
export async function acceptPlan(companyId: number, planId: number, removed: string[], now: Date): Promise<boolean> {
  if (!(await validatePlan(companyId, planId, removed))) return false
  const plan = (await listPlans(companyId)).find((p) => p.id === planId)
  for (const a of plan?.data.actions ?? []) {
    if (a.kind === "manual" && !a.removed) await markExecuted(companyId, planId, a.angle, now)
  }
  return true
}

/** Relances clients d'une semaine, et celles suivies d'une réservation. */
async function followupCounts(companyId: number, week: string): Promise<{ sent: number; booked: number }> {
  const [r] = rowsOf<{ sent: number; booked: number }>(
    await db.execute(sql`
      SELECT count(*)::int AS sent, count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM bookings b WHERE b."companyId" = ${companyId} AND b.status <> 'cancelled'
          AND lower(trim(b."customerEmail")) = lower(trim(m.recipient_email)) AND b."createdAt" > m.sent_at))::int AS booked
      FROM flow_messages m WHERE m."companyId" = ${companyId} AND m.kind = 'followup' AND m.status = 'sent'
        AND m.sent_at >= ${week} AND m.sent_at < ${addDaysYmd(week, 7)}`),
  )
  return { sent: Number(r?.sent ?? 0), booked: Number(r?.booked ?? 0) }
}

/** Relances parties pendant la semaine du plan ; un rendez-vous pris ensuite est un résultat. */
export async function trackFollowups(companyId: number, plan: WeekPlan, now: Date): Promise<void> {
  const action = plan.data.actions.find((a) => a.kind === "followups" && !a.removed)
  if (!action || plan.status !== "validated") return
  const r = await followupCounts(companyId, plan.week)
  if (r.sent > 0) await markExecuted(companyId, plan.id, action.angle, now)
  if (r.booked > 0) await markOutcome(companyId, plan.id, action.angle, "meeting")
}

/** Bilan de la semaine en une phrase. */
export async function weekReview(companyId: number, plan: WeekPlan, now: Date): Promise<string> {
  await syncOutcomes(companyId)
  const pack = getAgentPack()
  // Comptés sur la semaine (date d'envoi), quel que soit le plan d'origine, et par prospect.
  const end = addDaysYmd(plan.week, 7)
  const [r] = rowsOf<{ sent: number; relaunched: number; angles: number; angle: string | null }>(
    await db.execute(sql`
      SELECT count(*) FILTER (WHERE step = 1)::int AS sent, count(*) FILTER (WHERE step = 2)::int AS relaunched,
        count(DISTINCT angle) FILTER (WHERE step = 1)::int AS angles, max(angle) FILTER (WHERE step = 1) AS angle
      FROM flow_outreach WHERE "companyId" = ${companyId} AND status = 'sent' AND sent_day >= ${plan.week} AND sent_day < ${end}`),
  )
  const [answered] = rowsOf<{ n: number }>(
    await db.execute(sql`
      SELECT count(DISTINCT "leadId")::int AS n FROM flow_outreach
      WHERE "companyId" = ${companyId} AND replied_at >= ${plan.week} AND replied_at < ${end}`),
  )
  // shortcut: la date du statut CRM est approchée par "updatedAt" ; à remplacer si le CRM date ses statuts.
  const [prospects] = rowsOf<{ meetings: number; clients: number }>(
    await db.execute(sql`
      SELECT count(*)::int AS meetings, count(*) FILTER (WHERE l.status = 'CLIENT')::int AS clients FROM leads l
      WHERE l."companyId" = ${companyId} AND l.status IN ('APPOINTMENT_BOOKED', 'CLIENT')
        AND l."updatedAt" >= ${plan.week} AND l."updatedAt" < ${end}
        AND EXISTS (SELECT 1 FROM flow_outreach o WHERE o."companyId" = ${companyId} AND o."leadId" = l.id AND o.sent_at IS NOT NULL)`),
  )
  const followups = await followupCounts(companyId, plan.week)
  const history = await listPlans(companyId)
  const settings = await loadSettings(companyId)
  const setup = await loadProspectSetup(companyId, "")
  const next = buildPlan(history, { kinds: await availableKinds(companyId, settings), catalog: setup.catalog, now }, pack).actions.find((a) => a.isNew)
  const current = history.find((p) => p.id === plan.id) ?? plan
  // Actions menées à la main : le résultat noté par le pro.
  const byHand = current.data.actions.filter((a) => a.kind === "manual")
  const handClients = byHand.filter((a) => a.outcome === "client").length
  return reviewSentence(
    {
      sent: Number(r?.sent ?? 0),
      relaunched: Number(r?.relaunched ?? 0),
      target: Number(r?.angles) === 1 ? (pack.angles.find((a) => a.key === r?.angle)?.noun ?? null) : null,
      replies: Number(answered?.n ?? 0) + byHand.filter((a) => a.outcome === "reply").length,
      meetings: Number(prospects?.meetings ?? 0) + followups.booked + handClients + byHand.filter((a) => a.outcome === "meeting").length,
      clients: Number(prospects?.clients ?? 0) + handClients,
      next: pack.angles.find((a) => a.key === next?.angle)?.tryLabel ?? null,
    },
    pack,
  )
}

/** Vendredi après 17 h : le bilan est mémorisé dans le « cerveau » du pro, une seule fois. */
export async function rememberWeek(companyId: number, plan: WeekPlan, now: Date, clock: LocalNow): Promise<boolean> {
  if (plan.status !== "validated" || clock.weekday !== 5 || clock.minutes < 17 * 60) return false
  const memory = await getMemory(companyId).catch(() => null)
  const key = `week:${plan.week}`
  if (!memory || memory.outcomes.some((o) => o.key === key)) return false
  const text = await weekReview(companyId, plan, now)
  await saveMemory(companyId, addOutcome(memory, { key, at: now.toISOString(), text }), await getFlowProfile(companyId).catch(() => null), now)
  return true
}

export type Digest = { sentence: string | null; items: Array<{ text: string; href: string }> }

/** Ce que Flow a fait ces dernières 24 heures ; sinon la prochaine action du plan. */
export async function loadDigest(companyId: number, now: Date, plan: WeekPlan | null): Promise<Digest> {
  const since = new Date(now.getTime() - 86_400_000).toISOString()
  const [n] = rowsOf<{ contacted: number; angles: number; angle: string | null; followups: number }>(
    await db.execute(sql`
      SELECT count(*)::int AS contacted, count(DISTINCT angle)::int AS angles, max(angle) AS angle,
        (SELECT count(*)::int FROM flow_messages WHERE "companyId" = ${companyId} AND kind = 'followup' AND status = 'sent' AND sent_at >= ${since}) AS followups
      FROM flow_outreach WHERE "companyId" = ${companyId} AND step = 1 AND sent_at >= ${since}`),
  )
  const posts = await db
    .execute(sql`SELECT count(*)::int AS n FROM flow_social_posts WHERE "companyId" = ${companyId} AND "createdByUserId" = 'flow' AND "createdAt" >= ${since}`)
    .then((r) => Number(rowsOf<{ n: number }>(r)[0]?.n ?? 0))
    .catch(() => 0)
  const replies = rowsOf<{ name: string }>(
    await db.execute(sql`
      SELECT DISTINCT l."contactName" AS name FROM flow_outreach o JOIN leads l ON l.id = o."leadId" AND l."companyId" = ${companyId}
      WHERE o."companyId" = ${companyId} AND o.replied_at >= ${since} LIMIT 3`),
  )
  const nextAction = plan && plan.status !== "skipped" ? plan.data.actions.find((a) => !a.removed && !a.executedAt) : undefined
  return getAgentPack().digest({
    contacted: Number(n?.contacted ?? 0),
    contactedNoun: Number(n?.angles) === 1 ? (getAgentPack().angles.find((a) => a.key === n?.angle)?.noun ?? null) : null,
    followups: Number(n?.followups ?? 0),
    posts,
    replies: replies.map((r) => r.name),
    next: nextAction?.title ?? null,
  })
}

/** Détail des relances clients envoyées (les 30 dernières). */
export async function recentFollowups(companyId: number): Promise<Array<{ id: number; name: string; sentAt: Date }>> {
  const res = await db.execute(sql`
    SELECT id, recipient_name AS name, sent_at FROM flow_messages
    WHERE "companyId" = ${companyId} AND kind = 'followup' AND status = 'sent' AND sent_at IS NOT NULL ORDER BY sent_at DESC LIMIT 30`)
  return rowsOf<{ id: number; name: string | null; sent_at: string | Date }>(res).map((r) => ({ id: Number(r.id), name: r.name ?? "Client", sentAt: new Date(r.sent_at) }))
}

/**
 * Ce que le plan validé laisse au pro (point du jour) : actions à la main sans
 * résultat, et actions que Flow ne fait qu'après son accord.
 */
export async function planTodo(companyId: number, now: Date, timezone: string | null | undefined): Promise<string[]> {
  const plan = await getWeekPlan(companyId, localNow(now, timezone).week)
  if (plan?.status !== "validated") return []
  const { modes } = await loadSettings(companyId)
  const exists = async (query: ReturnType<typeof sql>) => rowsOf(await db.execute(query)).length > 0
  // Seulement ce qui attend un geste. Les avis ont déjà leur propre sujet dans le point du jour.
  const waits: Record<ActionKind, (angle: string) => Promise<boolean>> = {
    manual: async () => true,
    reviews: async () => false,
    prospect: async (angle) =>
      modes.prospecting === "ask" &&
      exists(sql`SELECT 1 FROM flow_outreach WHERE "companyId" = ${companyId} AND "planId" = ${plan.id} AND angle = ${angle} AND status = 'pending' AND NOT approved LIMIT 1`),
    followups: async () =>
      modes.followups === "ask" &&
      exists(sql`SELECT 1 FROM flow_messages WHERE "companyId" = ${companyId} AND kind = 'followup' AND status = 'proposed' LIMIT 1`),
    // Aucune publication créée depuis le début de la semaine (suivi Instagram absent : toujours à faire).
    instagram: async () =>
      modes.instagram === "ask" &&
      !(await exists(sql`SELECT 1 FROM flow_social_posts WHERE "companyId" = ${companyId} AND "createdAt" >= ${plan.week} LIMIT 1`).catch(() => false)),
  }
  const todo: string[] = []
  for (const a of plan.data.actions) {
    if (!a.removed && !a.outcome && (await waits[a.kind](a.angle))) todo.push(a.title)
  }
  return todo
}

/** Date du lundi précédent la semaine de `week`. */
export const previousWeek = (week: string) => addDaysYmd(week, -7)
