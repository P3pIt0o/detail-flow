/**
 * L69 — fichier .ics « Ajouter à mon agenda » pour le client final (pur, sans I/O).
 * Aucune donnée privée : ni prix, ni téléphone, ni e-mail, ni jeton de gestion.
 */
import { isValidTimeZone } from "@/lib/calendar-sync/ics-parse"
import { esc, fold, toMs, utcStamp } from "@/lib/calendar-sync/ics-feed"

export type ClientIcsInput = {
  reference: string
  date: string // YYYY-MM-DD (fuseau de l'entreprise)
  startTime: string // HH:MM
  endTime: string // HH:MM
  address: string
  durationLabel: string
  serviceNames: string[]
  companyName: string
  tz: string
}

/** UID distinct de `df-booking-<id>` (flux detailer L80). */
export const clientUid = (reference: string) => `df-client-${reference}@detailflow.fr`

/** null si l'horaire est invalide (pas de fichier). */
export function buildClientIcs(b: ClientIcsInput, now: Date = new Date()): string | null {
  const tz = isValidTimeZone(b.tz) ? b.tz : "Europe/Paris"
  const s = toMs(b.date, b.startTime, tz)
  const e = toMs(b.date, b.endTime, tz)
  if (s === null || e === null || e <= s) return null
  const service = b.serviceNames.filter(Boolean).join(" + ") || "Rendez-vous"
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//DetailFlow//Rendez-vous//FR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${clientUid(b.reference)}`,
    `DTSTAMP:${utcStamp(now.getTime())}`,
    `DTSTART:${utcStamp(s)}`,
    `DTEND:${utcStamp(e)}`,
    `SUMMARY:${esc(`${service} — ${b.companyName}`)}`,
  ]
  if (b.address.trim()) lines.push(`LOCATION:${esc(b.address.trim())}`)
  lines.push(
    `DESCRIPTION:${esc(`Durée : ${b.durationLabel}\nRéférence : ${b.reference}`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  )
  return lines.map(fold).join("\r\n") + "\r\n"
}
