/**
 * L103 — règles PURES de l'agenda (reprises de GroomFlow L121/L166, adaptées). Dates « AAAA-MM-JJ » et heures
 * « HH:MM » restent du texte : le jour et l'heure affichés sont ceux enregistrés par l'entreprise. Les calculs de
 * calendrier passent par midi UTC, qui ne tombe jamais sur un changement d'heure.
 */

const noon = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`)

/** 0 = dimanche … 6 = samedi, comme `business_hours.dayOfWeek`. */
export const weekdayOf = (iso: string) => noon(iso).getUTCDay()

export function addDaysIso(iso: string, days: number): string {
  const d = noon(iso)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export const mondayOf = (iso: string) => addDaysIso(iso, -((weekdayOf(iso) + 6) % 7))

/** Même jour du mois voisin, ramené au dernier jour s'il n'existe pas (31 janvier → 28 février). */
export function addMonthsIso(iso: string, months: number): string {
  const d = noon(iso)
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + months)
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, lastDay))
  return d.toISOString().slice(0, 10)
}

/** Date et minutes depuis minuit dans le fuseau de l'entreprise (fuseau invalide → Europe/Paris). */
export function zonedNow(timeZone: string | null | undefined, now = new Date()): { date: string; minutes: number } {
  const parts = (tz: string) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .reduce<Record<string, string>>((acc, p) => ((acc[p.type] = p.value), acc), {})
  let p: Record<string, string>
  try {
    p = parts(timeZone || "Europe/Paris")
  } catch {
    p = parts("Europe/Paris")
  }
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) }
}

export const slotHref = (date: string, time: string) => `/admin/reservations/nouveau?date=${date}&time=${time}`

/** « 1 rendez-vous prévu », « 3 rendez-vous prévus ». */
export const plannedLabel = (n: number) => `${n} rendez-vous prévu${n > 1 ? "s" : ""}`
/** « 0 créneau libre », « 9 créneaux libres ». */
export const slotsLabel = (n: number) => `${n} ${n > 1 ? "créneaux libres" : "créneau libre"}`

/** RDV prévus : tout sauf les annulés. */
export const countPlanned = (rows: { status: string }[]) => rows.filter((r) => r.status !== "cancelled").length

/** Total du jour (règle existante) : RDV confirmés et terminés, prix enregistrés (jamais recalculés). */
export const dayRevenueCents = (rows: { status: string; totalCents: number }[]) =>
  rows.filter((r) => r.status === "confirmed" || r.status === "completed").reduce((s, r) => s + r.totalCents, 0)

/** Heures proposées dans Nouveau RDV : créneaux libres du jour, plus l'heure déjà choisie (créneau touché, « Autre heure »). */
export const timeChoices = (slots: string[], current: string): string[] =>
  !current || slots.includes(current) ? slots : [...slots, current].sort()

export type TimelineEntry<B> = { kind: "booking"; time: string; booking: B } | { kind: "free"; time: string }

/** Frise du jour : RDV et créneaux libres mêlés, triés par heure (à heure égale, le RDV d'abord). */
export function dayTimeline<B extends { startTime: string }>(bookings: B[], slots: string[]): TimelineEntry<B>[] {
  const entries: TimelineEntry<B>[] = [
    ...bookings.map((b) => ({ kind: "booking" as const, time: b.startTime, booking: b })),
    ...slots.map((time) => ({ kind: "free" as const, time })),
  ]
  return entries.sort((a, b) => a.time.localeCompare(b.time) || (a.kind === "booking" ? -1 : 1))
}
