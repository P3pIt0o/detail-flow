/**
 * Flow fait le point après les prestations (L128) : règles pures et
 * orchestration. Aucun accès base ici : tout passe par `FlowPassDeps` /
 * `FlowAnswerDeps` (implémentés par calls-store.ts, simulés dans les tests).
 * Aucun mot du métier : les textes viennent de `getFlowPack()`.
 */
import { getFlowPack } from "./pack"
import type { VoiceProvider } from "./voice"

export const FLOW_QUESTIONS = ["feeling", "review", "next_booking"] as const
export type FlowQuestion = (typeof FLOW_QUESTIONS)[number]
export type YesNo = "yes" | "no"
export type FlowMode = "daily" | "each"

/** Questions oui/non (la première est une réponse libre). */
export const YES_NO_QUESTIONS: FlowQuestion[] = ["review", "next_booking"]

export type FlowSettings = {
  enabled: boolean
  mode: FlowMode
  /** "HH:MM", heure locale du tenant. */
  callTime: string
  inviteAnswered: boolean
  retired: FlowQuestion[]
  /** Réponse devenue automatique après 3 réponses identiques de suite. */
  autoAnswers: Partial<Record<FlowQuestion, YesNo>>
}

export const DEFAULT_CALL_TIME = "18:30"
export const DAILY_WINDOW_MIN = 60
export const EACH_WINDOW_MS = 2 * 3600_000
export const RETRY_DELAY_MS = 3600_000
export const FOLLOW_UP_DAYS = 90
/** Relance dont le SMS ne part pas (solde nul…) : 3 essais, puis abandon noté au journal. */
export const FOLLOW_UP_MAX_TRIES = 3
const NOTE_MAX = 1000

export const DEFAULT_FLOW_SETTINGS: FlowSettings = {
  enabled: false,
  mode: "daily",
  callTime: DEFAULT_CALL_TIME,
  inviteAnswered: false,
  retired: [],
  autoAnswers: {},
}

export const isFlowQuestion = (q: unknown): q is FlowQuestion => FLOW_QUESTIONS.includes(q as FlowQuestion)

export function parseCallTime(v: unknown): number | null {
  const m = typeof v === "string" ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v.trim()) : null
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

export function normalizeFlowSettings(raw: Partial<Record<keyof FlowSettings, unknown>> | null | undefined): FlowSettings {
  if (!raw) return { ...DEFAULT_FLOW_SETTINGS, retired: [], autoAnswers: {} }
  const a = raw.autoAnswers && typeof raw.autoAnswers === "object" ? (raw.autoAnswers as Record<string, unknown>) : {}
  const autoAnswers: Partial<Record<FlowQuestion, YesNo>> = {}
  for (const q of YES_NO_QUESTIONS) if (a[q] === "yes" || a[q] === "no") autoAnswers[q] = a[q] as YesNo
  return {
    enabled: raw.enabled === true,
    mode: raw.mode === "each" ? "each" : "daily",
    callTime: parseCallTime(raw.callTime) == null ? DEFAULT_CALL_TIME : String(raw.callTime).trim(),
    inviteAnswered: raw.inviteAnswered === true,
    retired: Array.isArray(raw.retired) ? [...new Set(raw.retired.filter(isFlowQuestion))] : [],
    autoAnswers,
  }
}

/** Questions encore posées (ni retirées, ni devenues automatiques). */
export function askedQuestions(s: FlowSettings): FlowQuestion[] {
  return FLOW_QUESTIONS.filter((q) => !s.retired.includes(q) && !s.autoAnswers[q])
}

export function autoYesQuestions(s: FlowSettings): FlowQuestion[] {
  return YES_NO_QUESTIONS.filter((q) => !s.retired.includes(q) && s.autoAnswers[q] === "yes")
}

/** Heure locale du tenant (repli Europe/Paris si le fuseau est invalide). */
export function localClock(now: Date, timeZone: string): { date: string; minutes: number; sunday: boolean } {
  const fmt = (tz: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    }).formatToParts(now)
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = fmt(timeZone || "Europe/Paris")
  } catch {
    parts = fmt("Europe/Paris")
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: (Number(get("hour")) % 24) * 60 + Number(get("minute")),
    sunday: get("weekday") === "Sun",
  }
}

