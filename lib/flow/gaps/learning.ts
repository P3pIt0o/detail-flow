/**
 * L152 — compte rendu et apprentissage des offres de jours creux. Fichier PUR.
 * Aucun chiffre inventé : tout vient des offres réellement envoyées et des réservations réellement faites avec le code.
 */
import { formatPriceCompact } from "@/lib/booking/v2"
import { localHourInTz, todayInTz } from "@/lib/flow/automation/rules"
import { DEFAULT_GAP_WINDOW, GAP_LEARN_MIN_SENT, type GapWindow } from "./rules"

export type GapOutcomeRow = {
  /** Offre envoyée (instant d'envoi). */
  sentAt: Date
  /** Jour visé (AAAA-MM-JJ). */
  date: string
  /** Réservation confirmée ou terminée portant le code de l'offre, sinon null. */
  bookedAt: Date | null
  /** Prix payé après réduction (centimes) de cette réservation. */
  totalCents: number | null
  /** Prénom/nom du client, jour et heure de la réservation (journal « Marc a réservé mardi à 11:00 »). */
  customerName?: string | null
  bookingDate?: string | null
  bookingTime?: string | null
  serviceName?: string | null
}

export type Lead = "eve" | "early"
export type Slot = "morning" | "afternoon" | "evening"

export type GapSummary = {
  sent: number
  booked: number
  /** Somme des prix payés après réduction : seulement les vraies réservations. */
  revenueCents: number
  /** Idem, limité aux réservations faites dans les 7 derniers jours (tuile « cette semaine »). */
  weekRevenueCents: number
  bestLead: Lead | null
  bestSlot: Slot | null
  /** Phrase d'apprentissage, ou « Flow apprend encore » sous le seuil. */
  sentence: string
  learned: boolean
}

const DAY = 86_400_000
const dayGap = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY)

