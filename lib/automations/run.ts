/**
 * L91 — Passe des automatisations avancées, appelée par le cron EXISTANT /api/cron/notifications
 * (aucun nouveau cron). Les accès (base, SMS, e-mail, droits) passent par `AutomationDeps` : le
 * moteur est testable sans réseau ni base, et `store.ts` fournit les vraies dépendances.
 *
 * Garanties :
 *  - droit `automations` relu à chaque passe ET juste avant chaque envoi ;
 *  - ligne du journal créée AVANT l'envoi (clé d'évènement unique), prise atomique queued → sending ;
 *  - jamais deux fois le même message ; un échec n'est jamais rejoué ;
 *  - désinscription relue au moment de l'envoi ; 30 jours entre deux messages (hors remerciement) ;
 *  - 9 h - 19 h dans le fuseau de l'entreprise, 20 messages par passe et par entreprise ;
 *  - SMS débité APRÈS un envoi réussi, jamais sous le solde acheté ; solde nul = e-mail.
 * Logs : identifiants seulement, jamais de coordonnées client.
 */
import { tenantLocalToInstant } from "@/lib/notifications/schedule"
import { getAutomationPack } from "@/lib/flow/automation/pack"
import {
  addDaysYmd,
  addMonthsYmd,
  contactKey,
  firstNameOf,
  pickChannel,
  todayInTz,
  withinSendHours,
} from "@/lib/flow/automation/rules"
import {
  AUTO_SEND_LIMIT,
  CATCHUP_DAYS,
  MAX_SMS_SEGMENTS,
  MIN_DAYS_BETWEEN_AUTO,
  buildAutomationMessage,
  smsSegments,
  effectiveDelay,
  eventKeys,
  inactiveState,
  maintenanceState,
  quoteState,
  thanksDeadline,
  thanksState,
  type AutomationType,
} from "./rules"

export type RuleRow = { type: AutomationType; enabled: boolean; delay: number | null; body: string | null }
export type AutoCompany = { id: number; name: string; slug: string; timezone: string }

export type SendRow = {
  id: number
  companyId: number
  eventKey: string
  type: AutomationType
  status: string
  contact: string | null
  recipientName: string | null
  recipientEmail: string | null
  recipientPhone: string | null
  bookingId: number | null
  serviceId: number | null
  requestId: number | null
  payload: Record<string, unknown>
  createdAt: Date
}

export type NewSend = {
  eventKey: string
  type: AutomationType
  contact: string
  recipientName: string
  recipientEmail: string
  recipientPhone: string
  bookingId?: number | null
  serviceId?: number | null
  requestId?: number | null
  payload: Record<string, unknown>
  /** L156 — « Me demande » : préparé en `proposed`, jamais envoyé sans accord. Défaut : `queued`. */
  status?: "queued" | "proposed"
}

export type DoneServiceRow = {
  bookingId: number
  date: string
  serviceId: number
  serviceName: string
  name: string
  email: string
  phone: string
  cameBack: boolean
}
export type QuoteRow = { id: number; token: string; name: string; email: string; phone: string; sentAt: Date }
export type FormerClientRow = { name: string; email: string; phone: string; lastVisit: string }
export type VisitRow = { bookingId: number; date: string; endTime: string; name: string; email: string; phone: string }

export interface AutomationDeps {
  enabled(): boolean
  schemaReady(): Promise<boolean>
  releaseStale(): Promise<void>
  /** Entreprises actives ayant au moins une automatisation activée. */
  listCompanies(): Promise<AutoCompany[]>
  canUse(companyId: number): Promise<boolean>
  isPaused(companyId: number): Promise<boolean>
  getRules(companyId: number): Promise<RuleRow[]>
  /** L156 — types réglés sur « Me demande ». */
  askTypes?(companyId: number): Promise<Set<AutomationType>>
  /** L156 — accord du pro : `proposed` → `queued`, une seule fois, pour CETTE entreprise. */
  approve?(companyId: number, id: number, patch: { approved: true; body?: string }): Promise<SendRow | null>
  optedOut(companyId: number): Promise<Set<string>>
  isOptedOut(companyId: number, contact: string): Promise<boolean>
  /** Un message automatique (L91 hors remerciement, ou relance/offre Flow) récent pour ce client ? */
  hasRecentAuto(companyId: number, contact: string, now: Date, days: number, opts: { exceptId?: number; includeQueued: boolean }): Promise<boolean>
  doneServices(companyId: number, sinceYmd: string): Promise<DoneServiceRow[]>
  followupOverrides(companyId: number): Promise<Map<number, number | null>>
  openQuotes(companyId: number): Promise<QuoteRow[]>
  formerClients(companyId: number, idleSinceYmd: string): Promise<FormerClientRow[]>
  completedVisits(companyId: number, sinceYmd: string): Promise<VisitRow[]>
  insert(companyId: number, m: NewSend): Promise<number | null>
  listQueued(companyId: number, limit: number): Promise<SendRow[]>
  claim(companyId: number, id: number): Promise<SendRow | null>
  finish(
    companyId: number,
    id: number,
    outcome: { status: "sent" | "failed" | "dismissed"; channel?: string | null; reason?: string | null; providerMessageId?: string | null },
  ): Promise<void>
  /** L'évènement est-il toujours d'actualité (devis sans réponse, client pas revenu) ? */
  stillRelevant(row: SendRow): Promise<boolean>
  smsAllowed(companyId: number): Promise<boolean>
  smsLeft(companyId: number): Promise<number>
  debitSms(companyId: number): Promise<boolean>
  sendSms(args: { to: string; message: string; companyId: number }): Promise<{ ok: boolean; id?: string }>
  sendEmail(args: { to: string; subject: string; html: string; fromName: string }): Promise<{ ok: boolean; id?: string }>
  unsubscribeUrl(companyId: number, contact: string): string | null
  bookingUrl(company: AutoCompany): string
  quoteUrl(company: AutoCompany, token: string): string
}

