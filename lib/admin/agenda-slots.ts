/**
 * L103 — créneaux libres de l'agenda du pro. Fonction PURE, mêmes règles et même ordre que `getAvailability`
 * (lib/booking/availability.ts) : jour passé, capacité, congés, synchro du téléphone (L82), horaires, délai de
 * prévenance, heures de début fixes (L75), RDV existants avec tampon. Les données sont lues une seule fois pour
 * toute la fenêtre par la page (scopées par le `companyId` de la session), au lieu de requêtes jour par jour.
 */

import { computeSlotStarts, parseFixedStarts, timeToMinutes } from "@/lib/booking/slot-times"
import type { AgendaDay } from "@/lib/admin/types"
import { computeTeamSlots, type StaffProfile } from "@/lib/team/staff-availability"

export type { AgendaDay }

/** Mêmes statuts que BLOCKING_STATUSES (lib/booking/queries, serveur) : vérifié par tests/l103-agenda.test.ts. */
export const AGENDA_BLOCKING_STATUSES = ["pending_deposit", "confirmed", "completed"] as const

export type AgendaSlotsInput = {
  dates: string[]
  /** Durée de la plus courte prestation active ; 0 = aucune prestation, aucun créneau. */
  durationMin: number
  settings: { maxVehiclesPerDay: number; bufferMin: number; slotIntervalMin: number; minNoticeHours: number }
  hours: { dayOfWeek: number; isOpen: boolean; openTime: string; closeTime: string; fixedStartTimes?: string | null }[]
  timeOff: { startDate: string; endDate: string; startTime: string | null; endTime: string | null }[]
  bookings: { date: string; startTime: string; endTime: string; status: string; vehicles: number; staffId?: number | null }[]
  /** L94 — mode équipe : créneau libre tant qu'un collaborateur l'est ; `only` = ceux d'un collaborateur ; `serviceIds` = compétences exigées. */
  team?: { staff: StaffProfile[]; only?: number | null; serviceIds?: number[] }
  external: (date: string) => { fullDay: boolean; ranges: { start: number; end: number }[] }
  /** Aujourd'hui dans le fuseau de l'entreprise. */
  today: string
  /** « Maintenant + délai de prévenance » dans le fuseau de l'entreprise. */
  notice: { date: string; minutes: number }
}

const isBlocking = (status: string) => (AGENDA_BLOCKING_STATUSES as readonly string[]).includes(status)

export function computeAgendaDays(i: AgendaSlotsInput): Record<string, AgendaDay> {
  const out: Record<string, AgendaDay> = {}
  const none = (reason: AgendaDay["reason"]): AgendaDay => ({ slots: [], reason })

  for (const date of i.dates) {
    if (!i.durationMin || i.durationMin <= 0) {
      out[date] = none("no_duration")
      continue
    }
    if (date < i.today) {
      out[date] = none("past")
      continue
    }
    const active = i.bookings.filter((b) => b.date.slice(0, 10) === date && isBlocking(b.status))
    const booked = active.reduce((n, b) => n + b.vehicles, 0)
    if (booked + 1 > i.settings.maxVehiclesPerDay) {
      out[date] = none("full")
      continue
    }
    const dayBlocks = i.timeOff.filter((r) => date >= r.startDate.slice(0, 10) && date <= r.endDate.slice(0, 10))
    if (dayBlocks.some((r) => !r.startTime || !r.endTime)) {
      out[date] = none("time_off")
      continue
    }
    const external = i.external(date)
    if (external.fullDay) {
      out[date] = none("time_off")
      continue
    }
    const dow = new Date(`${date}T12:00:00Z`).getUTCDay()
    const hours = i.hours.find((h) => h.dayOfWeek === dow)
    if (!hours || !hours.isOpen) {
      out[date] = none("closed")
      continue
    }

    const minStartFromNotice = i.notice.date < date ? 0 : i.notice.date > date ? 24 * 60 : i.notice.minutes
    const open = timeToMinutes(hours.openTime)
    const close = timeToMinutes(hours.closeTime)
    const rules = {
      durationMin: i.durationMin,
      step: i.settings.slotIntervalMin,
      buffer: i.settings.bufferMin,
      minStartFromNotice,
      blockedRanges: dayBlocks
        .map((r) => ({ start: timeToMinutes(r.startTime as string), end: timeToMinutes(r.endTime as string) }))
        .concat(external.ranges),
      fixedStarts: parseFixedStarts(hours.fixedStartTimes),
    }
    const busy = active.map((b) => ({ staffId: b.staffId ?? null, start: timeToMinutes(b.startTime), end: timeToMinutes(b.endTime) }))
    const slots = i.team
      ? computeTeamSlots({ ...rules, ...i.team, busy, date, dow, companyOpen: open, companyClose: close, serviceIds: i.team.serviceIds ?? [] })
      : computeSlotStarts({ ...rules, open, close, busy })
    out[date] = slots.length ? { slots } : none("full")
  }
  return out
}

/** Durée de la plus courte prestation active (0 si aucune). */
export function shortestDurationMin(services: { durationMin: number }[]): number {
  const durations = services.map((s) => s.durationMin).filter((d) => d > 0)
  return durations.length ? Math.min(...durations) : 0
}
