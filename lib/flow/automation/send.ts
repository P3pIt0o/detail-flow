import "server-only"

/**
 * Envoi d'UN message Flow au client (L130).
 *
 * 1. Prise atomique de la ligne (→ « sending ») : un seul envoi même en double
 *    clic ou avec deux passes concurrentes.
 * 2. Revérifications au moment d'envoyer : désinscription (relances, offres),
 *    30 jours entre deux relances, rendez-vous toujours confirmé (météo).
 * 3. Canal : SMS si mobile français, droit `sms` et solde ; sinon e-mail.
 * 4. SMS débité seulement APRÈS un envoi réussi. Échec = « failed », aucun débit.
 * Logs : identifiants et codes seulement.
 */
import { agentSchemaReady, getAgentSettings, isPaused } from "@/lib/flow/agent/settings-store"
import { formatDateLong } from "@/lib/format"
import { sendSms } from "@/lib/sms/send"
import { sendEmail } from "@/lib/email/send"
import { canUseFeature } from "@/lib/licensing/enforce"
import { humanReservationUrl } from "@/lib/admin/public-link"
import { tenantPublicPathUrl } from "@/lib/tenant-shared"
import { formatInTenantTimeZone, tenantLocalToInstant } from "@/lib/notifications/schedule"
import { customFlowMessage, followupMessage, gapMessage, idleMessage, rhythmMessage, seasonMessage,weatherMessage, type FlowMessage } from "./messages"
import { smsSegments } from "@/lib/automations/rules"
import { nextSlots, rhythmDiscountCents } from "@/lib/flow/engine/rhythm"
import { countRhythmWeek, hasRecentRuleSend } from "@/lib/flow/engine/store"
import { AUTOMATIONS_FEATURE, isAutomationRuleEnabled } from "@/lib/automations/store"
import { MIN_DAYS_BETWEEN_FOLLOWUPS, contactKey, detectWeatherAlert,isProposalExpired, pickChannel, todayInTz } from "./rules"
import { buildGapLink, buildOffer, gapBlockReason, isGapExpired } from "@/lib/flow/gaps/rules"
import { computeHabits } from "@/lib/flow/gaps/habits"
import { createPersonalPromo, deactivatePromo, freeSlotsFor, gapDayWord, getGapSettings, isGapLinkDead, listHabitRows, listRecentlyOffered } from "@/lib/flow/gaps/store"
import { loadPromotionData } from "@/lib/booking/promotions-store"
import { getAutomationPack } from "./pack"
import { fetchCityForecast } from "./weather"
import { buildFlowUnsubscribeUrl } from "./unsubscribe"
import {
  claimFlowMessage,
  debitOneSms,
  finishFlowMessage,
  getConfirmedVisit,
  getFlowCompany,
  getOfferedSmsLeft,
  hasRecentFollowupSent,
  isOptedOut,
  type FlowKind,
  type FlowMessageRow,
} from "./store"

export type DeliverResult = { ok: boolean; status: "sent" | "failed" | "dismissed" | "proposed" | "queued" | "not_found"; reason?: string }

const REASON_LABELS: Record<string, string> = {
  paused: "Flow est en pause : rien n'est envoyé.",
  already_proposed: "Ce client a déjà reçu une proposition de nouveaux créneaux pour ce rendez-vous.",
  opted_out: "Ce client ne souhaite plus recevoir de messages.",
  recent_followup: "Ce client a déjà reçu une relance il y a moins de 30 jours.",
  booking_changed: "Le rendez-vous a changé : message non envoyé.",
  expired: "Cette proposition n'est plus d'actualité : message non envoyé.",
  no_contact: "Aucun numéro mobile ni e-mail utilisable pour ce client.",
  unsubscribe_unavailable: "Envoi impossible pour le moment.",
  send_failed: "L'envoi a échoué. Réessayez plus tard.",
  stopped: "Les offres de jours creux sont arrêtées : message non envoyé.",
  already_booked: "Ce client a déjà réservé : message non envoyé.",
  over_cap: "La réduction dépasse votre maximum actuel : message non envoyé.",
  auto_promo: "Une promotion automatique est active : message non envoyé.",
  no_slot: "Il ne reste plus de créneau libre ce jour-là : message non envoyé.",
  booking_closed: "La réservation en ligne est fermée : message non envoyé.",
  week_cap: "Vous avez atteint votre nombre de relances pour cette semaine : message non envoyé.",
  replaced: "Votre relance automatique d'entretien remplace ce message : non envoyé.",
  new_discount: "La réduction a changé depuis votre accord : à valider avant l'envoi.",
  unavailable: "Flow n'est pas disponible avec votre formule : message non envoyé.",
}

