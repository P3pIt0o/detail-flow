import "server-only"

/**
 * L153 — client en retard sur son rythme habituel : une RELANCE (`kind='followup'`, `payload.rhythm`) avec sa
 * prestation habituelle et 2 vrais créneaux. Jamais deux relances (L130 ou rythme) depuis son dernier passage.
 * Réduction seulement si le pro a enregistré un montant dans les jours creux. `companyId` : cron ou session.
 */
import { getAgentSettings, agentSchemaReady } from "@/lib/flow/agent/settings-store"
import { canUseFeature } from "@/lib/licensing/enforce"
import { loadPromotionData } from "@/lib/booking/promotions-store"
import { FOLLOWUP_CATCHUP_DAYS, MIN_DAYS_BETWEEN_FOLLOWUPS, addDaysYmd, todayInTz } from "@/lib/flow/automation/rules"
import { hasRecentFollowup, insertFlowMessage, listOptedOut, type FlowCompany, type FlowMessageRow } from "@/lib/flow/automation/store"
import { rhythmIntro, rhythmMessage } from "@/lib/flow/automation/messages"
import { computeHabits, type Habit } from "@/lib/flow/gaps/habits"
import { buildGapLink, codeFromBytes, gapBlockReason } from "@/lib/flow/gaps/rules"
import { gapDayWord, getGapSettings, getServicePrice, isGapLinkDead, listHabitRows, listRecentlyOffered, loadGapAgenda } from "@/lib/flow/gaps/store"
import { countRhythmWeek, hasFollowupSince, hasRecentRuleSend } from "./store"
import { engineStatus, weekRoom } from "./rules"

const HISTORY_DAYS = 730

/** En retard : « dernier passage + rythme » dépassé, de 30 jours au plus (même rattrapage que les relances L130). */
export function overdueHabits(
  habits: Habit[],
  o: { today: string; upcoming: ReadonlySet<string>; optedOut: ReadonlySet<string>; recentlyContacted: ReadonlySet<string> },
): Habit[] {
  const oldest = addDaysYmd(o.today, -FOLLOWUP_CATCHUP_DAYS)
  return habits.filter(
    (h) => h.nextDue != null && h.nextDue < o.today && h.nextDue >= oldest && !o.upcoming.has(h.contact) && !o.optedOut.has(h.contact) && !o.recentlyContacted.has(h.contact),
  )
}

/** Premier jour des 14 prochains qui a un créneau pour cette prestation : le jour et ses 2 premières heures. */
export async function nextSlots(companyId: number, tz: string, now: Date, serviceId: number, vehicleTypeId: number) {
  const service = await getServicePrice(companyId, serviceId, vehicleTypeId)
  if (!service) return null
  const { days, slots } = await loadGapAgenda(companyId, tz, now, undefined, undefined, service.durationMin, serviceId)
  const day = days.find((d) => (slots[d.date]?.length ?? 0) > 0)
  return day ? { date: day.date, times: slots[day.date].slice(0, 2), priceCents: service.priceCents } : null
}

/** Montant réglé (centimes), celui que le pro voit et accepte : 0 sans montant enregistré ou jours creux arrêtés. */
export async function configuredRhythmCents(companyId: number): Promise<number> {
  const gap = await getGapSettings(companyId)
  return !gap.maxSet || gap.mode === "off" ? 0 : gap.maxCents
}

/** Réduction applicable à cette date : le montant réglé, seulement si le prix annoncé est garanti. */
export async function rhythmDiscountCents(companyId: number, now: Date, date: string): Promise<number> {
  const cents = await configuredRhythmCents(companyId)
  if (!cents) return 0
  return gapBlockReason(await loadPromotionData({ id: companyId, customSiteKey: null }), now, date) ? 0 : cents
}

/**
 * L156 — la relance telle qu'elle partirait maintenant, pour la montrer au pro AVANT l'envoi et mesurer son
 * accroche. Mêmes créneaux, même réduction et même longueur de lien que l'envoi ; aucun code n'est créé ici.
 * `null` : aucun créneau libre.
 */
