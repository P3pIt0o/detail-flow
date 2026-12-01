import "server-only"

/**
 * L129 — Point du jour : génération (une fois par jour et par entreprise),
 * réponses du pro, échanges libres et passe planifiée (SMS du matin).
 *
 * SÉCURITÉ : `companyId` vient de la session (actions) ou de `flow_memory`
 * (passe planifiée) ; chaque requête filtre par lui. Une ligne `flow_proposals`
 * unique par (entreprise, jour) : seul celui qui la crée rédige (1 appel au
 * modèle par jour au plus) et exécute ce qui est autorisé.
 */
import { and, eq, isNull, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { companies, flowProposals } from "@/lib/db/schema"
import { isMissingRelationError } from "@/lib/leads/server"
import { canUseFeature } from "@/lib/licensing/enforce"
import { notificationsRuntimeEnabled } from "@/lib/notifications/runtime"
import { requestReviewNow } from "@/lib/notifications/outbox"
import { agentGate, agentSchemaReady } from "@/lib/flow/agent/settings-store"
import { showFlow } from "@/lib/admin/nav"
import { tenantPathUrl } from "@/lib/tenant-shared"
import { localClock, ownerMobile } from "../calls"
import { ownerSmsReady, sendOwnerSms } from "../calls-store"
import { getFlowProfile } from "../server"
import { getFlowDailyPack, getFlowDebriefPack } from "../packs"
import { maxDailyTurns, modelCaller, type AskModel } from "../ai/client"
import { draftWithAi, handleFreeText } from "../ai/flow-ai"
import {
  addOutcome,
  answerTopic,
  briefMinutes,
  calibrationDay,
  markAsked,
  smsAllowedOn,
  type FlowMemory,
  type TopicAnswer,
} from "../memory/model"
import { brainOf, claimTurn, flowMemoryReady, getMemory, listEnabledMemories, saveMemory } from "../memory/store"
import { loadFacts, recentReviewBookings } from "./facts"
import { assemblePoint, doneItem, normalizePoint, pickQuestion, planDaily, smsHeadline, type DailyAutonomy } from "./point"
import type { DailyDone, DailyPoint } from "./types"

export type RequestReview = (companyId: number, bookingId: number) => Promise<string>

export type DailyDeps = { ask?: AskModel | null; requestReview?: RequestReview }

const defaultDeps = (): Required<DailyDeps> => ({ ask: modelCaller(), requestReview: requestReviewNow })

export function localToday(now: Date, timezone: string | null | undefined): { date: string; minutes: number; weekday: number } {
  const c = localClock(now, timezone || "Europe/Paris")
  return { date: c.date, minutes: c.minutes, weekday: new Date(`${c.date}T12:00:00Z`).getUTCDay() }
}

/* ------------------------------ Lignes du jour ------------------------------ */

export async function getPoint(
  companyId: number,
  day: string,
): Promise<{ point: DailyPoint; smsStatus: string | null; source: string } | null> {
  try {
    const [row] = await db
      .select({ point: flowProposals.point, smsStatus: flowProposals.smsStatus, source: flowProposals.source })
      .from(flowProposals)
      .where(and(eq(flowProposals.companyId, companyId), eq(flowProposals.day, day)))
      .limit(1)
    const point = row ? normalizePoint(row.point, day) : null
    return point ? { point, smsStatus: row.smsStatus, source: row.source } : null
  } catch (err) {
    if (isMissingRelationError(err)) return null
    throw err
  }
}

/** Point créé par un affichage de page : provisoire, le cron le reprend (envois autorisés + rédaction). */
export const PASSIVE_SOURCE = "passive"

export type PointClaim = "existing" | "claim" | "promote"

/**
 * Qui fait quoi sur le point du jour :
 * - aucun point → le créer (`claim`), provisoire si c'est un affichage ;
 * - point provisoire, passe planifiée, aucune réponse du pro → le reprendre (`promote`) ;
 * - sinon → renvoyer le point existant tel quel.
 */
export function pointClaim(
  existing: { point: DailyPoint; source: string } | null,
  passive: boolean,
): PointClaim {
  if (!existing) return "claim"
  if (passive || existing.source !== PASSIVE_SOURCE) return "existing"
  return existing.point.proposals.some((p) => p.answer) ? "existing" : "promote"
}

async function claimPoint(companyId: number, day: string, point: DailyPoint, source: "rules" | typeof PASSIVE_SOURCE): Promise<boolean> {
  const rows = await db
    .insert(flowProposals)
    .values({ companyId, day, point, source })
    .onConflictDoNothing()
    .returning({ id: flowProposals.id })
  return rows.length > 0
}

/** Reprise atomique d'un point provisoire : un seul passage du cron l'obtient. */
async function promotePoint(companyId: number, day: string): Promise<boolean> {
  const rows = await db
    .update(flowProposals)
    .set({ source: "rules", updatedAt: new Date() })
    .where(and(eq(flowProposals.companyId, companyId), eq(flowProposals.day, day), eq(flowProposals.source, PASSIVE_SOURCE)))
    .returning({ id: flowProposals.id })
  return rows.length > 0
}

async function writePoint(companyId: number, day: string, point: DailyPoint, source?: "rules" | "ai"): Promise<void> {
  await db
    .update(flowProposals)
    .set({ point, ...(source ? { source } : {}), updatedAt: new Date() })
    .where(and(eq(flowProposals.companyId, companyId), eq(flowProposals.day, day)))
}

/** Autonomie relue côté serveur : autorisation Flow ET droit de la formule / réglage existant. */
async function autonomyOf(companyId: number, permissions: { reviews: boolean; followups: boolean } | null): Promise<DailyAutonomy> {
  const reviews = Boolean(permissions?.reviews) && (await canUseFeature(companyId, "review_requests").catch(() => false))
  let followups = false
  if (permissions?.followups) {
    try {
      const res = await db.execute(sql`SELECT followups_enabled AND followups_auto_send AS auto FROM flow_automation_settings WHERE "companyId" = ${companyId} LIMIT 1`)
      followups = ((res as unknown as { rows?: Array<{ auto: boolean }> }).rows ?? [])[0]?.auto === true
    } catch {
      followups = false
    }
  }
  if (!reviews && !followups) return { reviews, followups }
  // L137 : pause, ou « demande avant » / « désactivé » choisi sur l'écran des réglages.
  const gate = await agentGate(companyId).catch(() => null)
  if (!gate || gate.paused) return { reviews: false, followups: false }
  return { reviews: reviews && (gate.chosen.reviews ?? "auto") === "auto", followups }
}

async function sendReviewRequests(companyId: number, today: string, request: RequestReview): Promise<number> {
  let sent = 0
  for (const id of await recentReviewBookings(companyId, today)) {
    const r = await request(companyId, id).catch(() => "failed")
    if (r === "sent") sent++
  }
  return sent
}

/**
 * Point du jour du tenant (créé au premier passage après l'heure choisie).
 * `null` : migration absente ou point du jour non activé.
 *
 * `passive` (affichage d'une page) : point construit par les règles seulement,
 * sans appel au modèle, sans envoi ni écriture de mémoire ; il est enregistré
 * comme provisoire et la passe planifiée le reprend (envois autorisés et
 * rédaction) tant que le pro n'y a pas répondu.
 */
export async function ensureDailyPoint(
  companyId: number,
  o: { timezone: string | null | undefined; fallbackName: string; now?: Date; force?: boolean; passive?: boolean },
  deps: DailyDeps = {},
): Promise<{ point: DailyPoint; created: boolean } | null> {
  const now = o.now ?? new Date()
  const memory = await getMemory(companyId)
  if (!memory?.enabled) return null
  const clock = localToday(now, o.timezone)
  const existing = await getPoint(companyId, clock.date)
  const mode = pointClaim(existing, Boolean(o.passive))
  if (mode === "existing" && existing) return { point: existing.point, created: false }
  if (mode === "claim" && !o.force && clock.minutes < briefMinutes(memory.briefTime)) return null

  const d = o.passive ? { ask: null, requestReview: (async () => "skipped") as RequestReview } : { ...defaultDeps(), ...deps }
  const pack = getFlowDailyPack()
  const profile = await getFlowProfile(companyId).catch(() => null)
  const facts = await loadFacts(companyId, {
    today: clock.date,
    now,
    profile,
    fallbackName: o.fallbackName,
    pack,
    surchargeIssues: getFlowDebriefPack().surchargeIssues,
  })
  // L137 : le reste du plan validé passe dans le point du jour (lecture seule).
  if (await agentSchemaReady()) {
    const { planTodo } = await import("../agent/service")
    facts.planTodo = await planTodo(companyId, now, o.timezone).catch(() => [])
  }
  const autonomy: DailyAutonomy = o.passive ? { reviews: false, followups: false } : await autonomyOf(companyId, profile?.permissions ?? null)
  const plan = planDaily(facts, memory, autonomy, pack, now)
  const question = pickQuestion(facts, memory, calibrationDay(memory, clock.date), pack)
  const draft = assemblePoint({ day: clock.date, memory, proposals: plan.proposals, done: [], question, pack })
  const owned =
    mode === "promote"
      ? await promotePoint(companyId, clock.date)
      : await claimPoint(companyId, clock.date, draft, o.passive ? PASSIVE_SOURCE : "rules")
  if (!owned) {
    const again = await getPoint(companyId, clock.date)
    return again ? { point: again.point, created: false } : null
  }
  // Affichage : point provisoire enregistré, rien d'autre (ni envoi, ni mémoire, ni modèle).
  if (o.passive) return { point: draft, created: false }

  // Seul le créateur du point exécute ce qui est autorisé et rédige.
  const done: DailyDone[] = []
  for (const c of plan.auto) {
    const count = c.topic === "review_requests" ? await sendReviewRequests(companyId, clock.date, d.requestReview) : facts.followupsSent24h
    const item = doneItem(c.topic, count, pack)
    if (item) done.push(item)
  }
  // Ce qui a été fait est enregistré AVANT la rédaction (appel lent) : une coupure
  // ensuite laisse un point complet par les règles, jamais des envois non tracés.
  let point = assemblePoint({ day: clock.date, memory, proposals: plan.proposals, done, question, pack })
  const shown = mode === "promote" ? await getPoint(companyId, clock.date) : null
  if (shown && shown.point.proposals.some((p) => p.answer)) {
    // Le pro a répondu au point provisoire pendant la reprise : on garde ses réponses.
    point = { ...shown.point, done }
  }
  await writePoint(companyId, clock.date, point, "rules")
  // Mémoire relue juste avant l'écriture : une consigne ou un réglage changé
  // entre-temps par le pro n'est pas écrasé.
  let next: FlowMemory = (await getMemory(companyId)) ?? memory
  if (question) next = markAsked(next, question.id)
  for (const item of done) next = addOutcome(next, { key: item.topic, at: now.toISOString(), text: item.text })
  await saveMemory(companyId, next, profile, now)

  const nonAuto = plan.all.filter((c) => !plan.auto.includes(c))
  const ai = d.ask ? await draftWithAi({ brain: brainOf(memory, profile), candidates: nonAuto }, d.ask, pack).catch(() => null) : null
  if (ai) {
    const current = await getPoint(companyId, clock.date)
    // Le pro a déjà répondu à une proposition : on garde la version qu'il a sous les yeux.
    if (!current || current.point.proposals.every((p) => !p.answer)) {
      point = assemblePoint({ day: clock.date, memory, proposals: ai, done, question, pack })
      await writePoint(companyId, clock.date, point, "ai")
    } else {
      point = current.point
    }
  }
  return { point, created: true }
}

export type DailyView = {
  memory: FlowMemory
  point: DailyPoint | null
  /** Heure du point quand celui du jour n'est pas encore prêt. */
  nextAt: string | null
  /** Droit SMS, solde > 0 et mobile du propriétaire valide. */
  smsPossible: boolean
}

/** Données d'écran du point du jour (null : migration absente). Ne lève jamais. */
export async function loadDailyView(
  companyId: number,
  o: { timezone: string | null | undefined; fallbackName: string; phone: string | null | undefined; now?: Date },
): Promise<DailyView | null> {
  try {
    if (!(await flowMemoryReady())) return null
    const memory = await getMemory(companyId)
    if (!memory) return null
    const smsPossible = ownerMobile(o.phone) != null && (await ownerSmsReady(companyId).catch(() => false))
    if (!memory.enabled) return { memory, point: null, nextAt: null, smsPossible }
    // Affichage (GET) : lecture ou point par règles, jamais d'envoi ni d'appel au modèle.
    const r = await ensureDailyPoint(companyId, { timezone: o.timezone, fallbackName: o.fallbackName, now: o.now, passive: true })
    return { memory, point: r?.point ?? null, nextAt: r ? null : memory.briefTime, smsPossible }
  } catch {
    console.error("[flow] daily_view_error", { companyId })
    return null
  }
}

/* ------------------------------ Gestes du pro ------------------------------ */

export type AnswerResult =
  | { ok: true; href: string | null; message: string | null; mapsUrl: string | null; info: string | null }
  | { ok: false; error: string }

/** « Oui » / « Pas maintenant » / « Jamais » sur une proposition du point du jour du tenant. */
export async function answerDailyProposal(
  companyId: number,
  input: { id: string; answer: TopicAnswer; timezone: string | null | undefined; now?: Date },
  deps: DailyDeps = {},
): Promise<AnswerResult> {
  const now = input.now ?? new Date()
  const day = localToday(now, input.timezone).date
  const row = await getPoint(companyId, day)
  const p = row?.point.proposals.find((x) => x.id === input.id)
  if (!row || !p) return { ok: false, error: "Proposition introuvable." }
  if (p.answer) return { ok: false, error: "Déjà répondu." }
  const profile = await getFlowProfile(companyId).catch(() => null)
  const memory = await getMemory(companyId)
  if (!memory) return { ok: false, error: "Flow est en cours d'installation." }
  let next = answerTopic(memory, p.topic, input.answer, now)
  let info: string | null = null
  if (input.answer === "yes" && p.action === "request_review") {
    // Le pro a dit « Oui » : le code exécute (droit de la formule revérifié par l'envoi).
    const sent = await sendReviewRequests(companyId, day, deps.requestReview ?? requestReviewNow)
    const item = doneItem("review_requests", sent, getFlowDailyPack())
    info = item?.text.replace(/ \(vous l'avez autorisé\)/, "") ?? "Aucune demande envoyée (déjà faite ou client sans e-mail)."
    if (item) next = addOutcome(next, { key: p.topic, at: now.toISOString(), text: info })
  }
  const point: DailyPoint = { ...row.point, proposals: row.point.proposals.map((x) => (x.id === p.id ? { ...x, answer: input.answer } : x)) }
  await writePoint(companyId, day, point)
  await saveMemory(companyId, next, profile, now)
  return input.answer === "yes"
    ? { ok: true, href: p.href, message: p.message, mapsUrl: p.mapsUrl, info }
    : { ok: true, href: null, message: null, mapsUrl: null, info: null }
}

/** Message libre (« Qu'est-ce que vous voulez mettre en place cette semaine ? »), au plus N par jour. */
export async function sendFreeText(
  companyId: number,
  input: { text: string; timezone: string | null | undefined; now?: Date },
  deps: DailyDeps = {},
): Promise<{ ok: true; reply: string } | { ok: false; error: string }> {
  const now = input.now ?? new Date()
  const pack = getFlowDailyPack()
  const memory = await getMemory(companyId)
  if (!memory) return { ok: false, error: "Flow est en cours d'installation." }
  if (typeof input.text !== "string" || input.text.trim().length < 3) return { ok: true, reply: pack.answers.tooShort }
  const day = localToday(now, input.timezone).date
  if (!(await claimTurn(companyId, day, maxDailyTurns()))) return { ok: true, reply: pack.answers.limit }
  const profile = await getFlowProfile(companyId).catch(() => null)
  const fresh = (await getMemory(companyId)) ?? memory
  const ask = deps.ask === undefined ? modelCaller() : deps.ask
  const res = await handleFreeText(
    { text: input.text, memory: fresh, brain: brainOf(fresh, profile), now, newId: () => `r${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}` },
    ask,
    pack,
  )
  if (res.memory !== fresh) await saveMemory(companyId, res.memory, profile, now)
  return { ok: true, reply: res.reply }
}

/* ------------------------------ Passe planifiée ------------------------------ */

/** L137 — « Depuis hier, j'ai… », sinon la prochaine action du plan (null : migration absente ou rien à dire). */
export async function workDigest(companyId: number, now: Date, timezone: string | null | undefined): Promise<string | null> {
  if (!(await agentSchemaReady())) return null
  // Chargé à la demande : le suivi du plan dépend de lectures liées au contexte tenant.
  const { loadDigest, localNow } = await import("../agent/service")
  const { getWeekPlan } = await import("../agent/plan-store")
  const d = await loadDigest(companyId, now, await getWeekPlan(companyId, localNow(now, timezone).week))
  return d.sentence ?? d.items[0]?.text ?? null
}

/** Le SMS du matin part au plus 3 h après l'heure choisie (sinon il est sauté). */
export const SMS_WINDOW_MIN = 180

function pointUrl(slug: string | null): string | null {
  if (!slug) return null
  const u = tenantPathUrl("/admin/flow", slug, process.env.NEXT_PUBLIC_ROOT_DOMAIN)
  return u.startsWith("https://") ? u : null
}

async function claimSms(companyId: number, day: string, status: "sending" | "skipped"): Promise<boolean> {
  const rows = await db
    .update(flowProposals)
    .set({ smsStatus: status, updatedAt: new Date() })
    .where(and(eq(flowProposals.companyId, companyId), eq(flowProposals.day, day), isNull(flowProposals.smsStatus)))
    .returning({ id: flowProposals.id })
  return rows.length > 0
}

async function setSms(companyId: number, day: string, status: "sent" | "failed"): Promise<void> {
  await db
    .update(flowProposals)
    .set({ smsStatus: status, updatedAt: new Date() })
    .where(and(eq(flowProposals.companyId, companyId), eq(flowProposals.day, day)))
}

export type SmsDeps = { sendSms?: (companyId: number, to: string, message: string) => Promise<boolean> }

/**
 * SMS du point du jour : seulement si activé, si le point contient quelque chose
 * d'utile, si aucune consigne ne l'interdit ce jour-là, dans la fenêtre du matin.
 * Le droit `sms` et le solde sont vérifiés par l'envoi (1 crédit débité après succès).
 */
export async function maybeSendDailySms(
  companyId: number,
  o: { memory: FlowMemory; point: DailyPoint; phone: string | null; slug: string | null; minutes: number; weekday: number; digest?: string | null },
  deps: SmsDeps = {},
): Promise<"sent" | "skipped" | "failed" | "none"> {
  const { memory, point } = o
  // L137 : ce que Flow a fait passe avant la proposition du jour.
  const headline = o.digest || smsHeadline(point)
  const to = ownerMobile(o.phone)
  const late = o.minutes - briefMinutes(memory.briefTime) > SMS_WINDOW_MIN
  if (!memory.smsEnabled || !headline || !to || late || !smsAllowedOn(memory, o.weekday)) {
    await claimSms(companyId, point.day, "skipped")
    return "skipped"
  }
  if (!(await claimSms(companyId, point.day, "sending"))) return "none"
  const send = deps.sendSms ?? sendOwnerSms
  const ok = await send(companyId, to, getFlowDailyPack().sms(headline, pointUrl(o.slug))).catch(() => false)
  await setSms(companyId, point.day, ok ? "sent" : "failed")
  return ok ? "sent" : "failed"
}

/**
 * Passe du cron des notifications. Même interrupteur (NOTIFICATIONS_ENABLED ≠
 * "true" → aucun accès base) ; sans migration, rien. Chaque entreprise est isolée.
 */
/** Budget de temps d'une passe : les entreprises restantes passent au cron suivant (30 min, dans la fenêtre du SMS). */
export const DAILY_PASS_BUDGET_MS = 25_000

export type PassDeps = DailyDeps & SmsDeps & { budgetMs?: number; clock?: () => number }

export async function runFlowDailyPass(
  now: Date = new Date(),
  deps: PassDeps = {},
): Promise<{ ran: boolean; reason?: string; points?: number; sms?: number; deferred?: number }> {
  if (!notificationsRuntimeEnabled()) return { ran: false, reason: "disabled" }
  if (!(await flowMemoryReady())) return { ran: false, reason: "migration_pending" }
  const clockMs = deps.clock ?? Date.now
  const started = clockMs()
  const budget = deps.budgetMs ?? DAILY_PASS_BUDGET_MS
  let points = 0
  let sms = 0
  const list = await listEnabledMemories()
  for (let i = 0; i < list.length; i++) {
    if (clockMs() - started > budget) return { ran: true, points, sms, deferred: list.length - i }
    const { companyId } = list[i]
    let memory = list[i].memory
    try {
      const [c] = await db
        .select({ timezone: companies.timezone, phone: companies.phone, slug: companies.slug, name: companies.name, customSiteKey: companies.customSiteKey })
        .from(companies)
        .where(eq(companies.id, companyId))
        .limit(1)
      if (!c || !showFlow({ customSiteKey: c.customSiteKey ?? null })) continue
      if (!(await canUseFeature(companyId, "flow").catch(() => false))) continue
      const clock = localToday(now, c.timezone)
      if (clock.minutes < briefMinutes(memory.briefTime)) continue
      const r = await ensureDailyPoint(companyId, { timezone: c.timezone, fallbackName: c.name ?? "", now }, deps)
      if (!r) continue
      if (r.created) points++
      const row = await getPoint(companyId, clock.date)
      if (row && row.smsStatus == null) {
        // Mémoire relue : une consigne posée pendant la rédaction compte pour le SMS.
        memory = (await getMemory(companyId)) ?? memory
        const digest = await workDigest(companyId, now, c.timezone).catch(() => null)
        const out = await maybeSendDailySms(companyId, { memory, point: row.point, phone: c.phone, slug: c.slug, minutes: clock.minutes, weekday: clock.weekday, digest }, deps)
        if (out === "sent") sms++
      }
    } catch {
      console.error("[flow] daily_pass_error", { companyId })
    }
  }
  return { ran: true, points, sms }
}