export function deliverErrorLabel(reason: string | undefined): string {
  return (reason && REASON_LABELS[reason]) || "Ce message n'est plus disponible."
}

function str(v: unknown): string {
  return typeof v === "string" ? v : ""
}

export async function deliverFlowMessage(
  companyId: number,
  id: number,
  from: Array<"proposed" | "queued">,
  kinds: FlowKind[],
  now: Date = new Date(),
): Promise<DeliverResult> {
  // L137 : en pause, rien ne part ; la ligne reste en attente.
  if (await isPaused(companyId)) return { ok: false, status: "not_found", reason: "paused" }
  const row = await claimFlowMessage(companyId, id, from, kinds)
  if (!row) return { ok: false, status: "not_found" }
  try {
    return await deliverClaimed(row, now, from[0])
  } catch (e) {
    void e
    console.error("[flow] deliver_error", { companyId, id })
    await finishFlowMessage(companyId, id, { status: "failed", reason: "send_failed" })
    return { ok: false, status: "failed", reason: "send_failed" }
  }
}

async function stop(row: FlowMessageRow, status: "failed" | "dismissed" | "proposed" | "queued", reason: string): Promise<DeliverResult> {
  await finishFlowMessage(row.companyId, row.id, { status, reason })
  return { ok: false, status, reason }
}