export type AutomationRunResult = { ran: boolean; reason?: string; companies?: number; prepared?: number; sent?: number }

export async function runAdvancedAutomations(now: Date, deps: AutomationDeps): Promise<AutomationRunResult> {
  if (!deps.enabled()) return { ran: false, reason: "disabled" }
  if (!(await deps.schemaReady())) return { ran: false, reason: "migration_pending" }
  await deps.releaseStale().catch(() => console.error("[automations] release_stale_error"))
  const companies = await deps.listCompanies()
  let prepared = 0
  let sent = 0
  for (const c of companies) {
    try {
      // Droit relu à chaque passe : un plan rétrogradé n'envoie plus rien.
      if (!(await deps.canUse(c.id))) continue
      if (await deps.isPaused(c.id)) continue
      const { active, ask } = await ruleSets(deps, c.id)
      if (active.size === 0 && ask.size === 0) continue
      prepared += await prepare(deps, c, new Map([...active, ...ask]), now, ask)
      if (withinSendHours(now, c.timezone)) sent += await sendQueued(deps, c, active, now, ask)
    } catch (e) {
      void e
      console.error("[automations] company_pass_error", { companyId: c.id })
    }
  }
  return { ran: true, companies: companies.length, prepared, sent }
}

/** Règles qui envoient seules (`active`) et règles réglées sur « Me demande » (`ask`). */
async function ruleSets(deps: AutomationDeps, companyId: number) {
  const rules = await deps.getRules(companyId)
  const active = new Map<AutomationType, RuleRow>(rules.filter((r) => r.enabled).map((r) => [r.type, r]))
  const ask = new Map<AutomationType, RuleRow>()
  for (const type of (await deps.askTypes?.(companyId)) ?? []) {
    const rule = rules.find((r) => r.type === type)
    if (!active.has(type)) ask.set(type, { type, enabled: false, delay: rule?.delay ?? null, body: rule?.body ?? null })
  }
  return { active, ask }
}

/* -------------------------------- Préparation -------------------------------- */

