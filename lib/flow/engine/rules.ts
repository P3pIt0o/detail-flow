/**
 * L153 — moteur Flow, règles communes à toutes les automatisations. Fichier PUR, aucun mot métier.
 */
import { SEND_HOUR_FROM, addDaysYmd, todayInTz } from "@/lib/flow/automation/rules"
import { formatInTenantTimeZone, tenantLocalToInstant } from "@/lib/notifications/schedule"

export type EngineMode = "auto" | "ask" | "off"

/** Un client reçoit au plus une demande d'avis sur cette période. */
export const REVIEW_CLIENT_DAYS = 90
export const JOURNAL_MAX = 15

/** Ce que devient une situation repérée : en file (envoi seul), proposition au pro, ou rien. */
export function engineStatus(mode: EngineMode, clientRecently = false): "queued" | "proposed" | null {
  if (mode === "off" || clientRecently) return null
  return mode === "auto" ? "queued" : "proposed"
}

export const weekRoom = (perWeek: number, used: number) => Math.max(0, perWeek - used)

/**
 * Instant d'envoi automatique ramené dans la plage 9 h - 19 h. Après 18 h 30 la passe suivante (toutes les
 * 30 minutes) tomberait hors plage : lendemain 9 h.
 */
export function deferToSendWindow(at: Date, tz: string): Date {
  const day = todayInTz(at, tz)
  const open = tenantLocalToInstant(day, `0${SEND_HOUR_FROM}:00`, tz)
  const last = tenantLocalToInstant(day, "18:30", tz)
  if (!open || !last) return at
  if (at < open) return open
  return at > last ? (tenantLocalToInstant(addDaysYmd(day, 1), `0${SEND_HOUR_FROM}:00`, tz) ?? at) : at
}

/** Tri stable : ce qui a réellement rapporté passe devant ; sans données, l'ordre ne change pas. */
export function rankByYield<T>(items: T[], yieldOf: (item: T) => number): T[] {
  return [...items].sort((a, b) => {
    const x = yieldOf(a)
    const y = yieldOf(b)
    return x === y ? 0 : y > x ? 1 : -1
  })
}

export type JournalEntry = { at: Date; text: string }
export type JournalLine = { date: string; text: string }

/** « Ce que Flow a fait » : le plus récent d'abord. */
export function buildEngineJournal(entries: JournalEntry[], tz: string): JournalLine[] {
  return [...entries]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, JOURNAL_MAX)
    .map((e) => ({ date: formatInTenantTimeZone(e.at, tz, { day: "numeric", month: "short", timeZone: tz }), text: e.text }))
}