export async function previewRhythm(
  c: FlowCompany,
  row: Pick<FlowMessageRow, "serviceId" | "payload" | "recipientName">,
  now: Date,
  links: { bookingUrl: string; unsubscribeUrl: string },
) {
  const serviceId = Number(row.serviceId)
  const vehicleTypeId = Number(row.payload.vehicleTypeId)
  const slot = await nextSlots(c.id, c.timezone, now, serviceId, vehicleTypeId)
  if (!slot) return null
  const discount = await rhythmDiscountCents(c.id, now, slot.date)
  // Même garde que l'envoi : jamais d'offre à 0 €.
  const discountCents = discount > 0 && discount < slot.priceCents ? discount : 0
  const base = {
    name: row.recipientName ?? "",
    companyName: c.name,
    serviceName: String(row.payload.serviceName ?? ""),
    vehicleLabel: String(row.payload.vehicleLabel ?? ""),
    dayLabel: gapDayWord(slot.date, todayInTz(now, c.timezone), c.timezone),
    times: slot.times,
    price: discountCents ? { priceCents: slot.priceCents, finalCents: slot.priceCents - discountCents } : null,
    bookingUrl: buildGapLink(links.bookingUrl, { serviceId, vehicleTypeId, date: slot.date, code: discountCents ? codeFromBytes(new Uint8Array(16)) : "" }),
    unsubscribeUrl: links.unsubscribeUrl,
  }
  return { discountCents, intro: rhythmIntro(base), message: (intro?: string) => rhythmMessage({ ...base, intro }) }
}

export async function prepareRhythmFollowups(c: FlowCompany, now: Date, deadline = Infinity): Promise<number> {
  if (!(await agentSchemaReady())) return 0
  if (!(await canUseFeature(c.id, "flow").catch(() => false))) return 0
  const { modes, knobs, rhythmAuto } = await getAgentSettings(c.id, true)
  const status = engineStatus(modes.followups === "off" ? "off" : rhythmAuto ? "auto" : "ask")
  if (!status || (await isGapLinkDead(c.id))) return 0
  const room = weekRoom(knobs.rhythmPerWeek, await countRhythmWeek(c.id))
  if (room === 0) return 0

  const today = todayInTz(now, c.timezone)
  const [rows, optedOut, recentlyContacted] = await Promise.all([
    listHabitRows(c.id, addDaysYmd(today, -HISTORY_DAYS)),
    listOptedOut(c.id),
    listRecentlyOffered(c.id),
  ])
  const { habits, upcoming } = computeHabits(rows, today)
  const slots = new Map<string, boolean>()
  let n = 0
  for (const h of overdueHabits(habits, { today, upcoming, optedOut, recentlyContacted })) {
    if (n >= room || Date.now() >= deadline) break
    if (await hasFollowupSince(c.id, h.contact, h.lastVisit)) continue
    if (await hasRecentFollowup(c.id, h.contact, now, MIN_DAYS_BETWEEN_FOLLOWUPS)) continue
    if (await hasRecentRuleSend(c.id, h.contact, now, MIN_DAYS_BETWEEN_FOLLOWUPS)) continue
    const key = `${h.serviceId}:${h.vehicleTypeId}`
    if (!slots.has(key)) slots.set(key, (await nextSlots(c.id, c.timezone, now, h.serviceId, h.vehicleTypeId)) !== null)
    if (!slots.get(key)) continue
    const id = await insertFlowMessage(c.id, {
      eventKey: `rhythm:${h.contact}:${h.lastVisit}`,
      kind: "followup",
      status,
      serviceId: h.serviceId,
      contact: h.contact,
      recipientName: h.name,
      recipientEmail: h.email,
      recipientPhone: h.phone,
      payload: {
        rhythm: true,
        rhythmDays: h.rhythmDays,
        lastVisit: h.lastVisit,
        serviceName: h.serviceName,
        vehicleTypeId: h.vehicleTypeId,
        vehicleLabel: h.vehicleLabel,
        dueBy: addDaysYmd(h.nextDue as string, FOLLOWUP_CATCHUP_DAYS),
      },
    })
    if (id) n++
  }
  return n
}