/** Mobile français du propriétaire au format 33XXXXXXXXX, sinon null. */
export function ownerMobile(raw: string | null | undefined): string | null {
  let d = (raw ?? "").replace(/[\s.\-()]/g, "")
  if (d.startsWith("+")) d = d.slice(1)
  else if (d.startsWith("00")) d = d.slice(2)
  else if (/^0[67]\d{8}$/.test(d)) d = `33${d.slice(1)}`
  return /^33[67]\d{8}$/.test(d) ? d : null
}

/**
 * Encart d'activation : proposé seulement si Flow peut réellement joindre le
 * propriétaire (mobile valide, et voix branchée ou SMS prêts). Le solde n'est lu qu'en dernier.
 */
export async function flowInviteVisible(input: {
  enabled: boolean
  inviteAnswered: boolean
  phone: string | null | undefined
  voice: boolean
  smsReady: () => Promise<boolean>
}): Promise<boolean> {
  if (input.enabled || input.inviteAnswered || ownerMobile(input.phone) == null) return false
  return input.voice || (await input.smsReady())
}

export type CompletedVisit = { id: number; completedAt: Date | null }

/** Passages dus maintenant pour un tenant (aucun le dimanche ni sans prestation terminée). */
export function dueRuns(
  s: FlowSettings,
  clock: { date: string; minutes: number; sunday: boolean },
  visits: CompletedVisit[],
  now: Date,
): Array<{ key: string; bookingIds: number[] }> {
  if (!s.enabled || clock.sunday || visits.length === 0) return []
  if (s.mode === "daily") {
    const at = parseCallTime(s.callTime) ?? (parseCallTime(DEFAULT_CALL_TIME) as number)
    if (clock.minutes < at || clock.minutes >= at + DAILY_WINDOW_MIN) return []
    return [{ key: `day:${clock.date}`, bookingIds: visits.map((v) => v.id).sort((a, b) => a - b) }]
  }
  return visits
    .filter((v) => v.completedAt && now.getTime() - v.completedAt.getTime() >= 0 && now.getTime() - v.completedAt.getTime() < EACH_WINDOW_MS)
    .map((v) => ({ key: `visit:${v.id}`, bookingIds: [v.id] }))
}

/** `recent` : réponses manuelles les plus récentes d'abord (la nouvelle incluse). */
export function streakOf(recent: string[]): YesNo | null {
  const [a, b, c] = recent
  return (a === "yes" || a === "no") && a === b && b === c ? a : null
}

/* ------------------------------- Réponses ------------------------------- */

export type SendResult = "sent" | "already" | "opted_out" | "not_allowed" | "unavailable" | "no_email" | "failed"

/** Issues passagères : la réponse n'est pas gardée, la question reste posée. */
export const RETRYABLE_OUTCOMES: string[] = ["failed", "unavailable"]
/** Seules ces issues comptent dans la série de 3 réponses identiques (action réellement faite, ou « non »). */
export const STREAK_OUTCOMES: string[] = ["sent", "already", "none"]

export type FlowVisit = {
  id: number
  customerName: string
  customerEmail: string
  customerPhone: string
  label: string
  completed: boolean
}

export type FlowAnswerInput = { bookingId: number; question: FlowQuestion; answer: "yes" | "no" | "skip" | "note"; note?: string | null }

export type FlowAnswerDeps = {
  /** Réservation DU tenant (null si absente ou d'un autre tenant). */
  visit(companyId: number, bookingId: number): Promise<FlowVisit | null>
  settings(companyId: number): Promise<FlowSettings>
  saveSettings(companyId: number, s: FlowSettings): Promise<void>
  /** Insertion unique (companyId, bookingId, question) ; null si déjà répondu. */
  claimAnswer(
    companyId: number,
    bookingId: number,
    question: FlowQuestion | "follow_up",
    answer: string,
    opts: { note?: string | null; auto?: boolean; followUpAt?: Date | null },
  ): Promise<number | null>
  setOutcome(companyId: number, id: number, outcome: string): Promise<void>
  /** Supprime une réponse réclamée (échec passager ou SMS de relance non parti). */
  releaseAnswer(companyId: number, id: number): Promise<void>
  /**
   * 3 réponses manuelles les plus récentes à cette question dont l'issue est dans
   * STREAK_OUTCOMES, la plus récente d'abord.
   */
  recentManual(companyId: number, question: FlowQuestion): Promise<string[]>
  answered(companyId: number, bookingIds: number[]): Promise<Array<{ bookingId: number; question: string }>>
  addNote(companyId: number, visit: FlowVisit, note: string): Promise<void>
  requestReview(companyId: number, bookingId: number): Promise<SendResult>
  offerNextBooking(companyId: number, bookingId: number): Promise<SendResult>
  hasUpcoming(companyId: number, visit: FlowVisit): Promise<boolean>
}

