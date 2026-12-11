/**
 * L104 — « Déjà prévu ce jour-là » sous la date de « Nouveau RDV » : lecture seule, aucune règle de
 * disponibilité ici. Fonctions pures ; la lecture en base est dans l'action serveur de l'écran.
 */
import { BLOCKING_STATUSES } from "@/lib/booking/queries"

export { isValidIsoDate } from "@/lib/booking/admin-booking"

export type DayAgendaRow = { startTime: string; endTime: string; status: string; vehicleLabel: string; address: string | null; customerName?: string | null }
export type DayAgendaLine = { startTime: string; endTime: string; vehicles: string; city: string | null; customerName: string | null }

/** Commune seule (« 01630 Challex » → « Challex ») ; rien d'exploitable → null. */
export function dayAgendaCity(address: string | null): string | null {
  if (!address) return null
  const m = /\b\d{5}\s+([^,\d]+?)\s*(?:,|$)/.exec(address)
  const city = m?.[1]?.trim()
  return city || null
}

/** RDV qui occupent la journée (mêmes statuts que la disponibilité), triés par heure. */
export function buildDayAgenda(rows: DayAgendaRow[]): DayAgendaLine[] {
  return rows
    .filter((r) => BLOCKING_STATUSES.includes(r.status))
    .sort((a, b) => a.startTime.localeCompare(b.startTime))
    .map((r) => ({ startTime: r.startTime, endTime: r.endTime, vehicles: r.vehicleLabel, city: dayAgendaCity(r.address), customerName: r.customerName?.trim() || null }))
}
