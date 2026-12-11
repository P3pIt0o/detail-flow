import "server-only"

/**
 * L152 — « Remplir mes jours creux » : passe planifiée et gestes du pro.
 *
 * Passe (cron notifications, via `runFlowGapPasses`) : détecte les jours creux, en fait une PROPOSITION
 * (`gap_offer`), et, seulement en mode « Flow s'en occupe », l'envoie seule dans les limites réglées.
 * Chaque offre est personnelle : prestation habituelle du client, prix réel − réduction autorisée, code à
 * usage unique valable pour ce seul jour. `companyId` : cron ou session, jamais le navigateur.
 */
import { agentSchemaReady, isPaused } from "@/lib/flow/agent/settings-store"
import { canUseFeature } from "@/lib/licensing/enforce"
import { humanReservationUrl } from "@/lib/admin/public-link"
import { tenantLocalToInstant, formatInTenantTimeZone } from "@/lib/notifications/schedule"
import { AUTO_SEND_LIMIT, SEND_HOUR_TO, addDaysYmd, localHourInTz, todayInTz, withinSendHours } from "@/lib/flow/automation/rules"
import { gapMessage } from "@/lib/flow/automation/messages"
import { deliverFlowMessage } from "@/lib/flow/automation/send"
import { loadPromotionData } from "@/lib/booking/promotions-store"
import {
  dismissProposal,
  expireProposal,
  getFlowCompany,
  getFlowMessage,
  insertFlowMessage,
  listOptedOut,
  listProposed,
  listQueued,
  type FlowCompany,
} from "@/lib/flow/automation/store"
import { getMemory, saveMemory } from "@/lib/flow/memory/store"
import { addOutcome } from "@/lib/flow/memory/model"
import { getFlowProfile } from "@/lib/flow/server"
import { computeHabits, rankRecipients, type Habit } from "./habits"
import { gapJournal, summarizeGaps, windowFrom, type GapJournalLine, type GapSummary } from "./learning"
import { DEFAULT_GAP_WINDOW, buildOffer, canAutoLaunch, gapBlockReason, isGapDay, isGapExpired, maxRecipients, pickGapDays, type GapOffer } from "./rules"
import {
  acceptGapOffer,
  countGapSentWeek,
  countGapWeek,
  createPersonalPromo,
  deactivatePromo,
  failGapOffer,
  freeSlotsFor,
  getGapSettings,
  gapDayWord as word,
  getServicePrice,
  listDeadGapOffers,
  listGapDates,
  listGapOutcomes,
  listHabitRows,
  listRecentlyOffered,
  loadGapAgenda,
  isGapLinkDead,
  type GapSettings,
} from "./store"

export type GapActionResult = { ok: boolean; message?: string; count?: number }

const HABIT_HISTORY_DAYS = 730

/** « 9 décembre ». */
function dayLabel(date: string, tz: string): string {
  const at = tenantLocalToInstant(date, "12:00", tz)
  return at ? formatInTenantTimeZone(at, tz, { day: "numeric", month: "long", timeZone: tz }) : date
}

export type PlannedRecipient = { habit: Habit; serviceName: string; priceCents: number; offer: Extract<GapOffer, { ok: true }>; slots: string[] }

/** Destinataires et prix de l'offre, SANS aucun effet (aperçu et envoi partagent ce calcul). */
export async function planRecipients(companyId: number, tz: string, date: string, places: number,settings: GapSettings, now: Date): Promise<PlannedRecipient[]> {
  const today = todayInTz(now, tz)
  const [rows, optedOut, recentlyOffered] = await Promise.all([
    listHabitRows(companyId, addDaysYmd(today, -HABIT_HISTORY_DAYS)),
    listOptedOut(companyId),
    listRecentlyOffered(companyId),
  ])
  const { habits, upcoming } = computeHabits(rows, today)
  const ranked = rankRecipients(habits, { today, upcoming, optedOut, recentlyOffered, limit: habits.length })
  const services = new Map<string, { name: string; priceCents: number; slots: string[] } | null>()
  const out: PlannedRecipient[] = []
  for (const habit of ranked) {
    if (out.length >= maxRecipients(places)) break
    const key = `${habit.serviceId}:${habit.vehicleTypeId}`
    if (!services.has(key)) {
      const price = await getServicePrice(companyId, habit.serviceId, habit.vehicleTypeId)
      // Sans créneau assez long ce jour-là, le message n'aurait aucune heure à proposer.
      const slots = price ? await freeSlotsFor(companyId, tz, date, now, habit.serviceId, habit.vehicleTypeId) : []
      services.set(key, price && slots.length > 0 ? { name: price.name, priceCents: price.priceCents, slots } : null)
    }
    const service = services.get(key)
    if (!service) continue
    const offer = buildOffer({ priceCents: service.priceCents, discountCents: settings.maxCents, maxCents: settings.maxCents })
    if (offer.ok) out.push({ habit, serviceName: service.name, priceCents: service.priceCents, offer, slots: service.slots })
  }
  return out
}

