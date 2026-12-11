/**
 * L152 — « Remplir mes jours creux » : règles PURES (aucune base, aucun réseau).
 * Jour creux, plafonds, prix de l'offre, lien de réservation, code personnel.
 */
import { addDaysYmd } from "@/lib/flow/automation/rules"
import { LEARN_MIN_SENT } from "@/lib/flow/engine/learning"
import { isPromotionLive } from "@/lib/booking/promotions/validate"
import { timeToMinutes } from "@/lib/booking/slot-times"
import type { Promotion } from "@/lib/booking/promotions/types"

/** Réduction maximale que le pro peut autoriser (centimes) : pastilles de la fiche, plus « autre montant ». */
export const GAP_MAX_CHOICES = [500, 1000, 2000] as const
export const DEFAULT_GAP_MAX_CENTS = 1000
/** Offres (jours traités) par semaine glissante. */
export const GAP_PER_WEEK_CHOICES = [1, 2, 3, 5] as const
export const DEFAULT_GAP_PER_WEEK = 2
export const GAP_MODES = ["auto", "ask", "off"] as const
export type GapMode = (typeof GAP_MODES)[number]
export const DEFAULT_GAP_MODE: GapMode = "ask"

/** 7 prochains jours ouvrés, cherchés dans les 14 prochains jours. */
export const GAP_OPEN_DAYS = 7
export const GAP_LOOKAHEAD_DAYS = 14
/** Un même client reçoit au plus une offre tous les 30 jours. */
export const GAP_CLIENT_COOLDOWN_DAYS = 30
/** Prochain passage attendu dans les 21 jours (ou dépassé) = prioritaire. */
export const GAP_DUE_WINDOW_DAYS = 21
/** Au plus 2 clients contactés par créneau libre. */
export const GAP_CLIENTS_PER_FREE_SLOT = 2
/** Même seuil d'apprentissage que tout le moteur. */
export const GAP_LEARN_MIN_SENT = LEARN_MIN_SENT

export const isGapMode = (v: unknown): v is GapMode => (GAP_MODES as readonly unknown[]).includes(v)
/** Euros entiers de 1 à 999 (borne technique de saisie, pas un tarif). */
export const isGapMaxCents = (v: unknown): v is number => Number.isInteger(v) && (v as number) % 100 === 0 && (v as number) >= 100 && (v as number) <= 99_900
export const isGapPerWeek = (v: unknown): v is number => (GAP_PER_WEEK_CHOICES as readonly unknown[]).includes(v)

export type GapDay = { date: string; free: number; total: number }

/** Au moins la moitié des créneaux du jour est libre (et il en reste au moins un). */
export function isGapDay(d: GapDay): boolean {
  return d.total > 0 && d.free > 0 && d.free * 2 >= d.total
}

/**
 * Jours à traiter : parmi les 7 prochains jours ouverts à partir de DEMAIN (envoi au plus tard la veille),
 * jours creux non déjà traités, dans la limite des offres restantes de la semaine.
 */
export function pickGapDays<D extends GapDay>(i: {
  days: D[]
  today: string
  alreadyProposed: ReadonlySet<string>
  usedThisWeek: number
  perWeek: number
}): D[] {
  const room = Math.max(0, i.perWeek - i.usedThisWeek)
  if (room === 0) return []
  const horizon = addDaysYmd(i.today, GAP_LOOKAHEAD_DAYS)
  const open = [...i.days]
    .filter((d) => d.date > i.today && d.date <= horizon && d.total > 0)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .slice(0, GAP_OPEN_DAYS)
  return open.filter((d) => isGapDay(d) && !i.alreadyProposed.has(d.date)).slice(0, room)
}

/** Places encore réservables : départs libres qui ne se chevauchent pas, bornés par la capacité restante du jour. */
export function countPlaces(slots: readonly string[], durationMin: number, bufferMin: number, vehiclesLeft: number): number {
  let places = 0
  let next = 0
  for (const slot of [...slots].sort()) {
    const start = timeToMinutes(slot)
    if (start < next) continue
    places++
    next = start + durationMin + bufferMin
  }
  return Math.max(0, Math.min(places, vehiclesLeft))
}

export const maxRecipients = (places: number) => Math.max(0, Math.floor(places)) * GAP_CLIENTS_PER_FREE_SLOT

export type GapOffer = { ok: true; discountCents: number; finalCents: number } | { ok: false; reason: "over_max" | "invalid" }

/** Prix de l'offre : prix réel − réduction, jamais sous 0, en centimes ; réduction > maximum refusée. */
export function buildOffer(i: { priceCents: number; discountCents: number; maxCents: number }): GapOffer {
  const ints = [i.priceCents, i.discountCents, i.maxCents]
  if (!ints.every((n) => Number.isInteger(n) && n >= 0) || i.priceCents <= 0 || i.discountCents <= 0) return { ok: false, reason: "invalid" }
  if (i.discountCents > i.maxCents) return { ok: false, reason: "over_max" }
  const discountCents = Math.min(i.discountCents, i.priceCents)
  return { ok: true, discountCents, finalCents: i.priceCents - discountCents }
}

