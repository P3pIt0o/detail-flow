import "server-only"

/**
 * Automatisations Flow (L130) : passe planifiée + gestes du pro.
 *
 * Passe (après /api/cron/notifications, même garde NOTIFICATIONS_ENABLED) :
 *  - météo : RDV confirmés chez le client dans les 48 h, pluie forte ou gel
 *    prévus → PROPOSITION au pro (jamais d'envoi sans son accord) ;
 *  - relances : prestations terminées arrivées à échéance → proposition, ou
 *    file d'envoi si le pro a autorisé l'envoi automatique ;
 *  - saison : offre aux anciens clients proposée une fois par saison ;
 *  - file d'envoi : entre 9 h et 19 h, 20 messages au plus par entreprise.
 * Chaque entreprise est isolée : une erreur chez l'une n'arrête pas les autres.
 * Migration absente → rien n'est fait.
 */
import { notificationsRuntimeEnabled } from "@/lib/notifications/runtime"
import { canUseFeature } from "@/lib/licensing/enforce"
import { tenantLocalToInstant, formatInTenantTimeZone } from "@/lib/notifications/schedule"
import { getAutomationPack } from "./pack"
import { AUTOMATIONS_FEATURE, isAutomationRuleEnabled } from "@/lib/automations/store"
import {
  AUTO_SEND_LIMIT,
  FORMER_CLIENT_IDLE_DAYS,
  MIN_DAYS_BETWEEN_FOLLOWUPS,
  FOLLOWUP_CATCHUP_DAYS,
  WEATHER_HORIZON_HOURS,
  addDaysYmd,
  addMonthsYmd,
  contactKey,
  detectWeatherAlert,
  followupState,
  formatEuros,
  isProposalExpired,
  localHourInTz,
  normalizeFrenchMobilePhone,
  parseDiscountCents,
  seasonFor,
  todayInTz,
  withinSendHours,
} from "./rules"
import { agentGate, agentSchemaReady, getAgentSettings, isPaused } from "@/lib/flow/agent/settings-store"
import { fetchCityForecast, type FetchLike } from "./weather"
import { deliverErrorLabel, deliverFlowMessage } from "./send"
import { runGapPass } from "@/lib/flow/gaps/run"
import { SLOT_START, learnSlot, slotOpen } from "@/lib/flow/engine/learning"
import { nextSlots, prepareRhythmFollowups, rhythmDiscountCents } from "@/lib/flow/engine/rhythm"
import { hasFollowupSince, listRhythmOutcomes, listWeatherOutcomes } from "@/lib/flow/engine/store"
import {
  acceptSeasonProposal,
  countQueued,
  dismissProposal,
  expireProposal,
  flowSchemaReady,
  getOfferedSmsLeft,
  releaseStaleSending,
  getFlowCompany,
  getFlowMessage,
  getFlowSettings,
  getFollowupOverrides,
  getVisibleService,
  hasRecentFollowup,
  insertFlowMessage,
  listActiveCompanies,
  listClientLocationVisits,
  listDoneServices,
  listFormerClients,
  listOptedOut,
  listProposed,
  listQueued,
  listServiceFollowups,
  locationTypeColumnExists,
  replaceRhythmProposals,
  requeueRhythm,
  type FlowCompany,
  type FlowMessageRow,
  type FlowSettings,
} from "./store"

export type FlowRunResult = { ran: boolean; reason?: string; companies?: number; proposed?: number; sent?: number }
type Deps = { fetchImpl?: FetchLike }