/* ----------------------------------- Passe ---------------------------------- */

export async function runGapPass(c: FlowCompany, now: Date, deadline = Infinity): Promise<{ proposed: number; sent: number }> {
  const none = { proposed: 0, sent: 0 }
  if (!(await agentSchemaReady())) return none
  const settings = await getGapSettings(c.id)
  if (settings.mode === "off" || settings.paused) return none
  if (!(await canUseFeature(c.id, "flow").catch(() => false))) return none
  if (await isGapLinkDead(c.id)) return none
  const today = todayInTz(now, c.timezone)
  const inHours = withinSendHours(now, c.timezone)

  let proposed = 0
  // Plafond atteint : on ne lit même pas l'agenda (les messages déjà en file partent plus bas).
  const room = settings.perWeek - (await countGapWeek(c.id))
  if (room > 0) {
    const agenda = await loadGapAgenda(c.id, c.timezone, now)
    // Tous les jours creux candidats : un jour sans destinataire ne prend la place d'aucun autre.
    const picked = pickGapDays({ days: agenda.days, today, alreadyProposed: await listGapDates(c.id), usedThisWeek: 0, perWeek: agenda.days.length })
    for (const d of picked) {
      if (proposed >= room) break
      if ((await planRecipients(c.id, c.timezone, d.date, d.places, settings, now)).length === 0) continue
      const id = await insertFlowMessage(c.id, {
        eventKey: `gap:${d.date}`,
        kind: "gap_offer",
        status: "proposed",
        // dueBy : envoi au plus tard la veille du jour visé.
        payload: { date: d.date, free: d.free, total: d.total, dueBy: addDaysYmd(d.date, -1) },
      })
      if (id) proposed++
    }
  }

  let sent = 0
  if (settings.mode === "auto") {
    const outcomes = await listGapOutcomes(c.id)
    const window = outcomes.length > 0 ? windowFrom(summarizeGaps(outcomes, c.timezone)) : DEFAULT_GAP_WINDOW
    const hour = localHourInTz(now, c.timezone)
    for (const p of await listProposed(c.id, ["gap_offer"])) {
      const date = p.payload.date
      if (typeof date !== "string" || isGapExpired(date, today)) {
        await expireProposal(c.id, p.id)
        continue
      }
      const daysUntil = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000)
      if (Date.now() >= deadline) break
      if (canAutoLaunch({ mode: settings.mode, withinHours: inHours, hour, daysUntil, window })) await launchGapOffer(c.id, p.id, now, deadline)
    }
  }
  if (inHours) {
    sent += await sendQueuedGaps(c.id, now, deadline)
    for (const id of await listDeadGapOffers(c.id)) await failGapOffer(c.id, id)
  }
  await rememberLearning(c, now, settings.mode === "auto").catch(() => console.error("[flow] gap_learning_error", { companyId: c.id }))
  return { proposed, sent }
}

export async function sendQueuedGaps(companyId: number, now: Date, deadline = Infinity): Promise<number> {
  let n = 0
  for (const m of await listQueued(companyId, ["gap"], AUTO_SEND_LIMIT)) {
    if (Date.now() >= deadline) break
    if ((await deliverFlowMessage(companyId, m.id, ["queued"], ["gap"], now)).ok) n++
  }
  return n
}

/* ------------------------------ Geste du pro / auto ------------------------------ */