export const slotOf = (hour: number): Slot => (hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening")
const SLOT_START: Record<Slot, number> = { morning: 9, afternoon: 14, evening: 17 }
const SLOT_END: Record<Slot, number> = { morning: 12, afternoon: 17, evening: 19 }
const SLOT_PHRASE: Record<Slot, string> = { morning: "le matin", afternoon: "l'après-midi", evening: "en fin de journée" }

/** Meilleur groupe par taux de réservation ; null sans 2 groupes à comparer, sans réservation ou à égalité. */
function best<K extends string>(rows: Array<{ key: K; booked: boolean }>): K | null {
  const stats = new Map<K, { sent: number; booked: number }>()
  for (const r of rows) {
    const s = stats.get(r.key) ?? { sent: 0, booked: 0 }
    s.sent++
    if (r.booked) s.booked++
    stats.set(r.key, s)
  }
  if (stats.size < 2) return null
  let top: { key: K; rate: number } | null = null
  let tie = false
  for (const [key, s] of stats) {
    if (s.booked === 0) continue
    const rate = s.booked / s.sent
    if (!top || rate > top.rate) {
      top = { key, rate }
      tie = false
    } else if (rate === top.rate) tie = true
  }
  return top && !tie ? top.key : null
}

/** `auto` : Flow envoie seul. Sinon la fenêtre apprise n'est pas appliquée : on constate, sans rien promettre. */
export function summarizeGaps(rows: GapOutcomeRow[], tz: string, now: Date = new Date(), auto = true): GapSummary {
  const booked = rows.filter((r) => r.bookedAt)
  const revenueCents = booked.reduce((n, r) => n + Math.max(0, r.totalCents ?? 0), 0)
  const weekAgo = now.getTime() - 7 * DAY
  const weekRevenueCents = booked.reduce((n, r) => ((r.bookedAt as Date).getTime() >= weekAgo ? n + Math.max(0, r.totalCents ?? 0) : n), 0)
  const enough = rows.length >= GAP_LEARN_MIN_SENT && booked.length >= 1
  const bestLead = enough
    ? best(rows.map((r) => ({ key: (dayGap(todayInTz(r.sentAt, tz), r.date) <= 1 ? "eve" : "early") as Lead, booked: !!r.bookedAt })))
    : null
  const bestSlot = enough ? best(rows.map((r) => ({ key: slotOf(localHourInTz(r.sentAt, tz)), booked: !!r.bookedAt }))) : null
  const parts: string[] = []
  // Seul « la veille » change réellement le comportement (windowFrom) : jamais de promesse « plus tôt ».
  if (bestLead === "eve") parts.push("j'écris la veille")
  if (bestSlot) parts.push(bestLead === "eve" ? SLOT_PHRASE[bestSlot] : `j'écris ${SLOT_PHRASE[bestSlot]}`)
  const learned = parts.length > 0
  // La mesure porte sur le moment d'ENVOI : ne rien affirmer sur le moment de réservation.
  const why = [bestLead === "eve" ? "la veille" : null, bestSlot ? SLOT_PHRASE[bestSlot] : null]
    .filter(Boolean)
    .join(" et celles envoyées ")
  return {
    sent: rows.length,
    booked: booked.length,
    revenueCents,
    weekRevenueCents,
    bestLead,
    bestSlot,
    learned,
    sentence: !learned
      ? "Flow apprend encore : il faut quelques offres de plus pour savoir quand écrire."
      : auto
        ? `Prochaine fois, ${parts.join(" ")} : les offres envoyées ${why} sont les plus réservées.`
        : `Les offres envoyées ${why} sont les plus réservées.`,
  }
}

/** Fenêtre d'envoi automatique pour la fois suivante, selon ce qui a le mieux marché (sinon valeurs par défaut). */
export function windowFrom(s: Pick<GapSummary, "bestLead" | "bestSlot">): GapWindow {
  return {
    leadDays: s.bestLead === "eve" ? 1 : DEFAULT_GAP_WINDOW.leadDays,
    fromHour: s.bestSlot ? SLOT_START[s.bestSlot] : DEFAULT_GAP_WINDOW.fromHour,
    toHour: s.bestSlot ? SLOT_END[s.bestSlot] : DEFAULT_GAP_WINDOW.toHour,
  }
}

export type GapJournalLine = { date: string; text: string; detail?: string }

/** « Nom de la prestation, 79 € · il y a 2 h ». */
function bookingDetail(r: GapOutcomeRow, now: Date): string {
  const hours = Math.max(0, Math.floor((now.getTime() - (r.bookedAt as Date).getTime()) / 3_600_000))
  const what = [r.serviceName, r.totalCents == null ? null : formatPriceCompact(r.totalCents)].filter(Boolean).join(", ")
  const ago = hours < 24 ? `il y a ${hours} h` : `il y a ${Math.floor(hours / 24)} j`
  return what ? `${what} · ${ago}` : ago
}

/** « Hier à 18:00 », sous la ligne d'une offre. */
function sentLabel(at: Date, tz: string, label: (ymd: string) => string, now: Date): string {
  const day = todayInTz(at, tz)
  const ago = dayGap(day, todayInTz(now, tz))
  const time = at.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: tz })
  return `${ago === 0 ? "Aujourd'hui" : ago === 1 ? "Hier" : `Le ${label(day)}`} à ${time}`
}

/** « Offre du 9 décembre : envoyée à 6 clients, 2 ont réservé. » (5 jours les plus récents). */
export function gapJournal(rows: GapOutcomeRow[], label: (ymd: string) => string, now: Date = new Date(), tz = "Europe/Paris"): GapJournalLine[] {
  const byDate = new Map<string, { sent: number; booked: number; at: Date }>()
  for (const r of rows) {
    const d = byDate.get(r.date) ?? { sent: 0, booked: 0, at: r.sentAt }
    if (r.sentAt < d.at) d.at = r.sentAt
    d.sent++
    if (r.bookedAt) d.booked++
    byDate.set(r.date, d)
  }
  const bookings: GapJournalLine[] = rows
    .filter((r) => r.bookedAt && r.customerName && r.bookingDate && r.bookingTime)
    .sort((a, b) => (b.bookedAt as Date).getTime() - (a.bookedAt as Date).getTime())
    .slice(0, 3)
    .map((r) => ({
      date: r.date,
      text: `${(r.customerName as string).trim().split(/\s+/)[0]} a réservé le ${label(r.bookingDate as string)} à ${r.bookingTime}.`,
      detail: bookingDetail(r, now),
    }))
  const days = [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .slice(0, 5)
    .map(([date, d]) => ({
      date,
      text: `Offre du ${label(date)} : envoyée à ${d.sent} client${d.sent > 1 ? "s" : ""}, ${
        d.booked === 0 ? "aucune réservation pour l'instant" : d.booked === 1 ? "1 a réservé" : `${d.booked} ont réservé`
      }.`,
      detail: sentLabel(d.at, tz, label, now),
    }))
  return [...bookings, ...days]
}