/** Pourquoi aucun prix ne peut être annoncé (promotion en cours d'ici le jour visé, équivalence), sinon null. */
export function gapBlockReason(
  engine: { ok: false } | { ok: true; promotions: Promotion[]; equivalences: unknown[] },
  now: Date,
  date: string,
): string | null {
  if (!engine.ok) return "Offres suspendues : vos promotions sont momentanément illisibles."
  const target = new Date(`${date}T12:00:00Z`)
  if (engine.promotions.some((p) => isPromotionLive(p, now) || isPromotionLive(p, target))) {
    return "Offres suspendues : une promotion automatique est en cours, le prix annoncé pourrait être faux."
  }
  if (engine.equivalences.length > 0) return "Offres suspendues : une règle d'équivalence entre prestations est active, le prix annoncé pourrait être faux."
  return null
}

/* ------------------------------ Lien de réservation ----------------------------- */

const YMD = /^\d{4}-\d{2}-\d{2}$/
const CODE = /^[A-Z0-9]{4,24}$/

export function isRealYmd(v: unknown): v is string {
  if (typeof v !== "string" || !YMD.test(v)) return false
  const d = new Date(`${v}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

/** Lien habituel de réservation du tenant + prestation, jour et code déjà remplis. */
export function buildGapLink(base: string, p: { serviceId: number; vehicleTypeId: number; date: string; code: string }): string {
  const url = new URL(base)
  url.searchParams.set("service", String(p.serviceId))
  url.searchParams.set("vehicle", String(p.vehicleTypeId))
  url.searchParams.set("date", p.date)
  if (p.code) url.searchParams.set("promo", p.code)
  return url.toString()
}

export type GapParams = { serviceId?: number; vehicleTypeId?: number; date?: string; promo?: string }

/** Lecture prudente des paramètres du lien : tout ce qui est invalide ou inconnu est ignoré. */
export function parseGapParams(
  get: (key: string) => string | null,
  valid: { serviceIds: readonly number[]; vehicleTypeIds: readonly number[]; today?: string },
): GapParams {
  const out: GapParams = {}
  const service = Number(get("service"))
  if (valid.serviceIds.includes(service)) out.serviceId = service
  const vehicle = Number(get("vehicle"))
  if (valid.vehicleTypeIds.includes(vehicle)) out.vehicleTypeId = vehicle
  const date = get("date")
  if (isRealYmd(date) && (!valid.today || date >= valid.today)) out.date = date
  const promo = (get("promo") ?? "").trim().toUpperCase()
  if (CODE.test(promo)) out.promo = promo
  return out
}

/** Le code du lien est redemandé au serveur tant qu'il n'est pas appliqué et que le client ne l'a pas retiré. */
export function shouldApplyGapPromo(i: { auto: boolean; applied: boolean; vehicleTypeIds: readonly (number | null)[]; code: string }): boolean {
  // Le prix ne dépend que du gabarit : la remise s'affiche dès l'ouverture, avant marque et modèle.
  return i.auto && !i.applied && i.vehicleTypeIds.every((id) => id != null) && i.code !== ""
}

/** Le code du lien est appliqué mais le client a choisi un autre jour : le serveur le refuserait. */
export function isGapOffDay(gap: GapParams, appliedCode: string | undefined, date: string | null): boolean {
  return gap.promo != null && gap.date != null && appliedCode === gap.promo && date != null && date !== gap.date
}

/** Prix barré / prix de l'offre à afficher ; rien sans réduction. */
export function gapPrices(subtotalCents: number, discountCents: number): { beforeCents: number; afterCents: number } | null {
  return discountCents > 0 ? { beforeCents: subtotalCents, afterCents: Math.max(0, subtotalCents - discountCents) } : null
}

/** Alphabet sans voyelles ni caractères ambigus (0/1/O/I) : code non devinable, lisible. */
export const GAP_CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ23456789"
export const GAP_CODE_LENGTH = 10

export function codeFromBytes(bytes: Uint8Array): string {
  let out = ""
  for (let i = 0; i < GAP_CODE_LENGTH; i++) out += GAP_CODE_ALPHABET[(bytes[i] ?? 0) % GAP_CODE_ALPHABET.length]
  return out
}

/* ------------------------------- Envoi automatique ------------------------------ */

/** Une offre est-elle périmée ? Envoi au plus tard la veille du jour visé. */
export function isGapExpired(date: unknown, today: string): boolean {
  return !isRealYmd(date) || today >= date
}

/** Fenêtre d'envoi choisie (réglage appris, sinon valeurs par défaut). */
export type GapWindow = { leadDays: number; fromHour: number; toHour: number }
export const DEFAULT_GAP_WINDOW: GapWindow = { leadDays: 2, fromHour: 9, toHour: 19 }

/** Envoi automatique : seulement en mode Automatique, entre 9 h et 19 h, dans le délai choisi, jamais le jour même. */
export function canAutoLaunch(i: { mode: GapMode; withinHours: boolean; hour: number; daysUntil: number; window: GapWindow }): boolean {
  return i.mode === "auto" && i.withinHours && i.daysUntil >= 1 && i.daysUntil <= i.window.leadDays && i.hour >= i.window.fromHour && i.hour < i.window.toHour
}