export type AnswerResult = { ok: true; message: string; announce?: string; replay?: boolean } | { ok: false; error: string }

function validAnswer(input: FlowAnswerInput): { answer: string; note: string | null } | null {
  if (input.question === "feeling") {
    const note = typeof input.note === "string" ? input.note.trim().slice(0, NOTE_MAX) : ""
    if (input.answer === "note" && note) return { answer: "note", note }
    return input.answer === "skip" || input.answer === "note" ? { answer: "skip", note: null } : null
  }
  return input.answer === "yes" || input.answer === "no" ? { answer: input.answer, note: null } : null
}

export async function answerQuestion(
  deps: FlowAnswerDeps,
  companyId: number,
  input: FlowAnswerInput,
  opts: { auto?: boolean } = {},
): Promise<AnswerResult> {
  const t = getFlowPack().calls
  if (!isFlowQuestion(input.question)) return { ok: false, error: t.checkin.invalid }
  const v = validAnswer(input)
  if (!v) return { ok: false, error: t.checkin.invalid }
  const visit = await deps.visit(companyId, input.bookingId)
  if (!visit || !visit.completed) return { ok: false, error: t.checkin.notFound }

  const id = await deps.claimAnswer(companyId, visit.id, input.question, v.answer, { note: v.note, auto: opts.auto === true })
  if (id == null) return { ok: true, message: t.checkin.already, replay: true }

  let outcome: string = "none"
  if (v.note) {
    await deps.addNote(companyId, visit, v.note)
    outcome = "noted"
  } else if (v.answer === "yes" && input.question === "review") outcome = await deps.requestReview(companyId, visit.id)
  else if (v.answer === "yes" && input.question === "next_booking") outcome = await deps.offerNextBooking(companyId, visit.id)
  const results = t.results[input.question] as Record<string, string>
  // Échec passager : la réponse est libérée pour pouvoir réessayer, et ne compte pas dans la série.
  if (RETRYABLE_OUTCOMES.includes(outcome)) {
    await deps.releaseAnswer(companyId, id)
    return { ok: true, message: results[outcome] ?? results.none }
  }
  await deps.setOutcome(companyId, id, opts.auto ? `auto:${outcome}` : outcome)

  let announce: string | undefined
  if (!opts.auto && STREAK_OUTCOMES.includes(outcome) && (v.answer === "yes" || v.answer === "no")) {
    const streak = streakOf(await deps.recentManual(companyId, input.question))
    if (streak) {
      const s = await deps.settings(companyId)
      if (!s.autoAnswers[input.question]) {
        await deps.saveSettings(companyId, { ...s, autoAnswers: { ...s.autoAnswers, [input.question]: streak } })
        announce = t.announce[streak](t.shortLabels[input.question])
      }
    }
  }
  return { ok: true, message: results[outcome] ?? results.none, announce }
}

/**
 * « Oui à tout » : oui aux questions oui/non encore posées pour cette prestation.
 * `shown` (L156) applique aux réglages le même filtre que l'écran ; il ne sert qu'à choisir les questions.
 */
export async function answerAllYes(
  deps: FlowAnswerDeps,
  companyId: number,
  bookingId: number,
  shown: (s: FlowSettings) => FlowSettings | Promise<FlowSettings> = (s) => s,
): Promise<AnswerResult[]> {
  const s = await shown(await deps.settings(companyId))
  const out: AnswerResult[] = []
  for (const q of askedQuestions(s).filter((x) => YES_NO_QUESTIONS.includes(x))) {
    out.push(await answerQuestion(deps, companyId, { bookingId, question: q, answer: "yes" }))
  }
  return out
}