export async function runFlowAutomations(now: Date, deps: Deps = {}): Promise<FlowRunResult> {
  if (!notificationsRuntimeEnabled()) return { ran: false, reason: "disabled" }
  if (!(await flowSchemaReady())) return { ran: false, reason: "migration_pending" }
  await releaseStaleSending().catch(() => console.error("[flow] release_stale_error"))
  const hasLocation = await locationTypeColumnExists()
  const companies = await listActiveCompanies()
  let proposed = 0
  let sent = 0
  for (const c of companies) {
    try {
      // L153 — avant tout : le pro a pu quitter « Automatique » depuis la mise en file.
      if ((await agentSchemaReady()) && !(await getAgentSettings(c.id, true)).rhythmAuto) await requeueRhythm(c.id)
      if (c.weatherEnabled && hasLocation) proposed += await proposeWeather(c, now, deps)
      if (c.followupsEnabled) {
        proposed += await prepareFollowups(c, now)
        proposed += await proposeSeasonOffer(c, now)
      }
      // Relances en file : seulement si l'envoi automatique est TOUJOURS autorisé (relu à chaque passe).
      // Les offres de saison en file ont été validées par le gérant : elles partent.
      const kinds: Array<"followup" | "season"> = c.followupsEnabled && c.followupsAutoSend ? ["followup", "season"] : ["season"]
      if (withinSendHours(now, c.timezone)) {
        sent += await sendQueued(c.id, kinds, now, AUTO_SEND_LIMIT)
        if (c.weatherEnabled && hasLocation) sent += await sendWeatherAuto(c, now)
      }
    } catch (e) {
      void e
      console.error("[flow] company_pass_error", { companyId: c.id })
    }
  }
  return { ran: true, companies: companies.length, proposed, sent }
}

/**
 * L152 : jours creux (propositions ; envoi seul seulement en mode « Flow s'en occupe »). Appelée EN DERNIER
 * par le cron. Aucune passe commencée après l'échéance ; le départ tourne à chaque demi-heure.
 */
export async function runFlowGapPasses(now: Date, deadline: number): Promise<FlowRunResult> {
  if (!notificationsRuntimeEnabled()) return { ran: false, reason: "disabled" }
  if (!(await flowSchemaReady())) return { ran: false, reason: "migration_pending" }
  const companies = await listActiveCompanies()
  let proposed = 0
  let sent = 0
  const offset = companies.length ? Math.floor(now.getTime() / 1_800_000) % companies.length : 0
  for (const c of [...companies.slice(offset), ...companies.slice(0, offset)]) {
    if (Date.now() >= deadline) break
    try {
      const g = await runGapPass(c, now, deadline)
      proposed += g.proposed
      sent += g.sent
    } catch {
      console.error("[flow] gap_pass_error", { companyId: c.id })
    }
    // L153 — relance au rythme : ici (après les envois et L130, avec échéance) ; remplacée aussi par L91.
    try {
      if (c.followupsEnabled && Date.now() < deadline && !(await replacedByAdvanced(c.id, "maintenance"))) {
        proposed += await prepareRhythmFollowups(c, now, deadline)
      }
    } catch {
      console.error("[flow] rhythm_pass_error", { companyId: c.id })
    }
  }
  return { ran: true, companies: companies.length, proposed, sent }
}

/* ---------------------------------- Météo ---------------------------------- */

async function proposeWeather(c: FlowCompany, now: Date, deps: Deps): Promise<number> {
  if (!c.city?.trim()) return 0
  const today = todayInTz(now, c.timezone)
  const horizon = now.getTime() + WEATHER_HORIZON_HOURS * 3600000
  const visits = (await listClientLocationVisits(c.id, today, addDaysYmd(today, 2)))
    .map((v) => ({ v, start: tenantLocalToInstant(v.date, v.startTime, c.timezone), end: tenantLocalToInstant(v.date, v.endTime, c.timezone) }))
    .filter((x): x is { v: typeof x.v; start: Date; end: Date } => !!x.start && !!x.end && x.start.getTime() > now.getTime() && x.start.getTime() <= horizon)
  if (visits.length === 0) return 0
  const forecast = await fetchCityForecast(c.city, deps.fetchImpl)
  if (!forecast) return 0
  const th = getAutomationPack().weather
  let n = 0
  for (const { v, start, end } of visits) {
    const alert = detectWeatherAlert(forecast, start, end.getTime() > start.getTime() ? end : new Date(start.getTime() + 3600000), th)
    if (!alert) continue
    const id = await insertFlowMessage(c.id, {
      eventKey: `weather:${v.id}:${v.date}:${v.startTime}`,
      kind: "weather",
      status: "proposed",
      bookingId: v.id,
      recipientName: v.name,
      recipientEmail: v.email,
      recipientPhone: v.phone,
      payload: { weather: alert.kind, at: alert.at.toISOString(), date: v.date, time: v.startTime },
    })
    if (id) n++
  }
  return n
}

/* --------------------------------- Relances -------------------------------- */

/**
 * L91 — le pro a activé l'automatisation avancée du même type : elle REMPLACE la proposition Flow
 * (jamais deux messages au même client). Les messages Flow déjà en file ne sont pas touchés.
 */
