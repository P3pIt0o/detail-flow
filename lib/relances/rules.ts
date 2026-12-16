/**
 * L168 — Règles PURES des relances : ce qui bloque, quand écrire, qui est exclu.
 * Aucune base, aucun e-mail.
 */
import { parisClock } from "@/lib/newsletter/campaign"

export type Blocker = "services" | "hours" | "booking" | "absent"
export type PillBlocker = Blocker | "activation"

export type RelanceSend = { blocker: Blocker; rank: number; dayKey: string; status?: string }

export type Snapshot = {
  companyId: number
  name: string
  slug: string
  status: string
  customSiteKey: string | null
  createdAt: Date
  ownerEmail: string | null
  ownerName: string | null
  ownerVerified: boolean
  ownerSuperAdmin: boolean
  activated: boolean
  serviceCount: number
  firstServiceAt: Date | null
  hoursDone: boolean
  bookingCount: number
  /** La page publique accepte les réservations (mode et licence). */
  bookingOpen: boolean
  lastSeenAt: Date
  paused: boolean
  /** Adresse du gérant désinscrite, en rebond ou en plainte (L109). */
  unsubscribed: boolean
  fillRequested: boolean
  /** Une session ou une visite a été vue : sinon `lastSeenAt` n'est que la création. */
  visitKnown: boolean
  sends: RelanceSend[]
}

export const BLOCKER_LABELS: Record<PillBlocker, string> = {
  activation: "Compte non activé",
  services: "Aucune prestation",
  hours: "Horaires à vérifier",
  booking: "Aucune réservation",
  absent: "Pas revenu",
}

export const RELANCE_HOUR = 10
/** Lundi, mercredi, jeudi, vendredi (le mardi est celui du ticket des nouveautés). */
export const RELANCE_WEEKDAYS: readonly number[] = [1, 3, 4, 5]
export const MAX_PER_BLOCKER = 3
export const MIN_DAYS_BETWEEN = 7
export const DAILY_CAP = 20
export const ABSENT_DAYS = 14