export async function setQuestionRetired(deps: FlowAnswerDeps, companyId: number, q: FlowQuestion, retired: boolean): Promise<void> {
  const s = await deps.settings(companyId)
  const autoAnswers = { ...s.autoAnswers }
  if (!retired) delete autoAnswers[q]
  const list = retired ? [...new Set([...s.retired, q])] : s.retired.filter((x) => x !== q)
  await deps.saveSettings(companyId, { ...s, retired: list, autoAnswers })
}

/** Rappel de relance dans 90 jours, seulement si le client n'a aucun autre rendez-vous à venir. */
export async function requestFollowUp(deps: FlowAnswerDeps, companyId: number, bookingId: number, now: Date): Promise<AnswerResult> {
  const t = getFlowPack().calls.checkin
  const visit = await deps.visit(companyId, bookingId)
  if (!visit || !visit.completed) return { ok: false, error: t.notFound }
  if (await deps.hasUpcoming(companyId, visit)) return { ok: false, error: t.followUpNotNeeded }
  const followUpAt = new Date(now.getTime() + FOLLOW_UP_DAYS * 86400000)
  const id = await deps.claimAnswer(companyId, visit.id, "follow_up", "yes", { followUpAt })
  return { ok: true, message: id == null ? t.followUpAlready : t.followUpSaved(FOLLOW_UP_DAYS), replay: id == null }
}

/** Prestations dont au moins une question posée reste sans réponse. */
export async function pendingVisits(deps: FlowAnswerDeps, companyId: number, bookingIds: number[], asked: FlowQuestion[]): Promise<number[]> {
  if (bookingIds.length === 0 || asked.length === 0) return []
  const done = new Set((await deps.answered(companyId, bookingIds)).map((r) => `${r.bookingId}:${r.question}`))
  return bookingIds.filter((id) => asked.some((q) => !done.has(`${id}:${q}`)))
}

/* ------------------------------ Passe du cron ------------------------------ */

export type FlowTenant = { companyId: number; timezone: string; phone: string | null; checkinUrl: string | null; settings: FlowSettings }
export type FlowRunStatus = "sms_sent" | "not_sent" | "answered" | "done" | "no_phone" | "no_answer"

export type FlowPassDeps = {
  voice: VoiceProvider | null
  answers: FlowAnswerDeps
  enabledTenants(): Promise<FlowTenant[]>
  completedVisits(companyId: number, localDate: string): Promise<CompletedVisit[]>
  /** Insertion unique (companyId, clé) ; null si le passage existe déjà. */
  claimRun(companyId: number, key: string, bookingIds: number[]): Promise<number | null>
  finishRun(companyId: number, runId: number, status: FlowRunStatus, retryAt: Date | null): Promise<void>
  dueRetries(now: Date): Promise<Array<{ runId: number; bookingIds: number[]; tenant: FlowTenant }>>
  /** Réclame le rappel une seule fois (true si gagné). */
  claimRetry(companyId: number, runId: number, now: Date): Promise<boolean>
  /** Relances échues des seuls tenants où Flow est activé. */
  dueFollowUps(now: Date): Promise<Array<{ id: number; companyId: number; phone: string | null; customerName: string; url: string | null; outcome: string | null }>>
  claimFollowUp(companyId: number, id: number): Promise<boolean>
  /** Note l'échec (`failed:N`) et rend la relance due ; `abandoned` la garde réclamée. */
  releaseFollowUp(companyId: number, id: number, outcome: string): Promise<void>
  /** SMS au propriétaire : droit `sms`, solde > 0, 1 crédit débité après envoi réussi. */
  sendOwnerSms(companyId: number, to: string, message: string): Promise<boolean>
}

export type FlowPassResult = { runs: number; calls: number; sms: number; skipped: number; followUps: number; errors: number }