async function prepare(
  deps: AutomationDeps,
  c: AutoCompany,
  active: Map<AutomationType, RuleRow>,
  now: Date,
  ask: Map<AutomationType, RuleRow>,
): Promise<number> {
  const insert = (m: NewSend) => deps.insert(c.id, ask.has(m.type) ? { ...m, status: "proposed" } : m)
  const today = todayInTz(now, c.timezone)
  const optedOut = await deps.optedOut(c.id)
  let n = 0
  const free = async (contact: string) =>
    !optedOut.has(contact) && !(await deps.hasRecentAuto(c.id, contact, now, MIN_DAYS_BETWEEN_AUTO, { includeQueued: true }))

  if (active.has("maintenance")) {
    const pack = getAutomationPack()
    const since = addDaysYmd(today, -(Math.max(...pack.followupChoices) * 31 + 31))
    const [done, overrides] = await Promise.all([deps.doneServices(c.id, since), deps.followupOverrides(c.id)])
    for (const d of done) {
      if (d.cameBack) continue
      const months = overrides.has(d.serviceId) ? overrides.get(d.serviceId)! : pack.defaultFollowupMonths(d.serviceName)
      if (!months || maintenanceState(d.date, months, today) !== "due") continue
      // L136 : délai proposé d'office jamais choisi par le pro = jamais d'envoi automatique.
      if (!overrides.has(d.serviceId) && pack.defaultFollowupNeedsApproval(d.serviceName)) continue
      const contact = contactKey(d.email, d.phone)
      if (!contact || !(await free(contact))) continue
      const id = await insert({
        eventKey: eventKeys.maintenance(d.bookingId, d.serviceId),
        type: "maintenance",
        contact,
        recipientName: d.name,
        recipientEmail: d.email,
        recipientPhone: d.phone,
        bookingId: d.bookingId,
        serviceId: d.serviceId,
        payload: { serviceName: d.serviceName, since: d.date, dueBy: addDaysYmd(addMonthsYmd(d.date, months), CATCHUP_DAYS) },
      })
      if (id) n++
    }
  }

  const quoteRule = active.get("quote")
  if (quoteRule) {
    const days = effectiveDelay("quote", quoteRule.delay)!
    for (const q of await deps.openQuotes(c.id)) {
      const sentYmd = todayInTz(q.sentAt, c.timezone)
      if (quoteState(sentYmd, days, today) !== "due") continue
      const contact = contactKey(q.email, q.phone)
      if (!contact || !(await free(contact))) continue
      const id = await insert({
        eventKey: eventKeys.quote(q.id),
        type: "quote",
        contact,
        recipientName: q.name,
        recipientEmail: q.email,
        recipientPhone: q.phone,
        requestId: q.id,
        payload: { token: q.token, dueBy: addDaysYmd(addDaysYmd(sentYmd, days), CATCHUP_DAYS) },
      })
      if (id) n++
    }
  }

  const inactiveRule = active.get("inactive")
  if (inactiveRule) {
    const months = effectiveDelay("inactive", inactiveRule.delay)!
    for (const cl of await deps.formerClients(c.id, addMonthsYmd(today, -months))) {
      if (inactiveState(cl.lastVisit, months, today) !== "due") continue
      const contact = contactKey(cl.email, cl.phone)
      if (!contact || !(await free(contact))) continue
      const id = await insert({
        eventKey: eventKeys.inactive(contact, cl.lastVisit),
        type: "inactive",
        contact,
        recipientName: cl.name,
        recipientEmail: cl.email,
        recipientPhone: cl.phone,
        payload: { since: cl.lastVisit, dueBy: addDaysYmd(addMonthsYmd(cl.lastVisit, months), CATCHUP_DAYS) },
      })
      if (id) n++
    }
  }

  if (active.has("thanks")) {
    // Le remerciement ne compte pas dans les 30 jours entre deux messages : seule la désinscription l'arrête.
    for (const v of await deps.completedVisits(c.id, addDaysYmd(today, -3))) {
      const end = tenantLocalToInstant(v.date, v.endTime, c.timezone)
      if (!end || thanksState(end, now) !== "due") continue
      const contact = contactKey(v.email, v.phone)
      if (!contact || optedOut.has(contact)) continue
      const id = await insert({
        eventKey: eventKeys.thanks(v.bookingId),
        type: "thanks",
        contact,
        recipientName: v.name,
        recipientEmail: v.email,
        recipientPhone: v.phone,
        bookingId: v.bookingId,
        payload: { deadline: thanksDeadline(end).toISOString() },
      })
      if (id) n++
    }
  }
  return n
}

/* ----------------------------------- Envoi ----------------------------------- */

async function sendQueued(
  deps: AutomationDeps,
  c: AutoCompany,
  active: Map<AutomationType, RuleRow>,
  now: Date,
  ask: Map<AutomationType, RuleRow>,
): Promise<number> {
  let n = 0
  for (const row of await deps.listQueued(c.id, AUTO_SEND_LIMIT)) {
    if (await deliverAutomation(deps, c, row, active, now, ask)) n++
  }
  return n
}

function expired(row: SendRow, now: Date, tz: string): boolean {
  if (row.type === "thanks") {
    const t = typeof row.payload.deadline === "string" ? Date.parse(row.payload.deadline) : NaN
    return !Number.isFinite(t) || now.getTime() > t
  }
  const dueBy = row.payload.dueBy
  return typeof dueBy === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dueBy) ? todayInTz(now, tz) > dueBy : false
}