async function replacedByAdvanced(companyId: number, type: "maintenance" | "inactive"): Promise<boolean> {
  if (!(await isAutomationRuleEnabled(companyId, type))) return false
  return canUseFeature(companyId, AUTOMATIONS_FEATURE).catch(() => false)
}

async function prepareFollowups(c: FlowCompany & FlowSettings, now: Date): Promise<number> {
  const pack = getAutomationPack()
  const today = todayInTz(now, c.timezone)
  const maxMonths = Math.max(...pack.followupChoices)
  const since = addDaysYmd(today, -(maxMonths * 31 + 31))
  const [done, overrides, optedOut] = await Promise.all([listDoneServices(c.id, since), getFollowupOverrides(c.id), listOptedOut(c.id)])
  // L136 — délai nouveau jamais choisi par le pro : proposition à valider, jamais d'envoi
  // d'office. Traité en dernier pour ne pas bloquer (30 jours) une relance envoyée comme avant.
  const needsApproval = (d: (typeof done)[number]) => !overrides.has(d.serviceId) && pack.defaultFollowupNeedsApproval(d.serviceName)
  let n = 0
  const skipMaintenance = await replacedByAdvanced(c.id, "maintenance")
  for (const d of skipMaintenance ? [] : [...done].sort((a, b) => Number(needsApproval(a)) - Number(needsApproval(b)))) {
    if (d.cameBack) continue
    const months = overrides.has(d.serviceId) ? overrides.get(d.serviceId)! : pack.defaultFollowupMonths(d.serviceName)
    if (!months || followupState(d.date, months, today) !== "due") continue
    const contact = contactKey(d.email, d.phone)
    if (!contact || optedOut.has(contact)) continue
    const auto = c.followupsAutoSend && !needsApproval(d)
    if (auto) await replaceRhythmProposals(c.id, contact)
    if (await hasRecentFollowup(c.id, contact, now, MIN_DAYS_BETWEEN_FOLLOWUPS)) continue
    if (await hasFollowupSince(c.id, contact, d.date, today)) continue
    const id = await insertFlowMessage(c.id, {
      eventKey: `followup:${d.bookingId}:${d.serviceId}`,
      kind: "followup",
      status: auto ? "queued" : "proposed",
      bookingId: d.bookingId,
      serviceId: d.serviceId,
      contact,
      recipientName: d.name,
      recipientEmail: d.email,
      recipientPhone: d.phone,
      // dueBy : au-delà, la proposition est périmée (jamais rattrapée).
      payload: { serviceName: d.serviceName, months, dueBy: addDaysYmd(addMonthsYmd(d.date, months), FOLLOWUP_CATCHUP_DAYS) },
    })
    if (id) n++
  }
  return n + (await prepareIdleFollowups(c, now, optedOut))
}

/**
 * L137 — client pas revenu depuis N mois (3 par défaut). Même file et même délai
 * de 30 jours que les relances L130. Jamais de rattrapage des absences anciennes.
 */
async function prepareIdleFollowups(c: FlowCompany & FlowSettings, now: Date, optedOut: Set<string>): Promise<number> {
  if (!(await agentSchemaReady())) return 0
  if (await replacedByAdvanced(c.id, "inactive")) return 0
  const { knobs, modes } = await getAgentSettings(c.id, true)
  if (modes.followups === "off") return 0
  // L156 : envoi seul uniquement si « Tout seul » a été choisi sur le nouvel écran (l'ancien accord ne les couvrait pas).
  const auto = c.followupsAutoSend && (await agentGate(c.id).catch(() => null))?.chosen.absents === "auto"
  const today = todayInTz(now, c.timezone)
  const idleDays = knobs.idleMonths * 30
  const oldest = addDaysYmd(today, -(idleDays + FOLLOWUP_CATCHUP_DAYS))
  let n = 0
  for (const cl of await listFormerClients(c.id, addDaysYmd(today, -idleDays))) {
    const contact = contactKey(cl.email, cl.phone)
    if (cl.lastVisit < oldest || !contact || optedOut.has(contact)) continue
    if (await hasRecentFollowup(c.id, contact, now, MIN_DAYS_BETWEEN_FOLLOWUPS)) continue
    if (await hasFollowupSince(c.id, contact, cl.lastVisit, today)) continue
    const id = await insertFlowMessage(c.id, {
      eventKey: `idle:${contact}:${cl.lastVisit}`,
      kind: "followup",
      status: auto ? "queued" : "proposed",
      contact,
      recipientName: cl.name,
      recipientEmail: cl.email,
      recipientPhone: cl.phone,
      payload: { idle: true, months: knobs.idleMonths, dueBy: addDaysYmd(cl.lastVisit, idleDays + FOLLOWUP_CATCHUP_DAYS) },
    })
    if (id) n++
  }
  return n
}