/** Envoie l'offre d'un jour creux : proposition acceptée une seule fois, un message personnel par client. */
export async function launchGapOffer(
  companyId: number,
  id: number,
  now: Date = new Date(),
  deadline = Infinity,
  /** L156 — mot ajouté par le pro ; prix, créneaux et code restent calculés. */
  note: string | null = null,
): Promise<GapActionResult> {
  const fail = (message: string): GapActionResult => ({ ok: false, message })
  if (!Number.isInteger(id) || id <= 0) return fail("Cette proposition n'est plus disponible.")
  if (await isPaused(companyId)) return fail("Flow est en pause : rien n'est envoyé.")
  const proposal = await getFlowMessage(companyId, id)
  if (!proposal || proposal.kind !== "gap_offer" || proposal.status !== "proposed") return fail("Cette proposition n'est plus disponible.")
  const company = await getFlowCompany(companyId)
  if (!company || (await isGapLinkDead(companyId))) return fail("Cette proposition n'est plus disponible.")
  const tz = company.timezone
  const today = todayInTz(now, tz)
  const date = proposal.payload.date
  if (typeof date !== "string" || isGapExpired(date, today)) {
    await expireProposal(companyId, id)
    return fail("Cette proposition n'est plus d'actualité : il est trop tard pour écrire à vos clients.")
  }
  const settings = await getGapSettings(companyId)
  if (settings.mode === "off") return fail("Les offres de jours creux sont arrêtées dans vos réglages.")
  // Validée la veille après la fin des envois : rien ne partirait (périmée à 9 h).
  if (date === addDaysYmd(today, 1) && localHourInTz(now, tz) >= SEND_HOUR_TO) {
    return fail("Il est trop tard pour écrire à vos clients : les envois se font de 9 h à 19 h, au plus tard la veille.")
  }
  // shortcut: contrôle avant acceptation, deux validations simultanées pourraient passer ; verrou si le cas se voit.
  if ((await countGapSentWeek(companyId)) >= settings.perWeek) return fail("Vous avez atteint votre nombre d'offres pour cette semaine : rien n'est envoyé.")
  // Même garde qu'à l'envoi : une promotion automatique peut changer le prix, rien ne partirait (et le jour serait consommé).
  const blocked = gapBlockReason(await loadPromotionData({ id: companyId, customSiteKey: null }), now, date)
  if (blocked) return fail(blocked)
  const agenda = await loadGapAgenda(companyId, tz, now, date, date)
  const day = agenda.days[0]
  if (!day || !isGapDay(day)) {
    await expireProposal(companyId, id)
    return fail("Ce jour n'est plus creux : rien n'est envoyé.")
  }
  const planned = await planRecipients(companyId, tz, date, day.places, settings, now)
  if (planned.length === 0) {
    await failGapOffer(companyId, id)
    return fail("Aucun client à qui proposer cette offre pour ce jour.")
  }
  if (!(await acceptGapOffer(companyId, id, { planned: planned.length }))) return fail("Cette proposition n'est plus disponible.")

  const ids: number[] = []
  for (const r of planned) {
    const promo = await createPersonalPromo(companyId, { discountCents: r.offer.discountCents, serviceId: r.habit.serviceId, date, timezone: tz, email: r.habit.email, phone: r.habit.phone })
    if (!promo) continue
    const inserted = await insertFlowMessage(companyId, {
      eventKey: `gap:${date}:${r.habit.contact}`,
      kind: "gap",
      status: "queued",
      serviceId: r.habit.serviceId,
      contact: r.habit.contact,
      recipientName: r.habit.name,
      recipientEmail: r.habit.email,
      recipientPhone: r.habit.phone,
      payload: {
        date,
        serviceName: r.serviceName,
        vehicleTypeId: r.habit.vehicleTypeId,
        vehicleLabel: r.habit.vehicleLabel,
        priceCents: r.priceCents,
        discountCents: r.offer.discountCents,
        finalCents: r.offer.finalCents,
        promoCodeId: promo.id,
        code: promo.code,
        dueBy: addDaysYmd(date, -1),
        ...(note ? { note } : {}),
      },
    })
    if (inserted) ids.push(inserted)
    else await deactivatePromo(companyId, promo.id)
  }
  const count = ids.length
  if (count === 0) {
    await failGapOffer(companyId, id)
    return fail("Impossible de préparer l'offre pour le moment : rien n'a été envoyé.")
  }
  if (!withinSendHours(now, tz)) return { ok: true, count, message: "Offre prête : elle partira à partir de 9 h." }
  // Au-delà de la limite d'un passage ou du temps du cron, le cron envoie le reste.
  let sent = 0
  let tried = 0
  for (const messageId of ids.slice(0, AUTO_SEND_LIMIT)) {
    if (Date.now() >= deadline) break
    tried++
    if ((await deliverFlowMessage(companyId, messageId, ["queued"], ["gap"], now)).ok) sent++
  }
  const waiting = count - tried
  const failed = tried - sent
  if (sent === 0 && waiting === 0) {
    await failGapOffer(companyId, id)
    return { ok: false, count: 0, message: "Aucun message n'a pu partir (contact, créneau ou envoi indisponible)." }
  }
  const parts = [`Offre envoyée à ${sent} client${sent > 1 ? "s" : ""}`]
  if (waiting) parts.push(`${waiting} en attente`)
  if (failed) parts.push(`${failed} non envoyé${failed > 1 ? "s" : ""}`)
  return { ok: true, count: sent, message: parts.join(", ") }
}

