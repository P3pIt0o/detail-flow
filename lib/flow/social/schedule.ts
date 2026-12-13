import { EVENING_SLOT } from "./config"

/**
 * L127 — créneau du soir : prochain 18 h 30 dans le fuseau de l'entreprise
 * (heure d'été / d'hiver gérées par Intl). Fichier PUR.
 */

type Parts = { y: number; m: number; d: number; h: number; min: number }

function partsIn(date: Date, tz: string): Parts {
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]))
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute }
}

function safeTz(tz: string | null | undefined): string {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz || "Europe/Paris" })
    return tz || "Europe/Paris"
  } catch {
    return "Europe/Paris"
  }
}

/** Instant UTC de l'heure locale y-m-d h:min dans `tz`. */
function zonedToUtc(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
  const wanted = Date.UTC(y, m - 1, d, h, min)
  let guess = wanted
  for (let i = 0; i < 3; i++) {
    const p = partsIn(new Date(guess), tz)
    const seen = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min)
    const diff = wanted - seen
    if (diff === 0) break
    guess += diff
  }
  return new Date(guess)
}

/** L182 — « AAAA-MM-JJ » + « HH:MM » saisis dans `tz` → instant UTC ; null si la saisie est impossible. */
export function zonedDateTime(date: string, time: string, tz: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time)
  if (!d || !t) return null
  const [y, m, day] = [+d[1], +d[2], +d[3]]
  const check = new Date(Date.UTC(y, m - 1, day))
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== day) return null
  return zonedToUtc(y, m, day, +t[1], +t[2], safeTz(tz))
}

/** Prochain créneau du soir strictement après `now` (+ 5 min de marge). */
export function nextEveningSlot(now: Date, timezone: string | null | undefined): Date {
  const tz = safeTz(timezone)
  const today = partsIn(now, tz)
  const slot = zonedToUtc(today.y, today.m, today.d, EVENING_SLOT.hour, EVENING_SLOT.minute, tz)
  if (slot.getTime() > now.getTime() + 5 * 60 * 1000) return slot
  const tomorrow = new Date(Date.UTC(today.y, today.m - 1, today.d + 1))
  return zonedToUtc(
    tomorrow.getUTCFullYear(),
    tomorrow.getUTCMonth() + 1,
    tomorrow.getUTCDate(),
    EVENING_SLOT.hour,
    EVENING_SLOT.minute,
    tz,
  )
}

function hourLabel(date: Date, tz: string): string {
  const p = partsIn(date, tz)
  return p.min === 0 ? `${p.h} h` : `${p.h} h ${String(p.min).padStart(2, "0")}`
}

/** « ce soir à 18 h 30 », « demain à 18 h 30 » ou « le 3 déc. à 18 h 30 ». */
export function slotLabel(slot: Date, now: Date, timezone: string | null | undefined): string {
  const tz = safeTz(timezone)
  const a = partsIn(now, tz)
  const b = partsIn(slot, tz)
  const dayDiff = Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000)
  const hour = hourLabel(slot, tz)
  if (dayDiff === 0) return b.h >= 17 ? `ce soir à ${hour}` : `aujourd'hui à ${hour}`
  if (dayDiff === 1) return `demain à ${hour}`
  const day = new Intl.DateTimeFormat("fr-FR", { timeZone: tz, day: "numeric", month: "short" }).format(slot)
  return `le ${day} à ${hour}`
}