async function deliverClaimed(row: FlowMessageRow, now: Date, origin: "proposed" | "queued"): Promise<DeliverResult> {
  const companyId = row.companyId
  const company = await getFlowCompany(companyId)
  if (!company) return stop(row, "failed", "send_failed")
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN
  const bookingUrl = humanReservationUrl(company.slug, rootDomain)
  const name = row.recipientName ?? ""
  let message: FlowMessage
  /** L156 — offre jour creux avec le mot du pro. */
  let noted: FlowMessage | null = null
  /** L137 — message non parti : retire la proposition de créneaux qu'il portait. */
  let withdraw: () => Promise<void> = async () => {}

  if (row.kind === "weather") {
    const visit = row.bookingId ? await getConfirmedVisit(companyId, row.bookingId) : null
    // RDV annulé, déplacé (date ou heure différente de l'alerte) ou déjà commencé : rien n'est envoyé.
    if (!visit || visit.date !== str(row.payload.date) || visit.startTime !== str(row.payload.time)) {
      return stop(row, "dismissed", "booking_changed")
    }
    if (isProposalExpired("weather", row.payload, now, company.timezone)) return stop(row, "dismissed", "expired")
    const start = tenantLocalToInstant(visit.date, visit.startTime, company.timezone)!
    const whenLabel = formatInTenantTimeZone(start, company.timezone, {
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: company.timezone,
    })
    // L137 : un seul message de décalage par rendez-vous (date et heure) ; sans créneau libre, message L130.
    let reschedule: { url: string; slotLabels: string[] } | null = null
    if (await agentSchemaReady()) {
      // Chargé à la demande : le moteur de réservation dépend du contexte tenant (et de l'authentification).
      const { hasReschedule, proposeReschedule, withdrawReschedule } = await import("@/lib/booking/reschedule")
      if (await hasReschedule(companyId, row.bookingId!, visit.date, visit.startTime)) return stop(row, "dismissed", "already_proposed")
      const { knobs } = await getAgentSettings(companyId, true)
      // Aucun créneau où la pluie ou le gel sont aussi prévus (prévisions absentes : pas de filtre).
      const forecast = company.city ? await fetchCityForecast(company.city) : null
      const offer = await proposeReschedule(companyId, row.bookingId!, now, knobs.slots, {
        kind: row.payload.weather === "frost" ? "frost" : "rain",
        threatened: (date, time, durationMin) => {
          const from = forecast ? tenantLocalToInstant(date, time, company.timezone) : null
          return !!from && !!detectWeatherAlert(forecast!, from, new Date(from.getTime() + durationMin * 60_000), getAutomationPack().weather)
        },
      })
      if (offer) {
        withdraw = () => withdrawReschedule(companyId, offer.token)
        reschedule = {
          url: tenantPublicPathUrl(`/reservation/deplacer/${offer.token}`, company.slug, rootDomain),
          slotLabels: offer.slots.map((s) => `${formatDateLong(s.date)} à ${s.time}`),
        }
      }
    }
    message = weatherMessage({
      reschedule,
      name,
      companyName: company.name,
      kind: row.payload.weather === "frost" ? "frost" : "rain",
      whenLabel,
      manageUrl: visit.manageToken ? tenantPublicPathUrl(`/reservation/gerer/${visit.manageToken}`, company.slug, rootDomain) : null,
      bookingUrl,
    })
  } else {
    const contact = row.contact
    if (!contact) return stop(row, "failed", "no_contact")
    if (await isOptedOut(companyId, contact)) return stop(row, "dismissed", "opted_out")
    if (isProposalExpired(row.kind, row.payload, now, company.timezone)) return stop(row, "dismissed", "expired")
    if (row.kind === "followup" && (await hasRecentFollowupSent(companyId, contact, now, MIN_DAYS_BETWEEN_FOLLOWUPS, row.id))) {
      return stop(row, "dismissed", "recent_followup")
    }
    const unsubscribeUrl = buildFlowUnsubscribeUrl(companyId, contact)
    if (!unsubscribeUrl) return stop(row, "failed", "unsubscribe_unavailable")
    if (row.kind === "gap") {
      // L152 — offre personnelle d'un jour creux : jamais si arrêtée, périmée (au plus tard la veille) ou sans créneau.
      const date = str(row.payload.date)
      const vehicleTypeId = Number(row.payload.vehicleTypeId)
      const code = str(row.payload.code)
      const gapSettings = await getGapSettings(companyId)
      if (gapSettings.mode === "off") return stop(row, "dismissed", "stopped")
      if (await isGapLinkDead(companyId)) return stop(row, "dismissed", "booking_closed")
      // Plafond baissé depuis la proposition : la remise figée ne doit jamais dépasser le choix actuel du professionnel.
      if ((Number(row.payload.discountCents) || 0) > gapSettings.maxCents) return stop(row, "dismissed", "over_cap")
      // Une offre automatique ou équivalence active peut changer le prix facturé : on n'annonce alors aucun prix.
      const engine = await loadPromotionData({ id: companyId, customSiteKey: null })
      if (gapBlockReason(engine, now, date)) return stop(row, "dismissed", "auto_promo")
      const today = todayInTz(now, company.timezone)
      if (isGapExpired(date, today)) return stop(row, "dismissed", "expired")
      if (!row.serviceId || !Number.isInteger(vehicleTypeId) || !code) return stop(row, "failed", "send_failed")
      // Réservé entre-temps (offre mise en file la nuit) : inutile d'écrire, ni de débiter un SMS.
      if (computeHabits(await listHabitRows(companyId, today), today).upcoming.has(contact)) return stop(row, "dismissed", "already_booked")
      const times = (await freeSlotsFor(companyId, company.timezone, date, now, row.serviceId, vehicleTypeId)).slice(0, 2)
      if (times.length === 0) return stop(row, "dismissed", "no_slot")
      const offer = {
        name,
        companyName: company.name,
        serviceName: str(row.payload.serviceName),
        vehicleLabel: str(row.payload.vehicleLabel),
        priceCents: Number(row.payload.priceCents) || 0,
        finalCents: Number(row.payload.finalCents) || 0,
        dayLabel: gapDayWord(date, today, company.timezone),
        times,
        bookingUrl: buildGapLink(bookingUrl, { serviceId: row.serviceId, vehicleTypeId, date, code }),
        unsubscribeUrl,
      }
      message = gapMessage(offer)
      // L156 : par SMS, le mot du pro n'est gardé que s'il ne coûte aucun SMS de plus.
      noted = str(row.payload.note) ? gapMessage({ ...offer, note: str(row.payload.note) }) : null
      if (noted && smsSegments(noted.text) <= smsSegments(message.text)) message = noted
    } else if (row.kind === "followup" && row.payload.rhythm === true) {
      // L153 — créneaux, réduction et code décidés AU MOMENT de l'envoi (la proposition a pu attendre).
      const vehicleTypeId = Number(row.payload.vehicleTypeId)
      if (!row.serviceId || !Number.isInteger(vehicleTypeId)) return stop(row, "failed", "send_failed")
      // Motifs temporaires (fermeture, plafond, agenda plein) : la ligne attend ; `dueBy` finira par la périmer.
      if (await isGapLinkDead(companyId)) return stop(row, origin, "booking_closed")
      if (!(await canUseFeature(companyId, "flow"))) return stop(row, origin, "unavailable")
      const today = todayInTz(now, company.timezone)
      // Revenu depuis la préparation (visite passée) ou rendez-vous à venir : plus rien à relancer.
      const lastVisit = str(row.payload.lastVisit) || today
      const visits = await listHabitRows(companyId, lastVisit)
      const cameBack = visits.some((v) => v.date > lastVisit && (v.status === "completed" || v.status === "confirmed") && contactKey(v.email, v.phone) === contact)
      if (cameBack || computeHabits(visits, today).upcoming.has(contact)) return stop(row, "dismissed", "already_booked")
      if ((await listRecentlyOffered(companyId, row.id)).has(contact)) return stop(row, "dismissed", "recent_followup")
      if (await hasRecentRuleSend(companyId, contact, now, MIN_DAYS_BETWEEN_FOLLOWUPS)) return stop(row, "dismissed", "recent_followup")
      // La règle d'entretien L91, activée depuis la préparation, remplace ce message.
      if ((await isAutomationRuleEnabled(companyId, "maintenance")) && (await canUseFeature(companyId, AUTOMATIONS_FEATURE))) {
        return stop(row, "dismissed", "replaced")
      }
      const { knobs, rhythmCents = 0 } = await getAgentSettings(companyId, true)
      if ((await countRhythmWeek(companyId, true)) >= knobs.rhythmPerWeek) return stop(row, origin, "week_cap")
      const slot = await nextSlots(companyId, company.timezone, now, row.serviceId, vehicleTypeId)
      if (!slot) return stop(row, origin, "no_slot")
      const discount = await rhythmDiscountCents(companyId, now, slot.date)
      // Envoi automatique : jamais une réduction apparue ou augmentée depuis l'accord.
      if (origin === "queued" && discount > rhythmCents) return stop(row, "proposed", "new_discount")
      const offer = discount > 0 && discount < slot.priceCents ?buildOffer({ priceCents: slot.priceCents, discountCents: discount, maxCents: discount }) : null
      let code = ""
      if (offer?.ok) {
        const promo = await createPersonalPromo(companyId, {
          discountCents: offer.discountCents,
          serviceId: row.serviceId,
          date: slot.date,
          timezone: company.timezone,
          email: row.recipientEmail,
          phone: row.recipientPhone,
        })
        if (!promo) return stop(row, "failed", "send_failed")
        code = promo.code
        withdraw = () => deactivatePromo(companyId, promo.id)
      }
      message = rhythmMessage({
        name,
        companyName: company.name,
        serviceName: str(row.payload.serviceName),
        vehicleLabel: str(row.payload.vehicleLabel),
        dayLabel: gapDayWord(slot.date, today, company.timezone),
        times: slot.times,
        price: offer?.ok ? { priceCents: slot.priceCents, finalCents: offer.finalCents } : null,
        bookingUrl: buildGapLink(bookingUrl, { serviceId: row.serviceId, vehicleTypeId, date: slot.date, code }),
        unsubscribeUrl,
        // L156 : le pro ne réécrit que l'accroche ; créneaux, prix et lien avec le code sont toujours ajoutés.
        intro: str(row.payload.customIntro),
      })
    } else if (row.kind === "followup" && row.payload.idle === true) {
      message = idleMessage({ name, companyName: company.name, bookingUrl, unsubscribeUrl })
    } else if (row.kind === "followup") {
      message = followupMessage({ name, companyName: company.name, serviceName: str(row.payload.serviceName), bookingUrl, unsubscribeUrl })
    } else if (row.kind === "season") {
      const discount = Number(row.payload.discountCents)
      message = seasonMessage({
        name,
        companyName: company.name,
        seasonLabel: str(row.payload.seasonLabel),
        serviceName: str(row.payload.serviceName),
        priceCents: Number(row.payload.priceCents) || 0,
        discountCents: Number.isInteger(discount) && discount > 0 ? discount : null,
        bookingUrl,
        unsubscribeUrl,
      })
    } else {
      return stop(row, "failed", "send_failed")
    }
    // L156 : texte réécrit par le pro sur la proposition de relance (longueur contrôlée à la validation).
    // Jamais sur une relance au rythme : le lien qui applique le code disparaîtrait.
    if (row.kind === "followup" && row.payload.rhythm !== true && str(row.payload.customText)) message = customFlowMessage(message.subject, str(row.payload.customText), unsubscribeUrl)
  }

  const smsAllowed = await canUseFeature(companyId, "sms")
  const smsBalance = smsAllowed ? await getOfferedSmsLeft(companyId) : 0
  const channel = pickChannel({ phone: row.recipientPhone, email: row.recipientEmail, smsAllowed, smsBalance })
  if (!channel) {
    await withdraw()
    return stop(row, "failed", "no_contact")
  }

  // L156 : le mot ajouté ne coûte rien par e-mail, il y est toujours gardé.
  if (channel === "email" && noted) message = noted

  if (channel === "sms") {
    const r = await sendSms({ to: row.recipientPhone ?? "", message: message.text, companyId })
    if (!r.ok) {
      await withdraw()
      await finishFlowMessage(companyId, row.id, { status: "failed", channel, reason: "send_failed" })
      return { ok: false, status: "failed", reason: "send_failed" }
    }
    if (!(await debitOneSms(companyId))) console.error("[flow] sms_debit_skipped", { companyId, id: row.id })
    await finishFlowMessage(companyId, row.id, { status: "sent", channel, providerMessageId: r.id ?? null })
    return { ok: true, status: "sent" }
  }

  const r = await sendEmail({ to: (row.recipientEmail ?? "").trim(), subject: message.subject, html: message.html, fromName: company.name })
  if (!r.ok) {
    await withdraw()
    await finishFlowMessage(companyId, row.id, { status: "failed", channel, reason: "send_failed" })
    return { ok: false, status: "failed", reason: "send_failed" }
  }
  await finishFlowMessage(companyId, row.id, { status: "sent", channel, providerMessageId: r.id ?? null })
  return { ok: true, status: "sent" }
}