export async function declineGapOffer(companyId: number, id: number): Promise<GapActionResult> {
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "Cette proposition n'est plus disponible." }
  const proposal = await getFlowMessage(companyId, id)
  if (!proposal || proposal.kind !== "gap_offer") return { ok: false, message: "Cette proposition n'est plus disponible." }
  return (await dismissProposal(companyId, id)) ? { ok: true } : { ok: false, message: "Cette proposition n'est plus disponible." }
}

/* ------------------------------------ Écran ------------------------------------ */

export type GapProposalView = { id: number; date: string; label: string; count: number; example: string; discountCents: number }
export type GapView = {
  settings: GapSettings
  proposal: GapProposalView | null
  summary: GapSummary
  journal: GapJournalLine[]
  queued: number
  /** Raison pour laquelle aucune offre ne peut partir, sinon null. */
  blocked: string | null
}

/** Données de la carte « Remplir mes jours creux » (lecture seule). Null si Flow n'est pas prêt. */
export async function getGapView(companyId: number, now: Date = new Date()): Promise<GapView | null> {
  try {
    if (!(await agentSchemaReady())) return null
    const company = await getFlowCompany(companyId)
    if (!company || (await isGapLinkDead(companyId))) return null
    const tz = company.timezone
    const [settings, outcomes] = await Promise.all([getGapSettings(companyId), listGapOutcomes(companyId)])
    const today = todayInTz(now, tz)
    let proposal: GapProposalView | null = null
    const blocked = settings.mode === "off" ? null : gapBlockReason(await loadPromotionData({ id: companyId, customSiteKey: null }), now, today)
    for (const p of await listProposed(companyId, ["gap_offer"])) {
      const date = p.payload.date
      if (typeof date !== "string" || isGapExpired(date, today)) {
        await expireProposal(companyId, p.id)
        continue
      }
      if (proposal || blocked || settings.mode === "off") continue
      // La veille après la fin des envois : « Envoyer » serait refusé, la proposition suivante doit rester visible.
      if (date === addDaysYmd(today, 1) && localHourInTz(now, tz) >= SEND_HOUR_TO) continue
      const day = (await loadGapAgenda(companyId, tz, now, date, date)).days[0]
      if (!day || !isGapDay(day)) continue
      const planned = await planRecipients(companyId, tz, date, day.places, settings, now)
      if (planned.length === 0) continue
      const first = planned[0]
      const example = gapMessage({
        name: first.habit.name,
        companyName: company.name,
        serviceName: first.serviceName,
        vehicleLabel: first.habit.vehicleLabel,
        priceCents: first.priceCents,
        finalCents: first.offer.finalCents,
        dayLabel: word(date, today, tz),
        times: first.slots.slice(0, 2),
        bookingUrl: humanReservationUrl(company.slug, process.env.NEXT_PUBLIC_ROOT_DOMAIN),
        unsubscribeUrl: "",
      }).text.replace(/\. Ne plus recevoir : $/, "")
      proposal = { id: p.id, date, label: dayLabel(date, tz), count: planned.length, example, discountCents: settings.maxCents }
    }
    return {
      settings,
      proposal,
      summary: summarizeGaps(outcomes, tz, now, settings.mode === "auto"),
      blocked,
      journal: gapJournal(outcomes, (d) => dayLabel(d, tz), now, tz),
      queued: (await listQueued(companyId, ["gap"], 1000)).length,
    }
  } catch (e) {
    void e
    console.error("[flow] gap_view_error", { companyId })
    return null
  }
}

/** Phrase d'apprentissage écrite dans le cerveau de Flow (L129), une seule fois par phrase. */
async function rememberLearning(c: FlowCompany, now: Date, auto: boolean): Promise<void> {
  const summary = summarizeGaps(await listGapOutcomes(c.id), c.timezone, now, auto)
  if (!summary.learned) return
  const memory = await getMemory(c.id)
  if (!memory || memory.outcomes.some((o) => o.key === "gap-learning" && o.text === summary.sentence)) return
  await saveMemory(c.id, addOutcome(memory, { key: "gap-learning", at: now.toISOString(), text: summary.sentence }), await getFlowProfile(c.id).catch(() => null))
}