/** Envoie UNE ligne en file. Renvoie true si le message est parti. */
export async function deliverAutomation(
  deps: AutomationDeps,
  c: AutoCompany,
  row: SendRow,
  active: Map<AutomationType, RuleRow>,
  now: Date,
  ask: Map<AutomationType, RuleRow> = new Map(),
): Promise<boolean> {
  // Avant toute prise : droit, pause (la ligne reste en file).
  if (!(await deps.canUse(c.id))) return false
  if (await deps.isPaused(c.id)) return false
  const claimed = await deps.claim(c.id, row.id)
  if (!claimed) return false
  const stop = async (status: "failed" | "dismissed", reason: string) => {
    await deps.finish(c.id, claimed.id, { status, reason })
    return false
  }
  try {
    const approved = claimed.payload.approved === true
    // Accord donné sur une ligne « Me demande » : il vaut tant que la ligne n'est pas arrêtée.
    const rule = active.get(claimed.type) ?? (approved ? ask.get(claimed.type) : undefined)
    if (!rule) return await stop("dismissed", "disabled")
    const contact = claimed.contact
    if (!contact) return await stop("failed", "no_contact")
    if (await deps.isOptedOut(c.id, contact)) return await stop("dismissed", "opted_out")
    if (expired(claimed, now, c.timezone)) return await stop("dismissed", "expired")
    if (!(await deps.stillRelevant(claimed))) return await stop("dismissed", "no_longer_relevant")
    if (
      claimed.type !== "thanks" &&
      (await deps.hasRecentAuto(c.id, contact, now, MIN_DAYS_BETWEEN_AUTO, { exceptId: claimed.id, includeQueued: false }))
    ) {
      return await stop("dismissed", "recent_message")
    }
    const unsubscribeUrl = deps.unsubscribeUrl(c.id, contact)
    if (!unsubscribeUrl) return await stop("failed", "unsubscribe_unavailable")
    const lien =
      claimed.type === "quote" && typeof claimed.payload.token === "string" ? deps.quoteUrl(c, claimed.payload.token) : deps.bookingUrl(c)
    const message = buildAutomationMessage({
      type: claimed.type,
      body: approved && typeof claimed.payload.body === "string" ? claimed.payload.body : rule.body,
      vars: {
        prenom: firstNameOf(claimed.recipientName),
        entreprise: c.name,
        prestation: typeof claimed.payload.serviceName === "string" ? claimed.payload.serviceName : "",
        lien,
      },
      unsubscribeUrl,
    })
    const smsAllowed = await deps.smsAllowed(c.id)
    const segments = smsSegments(message.text)
    const left = smsAllowed ? await deps.smsLeft(c.id) : 0
    // Solde insuffisant pour TOUS les segments, ou texte trop long : e-mail, jamais un SMS non débité.
    const smsBalance = segments <= MAX_SMS_SEGMENTS && left >= segments ? left : 0
    const channel = pickChannel({ phone: claimed.recipientPhone, email: claimed.recipientEmail, smsAllowed, smsBalance })
    if (!channel) return await stop("failed", "no_contact")

    if (channel === "sms") {
      const r = await deps.sendSms({ to: claimed.recipientPhone ?? "", message: message.text, companyId: c.id })
      if (!r.ok) {
        await deps.finish(c.id, claimed.id, { status: "failed", channel, reason: "send_failed" })
        return false
      }
      for (let i = 0; i < segments; i++) {
        if (!(await deps.debitSms(c.id))) {
          console.error("[automations] sms_debit_skipped", { companyId: c.id, id: claimed.id })
          break
        }
      }
      await deps.finish(c.id, claimed.id, { status: "sent", channel, providerMessageId: r.id ?? null })
      return true
    }
    const r = await deps.sendEmail({ to: (claimed.recipientEmail ?? "").trim(), subject: message.subject, html: message.html, fromName: c.name })
    if (!r.ok) {
      await deps.finish(c.id, claimed.id, { status: "failed", channel, reason: "send_failed" })
      return false
    }
    await deps.finish(c.id, claimed.id, { status: "sent", channel, providerMessageId: r.id ?? null })
    return true
  } catch (e) {
    void e
    console.error("[automations] deliver_error", { companyId: c.id, id: claimed.id })
    await deps.finish(c.id, claimed.id, { status: "failed", reason: "send_failed" }).catch(() => {})
    return false
  }
}

/* ------------------------------ Accord du pro (L156) ------------------------------ */

export type ApproveResult = { ok: boolean; queued?: boolean; reason?: "locked" | "paused" | "gone" | "not_sent" }

/** « Envoyer » sur une proposition de devis ou de remerciement : mêmes contrôles et mêmes horaires que la passe. */
export async function approveAutomation(deps: AutomationDeps, c: AutoCompany, id: number, body: string | null, now: Date): Promise<ApproveResult> {
  if (!(await deps.canUse(c.id))) return { ok: false, reason: "locked" }
  if (await deps.isPaused(c.id)) return { ok: false, reason: "paused" }
  const row = await deps.approve?.(c.id, id, body ? { approved: true, body } : { approved: true })
  if (!row) return { ok: false, reason: "gone" }
  if (!withinSendHours(now, c.timezone)) return { ok: true, queued: true }
  const { active, ask } = await ruleSets(deps, c.id)
  return (await deliverAutomation(deps, c, row, active, now, ask)) ? { ok: true } : { ok: false, reason: "not_sent" }
}
