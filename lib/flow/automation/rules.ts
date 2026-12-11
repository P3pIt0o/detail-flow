/**
 * Règles PURES des automatisations Flow (L130) : dates, fenêtres, seuils,
 * remise, choix du canal. Aucun accès base, aucun mot du métier.
 */
import type { FlowSeason } from "./pack"
import { tenantLocalToInstant } from "@/lib/notifications/schedule"

/** Un client ne reçoit pas deux relances en moins de 30 jours. */
export const MIN_DAYS_BETWEEN_FOLLOWUPS = 30
/** Une échéance de relance dépassée de plus de 30 jours n'est pas rattrapée. */
export const FOLLOWUP_CATCHUP_DAYS = 30
/** Ancien client : aucune prestation depuis 60 jours (et rien à venir). */
export const FORMER_CLIENT_IDLE_DAYS = 60
/** Horizon de surveillance météo. */
export const WEATHER_HORIZON_HOURS = 48
/** Envoi automatique : 20 messages au plus par passe et par entreprise. */
export const AUTO_SEND_LIMIT = 20
/** Envoi automatique entre 9 h et 19 h, heure de l'entreprise. */
export const SEND_HOUR_FROM = 9
export const SEND_HOUR_TO = 19

const DAY_MS = 86400000

function parts(now: Date, timeZone: string): Record<string, string> {
  const map: Record<string, string> = {}
  try {
    for (const p of new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
    }).formatToParts(now)) {
      map[p.type] = p.value
    }
  } catch {
    return parts(now, "Europe/Paris")
  }
  return map
}

/** Date du jour (YYYY-MM-DD) dans le fuseau de l'entreprise. */
export function todayInTz(now: Date, timeZone: string): string {
  const p = parts(now, timeZone)
  return `${p.year}-${p.month}-${p.day}`
}

/** Heure locale (0-23) dans le fuseau de l'entreprise. */
export function localHourInTz(now: Date, timeZone: string): number {
  return Number(parts(now, timeZone).hour)
}

export function withinSendHours(now: Date, timeZone: string): boolean {
  const h = localHourInTz(now, timeZone)
  return h >= SEND_HOUR_FROM && h < SEND_HOUR_TO
}

function ymdToUtc(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number)
  return Date.UTC(y, m - 1, d)
}

function utcToYmd(t: number): string {
  return new Date(t).toISOString().slice(0, 10)
}

export function addDaysYmd(ymd: string, days: number): string {
  return utcToYmd(ymdToUtc(ymd) + days * DAY_MS)
}

/** Ajoute des mois ; le jour est ramené au dernier jour du mois si besoin. */
export function addMonthsYmd(ymd: string, months: number): string {
  const [y, m, d] = ymd.split("-").map(Number)
  const target = new Date(Date.UTC(y, m - 1 + months, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(d, lastDay))
  return utcToYmd(target.getTime())
}

/** État d'une relance : trop tôt, due, ou échéance manquée (non rattrapée). */
export function followupState(serviceYmd: string, months: number, todayYmd: string): "early" | "due" | "missed" {
  const due = addMonthsYmd(serviceYmd, months)
  if (todayYmd < due) return "early"
  if (todayYmd <= addDaysYmd(due, FOLLOWUP_CATCHUP_DAYS)) return "due"
  return "missed"
}

/** Saison en cours (fenêtres du pack), avec l'année pour l'unicité. */
export function seasonFor(seasons: readonly FlowSeason[], todayYmd: string): { season: FlowSeason; year: number } | null {
  const md = todayYmd.slice(5)
  const season = seasons.find((s) => md >= s.from && md <= s.to)
  return season ? { season, year: Number(todayYmd.slice(0, 4)) } : null
}

export type HourlyForecast = { time: Date[]; precipitation: number[]; temperature: number[] }
export type WeatherAlert = { kind: "rain" | "frost"; at: Date }

/**
 * Première heure gênante PENDANT le créneau [start, end) : pluie ≥ seuil (mm/h)
 * ou température ≤ seuil (°C). Une heure de prévision couvre [t, t + 1 h).
 */
export function detectWeatherAlert(
  f: HourlyForecast,
  start: Date,
  end: Date,
  th: { rainMmPerHour: number; frostMaxC: number },
): WeatherAlert | null {
  for (let i = 0; i < f.time.length; i++) {
    const t = f.time[i].getTime()
    if (t + 3600000 <= start.getTime() || t >= end.getTime()) continue
    const rain = f.precipitation[i]
    const temp = f.temperature[i]
    if (Number.isFinite(rain) && rain >= th.rainMmPerHour) return { kind: "rain", at: f.time[i] }
    if (Number.isFinite(temp) && temp <= th.frostMaxC) return { kind: "frost", at: f.time[i] }
  }
  return null
}

/**
 * Remise saisie par le pro, en euros (« 10 » ou « 10,50 »). Vide = aucune.
 * Doit être > 0 et strictement inférieure au prix. Renvoyée en centimes.
 */
export function parseDiscountCents(raw: unknown, priceCents: number): { ok: true; cents: number | null } | { ok: false } {
  const s = typeof raw === "string" ? raw.trim() : ""
  if (!s) return { ok: true, cents: null }
  if (!/^\d{1,6}([.,]\d{1,2})?$/.test(s)) return { ok: false }
  const cents = Math.round(Number(s.replace(",", ".")) * 100)
  if (!Number.isInteger(cents) || cents <= 0 || cents >= priceCents) return { ok: false }
  return { ok: true, cents }
}

export function normalizeEmailContact(email: string | null | undefined): string | null {
  const v = (email ?? "").trim().toLowerCase()
  if (v.length < 6 || v.length > 254) return null
  return /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:.]{2,}$/.test(v) ? v : null
}