async function deliver(deps: FlowPassDeps, t: FlowTenant, runId: number, bookingIds: number[], retry: boolean, now: Date, r: FlowPassResult) {
  const texts = getFlowPack().calls
  const to = ownerMobile(t.phone)
  if (!to) {
    r.skipped += 1
    return deps.finishRun(t.companyId, runId, "no_phone", null)
  }
  if (!retry) {
    for (const q of autoYesQuestions(t.settings)) {
      for (const bookingId of bookingIds) await answerQuestion(deps.answers, t.companyId, { bookingId, question: q, answer: "yes" }, { auto: true })
    }
  }
  const asked = askedQuestions(t.settings)
  const pending = await pendingVisits(deps.answers, t.companyId, bookingIds, asked)
  if (pending.length === 0) return deps.finishRun(t.companyId, runId, "done", null)

  if (deps.voice) {
    r.calls += 1
    const res = await deps.voice
      .call({ to, companyId: t.companyId, bookingIds: pending, questions: asked })
      .catch(() => ({ outcome: "failed" as const }))
    if (res.outcome === "answered") {
      const lines: string[] = []
      for (const a of res.answers) {
        const x = await answerQuestion(deps.answers, t.companyId, a)
        if (x.ok && !x.replay) lines.push(x.message)
      }
      for (const q of res.retire ?? []) if (isFlowQuestion(q)) await setQuestionRetired(deps.answers, t.companyId, q, true)
      if (lines.length > 0 && (await deps.sendOwnerSms(t.companyId, to, texts.sms.summary(lines)))) r.sms += 1
      return deps.finishRun(t.companyId, runId, "answered", null)
    }
  }
  // Un seul SMS par passage : le rappel (nouvel appel, 1 h plus tard) n'en renvoie pas.
  if (retry) return deps.finishRun(t.companyId, runId, "no_answer", null)
  const sent = await deps.sendOwnerSms(t.companyId, to, texts.sms.checkin(pending.length, t.checkinUrl))
  if (sent) r.sms += 1
  return deps.finishRun(t.companyId, runId, sent ? "sms_sent" : "not_sent", deps.voice ? new Date(now.getTime() + RETRY_DELAY_MS) : null)
}

export async function runFlowCallPass(now: Date, deps: FlowPassDeps): Promise<FlowPassResult> {
  const r: FlowPassResult = { runs: 0, calls: 0, sms: 0, skipped: 0, followUps: 0, errors: 0 }
  const texts = getFlowPack().calls
  for (const t of await deps.enabledTenants()) {
    try {
      const clock = localClock(now, t.timezone)
      if (!t.settings.enabled || clock.sunday) continue
      const visits = await deps.completedVisits(t.companyId, clock.date)
      for (const run of dueRuns(t.settings, clock, visits, now)) {
        const id = await deps.claimRun(t.companyId, run.key, run.bookingIds)
        if (id == null) continue
        r.runs += 1
        await deliver(deps, t, id, run.bookingIds, false, now, r)
      }
    } catch {
      r.errors += 1
      console.error("[flow] tenant_pass_error", { companyId: t.companyId })
    }
  }
  for (const x of await deps.dueRetries(now)) {
    try {
      if (await deps.claimRetry(x.tenant.companyId, x.runId, now)) await deliver(deps, x.tenant, x.runId, x.bookingIds, true, now, r)
    } catch {
      r.errors += 1
      console.error("[flow] retry_error", { companyId: x.tenant.companyId })
    }
  }
  for (const f of await deps.dueFollowUps(now)) {
    try {
      const to = ownerMobile(f.phone)
      if (!to || !(await deps.claimFollowUp(f.companyId, f.id))) continue
      if (await deps.sendOwnerSms(f.companyId, to, texts.sms.followUp(f.customerName, f.url))) r.followUps += 1
      else {
        // SMS non parti (solde nul, droit absent, panne) : réessayé au passage suivant, abandon au 3e échec.
        const tries = Number(/^failed:(\d+)$/.exec(f.outcome ?? "")?.[1] ?? 0) + 1
        await deps.releaseFollowUp(f.companyId, f.id, tries >= FOLLOW_UP_MAX_TRIES ? "abandoned" : `failed:${tries}`)
      }
    } catch {
      r.errors += 1
      console.error("[flow] follow_up_error", { companyId: f.companyId })
    }
  }
  return r
}
