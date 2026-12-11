/**
 * L103 — texte « Mes disponibilités » (repris de GroomFlow L227) : lecture seule, aucun créneau réservé ni bloqué.
 * Fonction PURE : elle reprend les créneaux libres déjà calculés pour l'agenda (`computeAgendaDays`).
 */

import { addDaysIso } from "@/lib/admin/agenda"
import { timeToMinutes } from "@/lib/booking/slot-times"

const DAYS_AHEAD = 14
const MAX_DAYS = 3

const dayLabel = (date: string) =>
  new Date(`${date}T00:00:00Z`)
    .toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
    .replace(/ 1 /, " 1er ")

const hourLabel = (time: string) => {
  const min = timeToMinutes(time)
  const m = min % 60
  return `${Math.floor(min / 60)} h${m ? ` ${String(m).padStart(2, "0")}` : ""}`
}

/** Les 3 prochains jours qui ont un créneau, sur 14 jours à partir de `today` ; `null` = aucune disponibilité. */
export function buildMyAvailabilityText(
  days: Record<string, { slots: string[] }>,
  today: string,
  durationMin: number,
): string | null {
  const lines: string[] = []
  for (let i = 0; i < DAYS_AHEAD && lines.length < MAX_DAYS; i++) {
    const date = addDaysIso(today, i)
    const slots = days[date]?.slots ?? []
    if (!slots.length) continue
    // Deuxième proposition : le premier créneau qui commence après la fin du premier.
    const second = slots.find((s) => timeToMinutes(s) >= timeToMinutes(slots[0]) + durationMin)
    lines.push(`- ${dayLabel(date)} : ${[slots[0], ...(second ? [second] : [])].map(hourLabel).join(" ou ")}`)
  }
  return lines.length ? ["Voici mes prochaines disponibilités :", ...lines].join("\n") : null
}