/**
 * L137 — « Flow s'en occupe » pour la météo : les messages des rendez-vous du
 * LENDEMAIN partent seuls (pause revérifiée à l'envoi).
 */
async function sendWeatherAuto(c: FlowCompany, now: Date): Promise<number> {
  if (!(await agentSchemaReady())) return 0
  if ((await getAgentSettings(c.id, true)).modes.weather !== "auto") return 0
  if (!(await canUseFeature(c.id, "flow").catch(() => false))) return 0
  // L153 — l'heure apprise retarde seulement le début : l'envoi de la veille n'est jamais bloqué ensuite.
  const slot = learnSlot(await listWeatherOutcomes(c.id), c.timezone)
  if (slot && localHourInTz(now, c.timezone) < SLOT_START[slot]) return 0
  const tomorrow = addDaysYmd(todayInTz(now, c.timezone), 1)
  let n = 0
  for (const p of await listProposed(c.id, ["weather"])) {
    if (p.payload.date === tomorrow && (await deliverFlowMessage(c.id, p.id, ["proposed"], ["weather"], now)).ok) n++
  }
  return n
}

/* ------------------------------ Offre de saison ------------------------------ */

async function eligibleFormerClients(companyId: number, now: Date, timezone: string) {
  const today = todayInTz(now, timezone)
  const [clients, optedOut] = await Promise.all([listFormerClients(companyId, addDaysYmd(today, -FORMER_CLIENT_IDLE_DAYS)), listOptedOut(companyId)])
  const out: Array<{ contact: string; name: string; email: string; phone: string }> = []
  for (const cl of clients) {
    const contact = contactKey(cl.email, cl.phone)
    if (contact && !optedOut.has(contact)) out.push({ contact, ...cl })
  }
  return out
}

async function proposeSeasonOffer(c: FlowCompany, now: Date): Promise<number> {
  const current = seasonFor(getAutomationPack().seasons, todayInTz(now, c.timezone))
  if (!current) return 0
  if ((await eligibleFormerClients(c.id, now, c.timezone)).length === 0) return 0
  const id = await insertFlowMessage(c.id, {
    eventKey: `season_offer:${current.season.key}:${current.year}`,
    kind: "season_offer",
    status: "proposed",
    // dueBy : dernier jour de la saison ; au-delà, l'offre est périmée (jamais envoyée hors saison).
    payload: { seasonKey: current.season.key, seasonLabel: current.season.label, year: current.year, dueBy: `${current.year}-${current.season.to}` },
  })
  return id ? 1 : 0
}

/* ------------------------------ File d'envoi ------------------------------ */

async function sendQueued(companyId: number, kinds: Array<"followup" | "season">, now: Date, limit: number): Promise<number> {
  let n = 0
  let rows = await listQueued(companyId, kinds, limit * 2)
  // L153 — les relances de rythme attendent l'heure qui marche le mieux ; les autres messages ne changent pas.
  if (rows.some((m) => m.payload?.rhythm === true)) {
    const tz = (await getFlowCompany(companyId))?.timezone ?? "Europe/Paris"
    if (!slotOpen(learnSlot(await listRhythmOutcomes(companyId), tz), localHourInTz(now, tz))) rows = rows.filter((m) => m.payload?.rhythm !== true)
  }
  let rhythmClosed = false
  for (const m of rows.slice(0, limit)) {
    // Réservation fermée ou plafond atteint : inutile de recalculer l'agenda pour les relances suivantes.
    if (rhythmClosed && m.payload?.rhythm === true) continue
    const r = await deliverFlowMessage(companyId, m.id, ["queued"], kinds, now)
    if (r.ok) n++
    else if (m.payload?.rhythm === true && (r.reason === "booking_closed" || r.reason === "week_cap")) rhythmClosed = true
  }
  return n
}

/* ------------------------------ Gestes du pro ------------------------------ */

export type ActionResult = { ok: boolean; message?: string; count?: number }