/** Mobile français (06/07) au format international sans « + », sinon null. */
export function normalizeFrenchMobilePhone(raw: string | null | undefined): string | null {
  let d = (raw ?? "").replace(/[^\d+]/g, "")
  if (d.startsWith("+")) d = d.slice(1)
  if (d.startsWith("00")) d = d.slice(2)
  if (d.startsWith("0") && d.length === 10) d = `33${d.slice(1)}`
  return /^33[67]\d{8}$/.test(d) ? d : null
}

/** Clé stable d'un client : e-mail normalisé, sinon mobile. */
export function contactKey(email: string | null | undefined, phone: string | null | undefined): string | null {
  const e = normalizeEmailContact(email)
  if (e) return e
  const p = normalizeFrenchMobilePhone(phone)
  return p ? `tel:${p}` : null
}

export type Channel = "sms" | "email"

/** SMS si mobile français, droit `sms` et solde ; sinon e-mail ; sinon rien. */
export function pickChannel(input: {
  phone: string | null | undefined
  email: string | null | undefined
  smsAllowed: boolean
  smsBalance: number
}): Channel | null {
  if (input.smsAllowed && input.smsBalance > 0 && normalizeFrenchMobilePhone(input.phone)) return "sms"
  if (normalizeEmailContact(input.email)) return "email"
  return null
}

/**
 * Une proposition est-elle périmée ?
 *  - météo : le rendez-vous (date + heure du payload) a commencé ;
 *  - relance : la date limite (`dueBy`, échéance + 30 jours) est dépassée ;
 *  - offre de saison : la fenêtre de la saison (`dueBy`, dernier jour) est passée.
 * Payload illisible pour une alerte météo = périmée (jamais d'envoi douteux).
 */
export function isProposalExpired(kind: string, payload: Record<string, unknown>, now: Date, timeZone: string): boolean {
  if (kind === "weather") {
    const start = tenantLocalToInstant(String(payload.date ?? ""), String(payload.time ?? ""), timeZone)
    return !start || start.getTime() <= now.getTime()
  }
  if ((kind === "followup" || kind === "season_offer") && typeof payload.dueBy === "string" && /^\d{4}-\d{2}-\d{2}$/.test(payload.dueBy)) {
    return todayInTz(now, timeZone) > payload.dueBy
  }
  return false
}

/** Prix lisible : 12900 → « 129 € », 12950 → « 129,50 € ». */
export function formatEuros(cents: number): string {
  const euros = Math.floor(cents / 100)
  const rest = cents % 100
  return rest ? `${euros},${String(rest).padStart(2, "0")} €` : `${euros} €`
}

/** Prénom pour « Bonjour … » (premier mot du nom). */
export function firstNameOf(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? ""
}