const DAY_MS = 86_400_000
const age = (d: Date, now: Date) => (now.getTime() - d.getTime()) / DAY_MS
const addDays = (dayKey: string, n: number) => new Date(Date.parse(`${dayKey}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)

/** Premier blocage non levé (les quatre qui ont une relance). */
export function currentBlocker(s: Snapshot, now: Date): Blocker | null {
  // Une réservation reçue prouve qu'une prestation est proposée (démo gardée à son prix comprise).
  if (s.serviceCount === 0 && s.bookingCount === 0) return "services"
  // Des réservations prouvent que les créneaux conviennent, même restés ceux par défaut.
  if (!s.hoursDone && s.bookingCount === 0) return "hours"
  if (s.bookingCount === 0 && s.bookingOpen) return "booking"
  return s.visitKnown && age(s.lastSeenAt, now) >= ABSENT_DAYS ? "absent" : null
}

/** Pastille de la liste : le compte jamais activé passe avant le reste. */
export function pillBlocker(s: Snapshot, now: Date): PillBlocker | null {
  return s.activated ? currentBlocker(s, now) : "activation"
}

/** Date à partir de laquelle le blocage mérite une première relance. */
function eligibleFrom(s: Snapshot, blocker: Blocker): Date {
  const after = (d: Date, days: number) => new Date(d.getTime() + days * DAY_MS)
  if (blocker === "services") return after(s.createdAt, 1)
  if (blocker === "hours") return after(s.firstServiceAt ?? s.createdAt, 1)
  if (blocker === "booking") return after(s.createdAt, 7)
  return after(s.lastSeenAt, ABSENT_DAYS)
}

export function isExcluded(s: Snapshot): boolean {
  if (s.status === "SUSPENDED" || s.status === "ARCHIVED") return true
  if (s.customSiteKey || s.paused || s.ownerSuperAdmin || !s.ownerVerified) return true
  const domain = (s.ownerEmail ?? "").trim().toLowerCase().split("@")[1]
  return !domain || /(^|\.)example\.[a-z]+$|\.test$/.test(domain)
}

const lastSendDay = (s: Snapshot) => s.sends.reduce<string | null>((max, x) => (!max || x.dayKey > max ? x.dayKey : max), null)

function nextRank(s: Snapshot, blocker: Blocker): number | null {
  const rank = s.sends.filter((x) => x.blocker === blocker).reduce((max, x) => Math.max(max, x.rank), 0) + 1
  return rank > MAX_PER_BLOCKER ? null : rank
}

/** « Remplis-les pour moi » demandé : la balle est chez DetailFlow. */
const awaitsFill = (s: Snapshot, blocker: Blocker) => blocker === "services" && s.fillRequested

/** La relance à envoyer maintenant (hors créneau horaire), sinon null. */
export function dueRelance(s: Snapshot, now: Date): { blocker: Blocker; rank: number } | null {
  if (isExcluded(s)) return null
  const blocker = currentBlocker(s, now)
  if (!blocker || awaitsFill(s, blocker) || eligibleFrom(s, blocker) > now) return null
  const last = lastSendDay(s)
  if (last && parisClock(now).dayKey < addDays(last, MIN_DAYS_BETWEEN)) return null
  const rank = nextRank(s, blocker)
  return rank ? { blocker, rank } : null
}

/** Prochain jour d'envoi prévu (affichage super-admin), null si rien ne partira. */
export function nextRelance(s: Snapshot, now: Date): { dayKey: string; rank: number } | null {
  if (isExcluded(s) || s.unsubscribed) return null
  const blocker = currentBlocker(s, now)
  const rank = blocker && !awaitsFill(s, blocker) ? nextRank(s, blocker) : null
  if (!blocker || !rank) return null
  const today = parisClock(now)
  const last = lastSendDay(s)
  const from = parisClock(eligibleFrom(s, blocker))
  // Éligible après l'envoi de 10 h : ce jour-là est passé.
  const fromDay = from.hour >= RELANCE_HOUR ? addDays(from.dayKey, 1) : from.dayKey
  let dayKey = [today.hour > RELANCE_HOUR ? addDays(today.dayKey, 1) : today.dayKey, fromDay, last ? addDays(last, MIN_DAYS_BETWEEN) : ""]
    .sort()
    .at(-1)!
  while (!RELANCE_WEEKDAYS.includes(new Date(`${dayKey}T12:00:00Z`).getUTCDay())) dayKey = addDays(dayKey, 1)
  return { dayKey, rank }
}

/** « 2026-12-16 » → « 16/12 ». */
export const shortDay = (dayKey: string) => `${dayKey.slice(8, 10)}/${dayKey.slice(5, 7)}`

/** État affiché dans la liste : relance récente, sinon la prochaine. */
export function relanceState(s: Snapshot, now: Date, sendingEnabled = true): string | null {
  if (s.paused) return "relances en pause"
  if (s.unsubscribed) return "désinscrit"
  const today = parisClock(now).dayKey
  const last = [...s.sends].sort((a, b) => b.dayKey.localeCompare(a.dayKey))[0]
  if (last && today < addDays(last.dayKey, MIN_DAYS_BETWEEN)) {
    const when = last.dayKey === today ? "aujourd'hui" : last.dayKey === addDays(today, -1) ? "hier" : `le ${shortDay(last.dayKey)}`
    const rank = `relance ${last.rank}/${MAX_PER_BLOCKER}`
    if (last.status === "failed") return `${rank} non envoyée`
    return last.status === "sending" ? `${rank} à confirmer` : `${rank} ${when}`
  }
  const next = nextRelance(s, now)
  if (!next) return null
  return sendingEnabled ? `prochaine ${shortDay(next.dayKey)}` : "envoi suspendu"
}

/** Prénom du contact, ou null s'il n'est pas connu. */
export function firstNameOf(name: string | null | undefined): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0]
  return first && !first.includes("@") ? first.slice(0, 40) : null
}