/** « Oui » / « Non » sur une proposition météo ou relance. */
export async function answerProposal(companyId: number, id: number, accept: boolean, now: Date = new Date()): Promise<ActionResult> {
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: deliverErrorLabel(undefined) }
  if (!accept) {
    const ok = await dismissProposal(companyId, id)
    return ok ? { ok: true } : { ok: false, message: deliverErrorLabel(undefined) }
  }
  const r = await deliverFlowMessage(companyId, id, ["proposed"], ["weather", "followup"], now)
  return r.ok ? { ok: true, message: "Message envoyé" } : { ok: false, message: deliverErrorLabel(r.reason) }
}

/**
 * « Envoyer à N clients » : prestation du catalogue (vérifiée chez l'entreprise),
 * remise facultative saisie par le pro. Acceptation atomique (une seule fois),
 * puis un message par client mis en file ; les 20 premiers partent aussitôt.
 */
export async function sendSeasonOffer(companyId: number, id: number, serviceId: number, discountRaw: string, now: Date = new Date()): Promise<ActionResult> {
  const invalid = { ok: false, message: "Choix invalide." }
  if (!Number.isInteger(id) || id <= 0) return invalid
  if (await isPaused(companyId)) return { ok: false, message: deliverErrorLabel("paused") }
  const proposal = await getFlowMessage(companyId, id)
  if (!proposal || proposal.kind !== "season_offer" || proposal.status !== "proposed") {
    return { ok: false, message: deliverErrorLabel(undefined) }
  }
  const service = await getVisibleService(companyId, serviceId)
  if (!service) return invalid
  const discount = parseDiscountCents(discountRaw, service.priceCents)
  if (!discount.ok) return { ok: false, message: "Remise invalide : un montant en euros, inférieur au prix." }
  const company = await getFlowCompany(companyId)
  if (!company) return invalid
  if (isProposalExpired(proposal.kind, proposal.payload, now, company.timezone)) {
    await expireProposal(companyId, id)
    return { ok: false, message: deliverErrorLabel("expired") }
  }
  const clients = await eligibleFormerClients(companyId, now, company.timezone)
  if (!(await acceptSeasonProposal(companyId, id, { serviceId: service.id, discountCents: discount.cents }))) {
    return { ok: false, message: deliverErrorLabel(undefined) }
  }
  const seasonKey = String(proposal.payload.seasonKey ?? "")
  const year = String(proposal.payload.year ?? "")
  let count = 0
  for (const cl of clients) {
    const inserted = await insertFlowMessage(companyId, {
      eventKey: `season:${seasonKey}:${year}:${cl.contact}`,
      kind: "season",
      status: "queued",
      serviceId: service.id,
      contact: cl.contact,
      recipientName: cl.name,
      recipientEmail: cl.email,
      recipientPhone: cl.phone,
      payload: {
        seasonLabel: proposal.payload.seasonLabel,
        serviceName: service.name,
        priceCents: service.priceCents,
        discountCents: discount.cents,
      },
    })
    if (inserted) count++
  }
  // Jamais de message aux clients la nuit : hors 9 h - 19 h, la passe suivante enverra.
  if (!withinSendHours(now, company.timezone)) {
    return { ok: true, count, message: "Offre prête : elle partira à partir de 9 h." }
  }
  await sendQueued(companyId, ["season"], now, AUTO_SEND_LIMIT)
  return { ok: true, count, message: count > 1 ? `Offre envoyée à ${count} clients` : "Offre envoyée" }
}

/* ------------------------------ Point du jour ------------------------------ */

export type FlowProposalView = { id: number; kind: "weather" | "followup"; title: string; detail: string }
export type FlowSeasonView = {
  id: number
  label: string
  count: number
  services: Array<{ id: number; name: string; priceCents: number }>
  /** Nombre maximal de SMS débités du solde par cet envoi. */
  smsCount: number
}
export type FlowBrief = { proposal: FlowProposalView | null; season: FlowSeasonView | null; sending: number }

function relativeDay(at: Date, now: Date, tz: string): string {
  const day = todayInTz(at, tz)
  const today = todayInTz(now, tz)
  if (day === today) return "aujourd'hui"
  if (day === addDaysYmd(today, 1)) return "demain"
  return formatInTenantTimeZone(at, tz, { weekday: "long", timeZone: tz })
}

/** Bloc Flow de l'écran Aujourd'hui (null si la migration n'est pas appliquée). */
export async function getFlowBrief(companyId: number, now: Date = new Date()): Promise<FlowBrief | null> {
  try {
    if (!(await flowSchemaReady())) return null
    const [company, settings] = await Promise.all([getFlowCompany(companyId), getFlowSettings(companyId)])
    if (!company) return null
    const tz = company.timezone
    const kinds: Array<"weather" | "followup"> = []
    if (settings.weatherEnabled) kinds.push("weather")
    if (settings.followupsEnabled) kinds.push("followup")
    const proposals = []
    // Une lecture par type (L136) : des relances en attente nombreuses ne cachent pas la météo.
    for (const p of (await Promise.all(kinds.map((k) => listProposed(companyId, [k])))).flat()) {
      // Périmée (RDV commencé, relance hors délai) : retirée, jamais affichée.
      if (isProposalExpired(p.kind, p.payload, now, tz)) await expireProposal(companyId, p.id)
      else proposals.push(p)
    }
    const first = proposals.find((p) => p.kind === "weather") ?? proposals.find((p) => p.kind === "followup") ?? null
    let proposal: FlowProposalView | null = null
    if (first?.kind === "weather") {
      const start = tenantLocalToInstant(String(first.payload.date), String(first.payload.time), tz)!
      proposal = {
        id: first.id,
        kind: "weather",
        title: `${first.payload.weather === "frost" ? "Gel prévu" : "Pluie forte prévue"} ${relativeDay(start, now, tz)} pour le rendez-vous de ${String(first.payload.time)}`,
        detail: `${first.recipientName ?? "Votre client"}, chez le client. Proposer un autre créneau au client ?`,
      }
    } else if (first?.kind === "followup") {
      const months = Number(first.payload.months)
      let detail = first.payload.idle
        ? `Pas revenu depuis ${months} mois. Message avec votre lien de réservation.`
        : `${String(first.payload.serviceName ?? "Prestation")} faite il y a ${months} mois. Message avec votre lien de réservation.`
      if (first.payload.rhythm === true) {
        // Le pro voit la réduction AVANT d'envoyer.
        // Même jour que l'envoi (celui du créneau) et même garde : jamais d'offre à 0 €.
        const slot = await nextSlots(companyId, tz, now, Number(first.serviceId), Number(first.payload.vehicleTypeId)).catch(() => null)
        const discount = await rhythmDiscountCents(companyId, now, slot?.date ?? todayInTz(now, tz))
        const cents = slot && discount >= slot.priceCents ? 0 : discount
        const off = cents > 0 ? `, avec votre réduction de jours creux de ${formatEuros(cents)}` : ""
        detail = `Vient d'habitude tous les ${Number(first.payload.rhythmDays)} jours. Message avec « ${String(first.payload.serviceName)} » et 2 créneaux libres${off}.`
      }
      proposal = { id: first.id, kind: "followup", title: `Relancer ${first.recipientName ?? "ce client"} ?`, detail }
    }

    let season: FlowSeasonView | null = null
    if (settings.followupsEnabled) {
      let offer: FlowMessageRow | undefined = (await listProposed(companyId, ["season_offer"]))[0]
      // Saison terminée : l'offre est retirée, jamais affichée.
      if (offer && isProposalExpired(offer.kind, offer.payload, now, tz)) {
        await expireProposal(companyId, offer.id)
        offer = undefined
      }
      if (offer) {
        const clients = await eligibleFormerClients(companyId, now, tz)
        const count = clients.length
        const services = (await listServiceFollowups(companyId)).map((s) => ({ id: s.id, name: s.name, priceCents: s.priceCents }))
        if (count > 0 && services.length > 0) {
          // SMS qui pourront être débités du solde (mobiles français, dans la limite du solde).
          const smsAllowed = await canUseFeature(companyId, "sms")
          const balance = smsAllowed ? await getOfferedSmsLeft(companyId) : 0
          const mobiles = clients.filter((c) => normalizeFrenchMobilePhone(c.phone)).length
          season = { id: offer.id, label: String(offer.payload.seasonLabel ?? ""), count, services, smsCount: Math.min(balance, mobiles) }
        }
      }
    }
    return { proposal, season, sending: await countQueued(companyId, "season") }
  } catch (e) {
    void e
    console.error("[flow] brief_error", { companyId })
    return null
  }
}
