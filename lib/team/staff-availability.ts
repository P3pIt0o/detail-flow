/**
 * L94 — Disponibilité « au moins un collaborateur libre et compétent » (fonctions PURES, sans BDD).
 * Réutilise `computeSlotStarts` (L73/L75 : heures fixes, pas, tampon, préavis) pour chaque collaborateur :
 * les règles d'un créneau sont donc exactement celles du moteur actuel, appliquées par collaborateur.
 */
import { computeSlotStarts, minutesToTime, timeToMinutes } from "@/lib/booking/slot-times"

export type StaffProfile = {
  id: number
  sortOrder: number
  /** Horaires propres ; aucune ligne pour le jour = suit l'entreprise. */
  hours: Array<{ dayOfWeek: number; isOpen: boolean; openTime: string; closeTime: string }>
  timeOff: Array<{ id?: number; startDate: string; endDate: string; startTime: string | null; endTime: string | null }>
  /** Vide = compétent pour toute prestation. */
  serviceIds: number[]
}
export type Range = { start: number; end: number }
export type StaffBusy = { staffId: number; start: number; end: number }

export type TeamSlotInput = {
  staff: StaffProfile[]
  busy: StaffBusy[]
  date: string
  dow: number
  companyOpen: number
  companyClose: number
  durationMin: number
  step: number
  buffer: number
  minStartFromNotice: number
  /** Blocages de l'entreprise (congés sur plage, agenda du téléphone) : valent pour tous. */
  blockedRanges: Range[]
  fixedStarts?: string[]
  /** Prestations du panier : le collaborateur doit être compétent pour toutes. */
  serviceIds: number[]
}

export function byOrder<T extends { id: number; sortOrder: number }>(list: T[]): T[] {
  return [...list].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
}

/** Rendez-vous sans attribution (antérieurs au mode équipe) : comptés sur le premier collaborateur. */
export function attributeLegacy(
  rows: Array<{ staffId: number | null; start: number; end: number }>,
  staff: StaffProfile[],
): StaffBusy[] {
  const first = byOrder(staff)[0]
  if (!first) return []
  return rows.map((r) => ({ staffId: r.staffId ?? first.id, start: r.start, end: r.end }))
}

export function isCompetent(s: StaffProfile, serviceIds: number[]): boolean {
  return s.serviceIds.length === 0 || serviceIds.every((id) => s.serviceIds.includes(id))
}

/** Fenêtre de travail d'un collaborateur ce jour-là (plafonnée par l'entreprise) ; null = ne travaille pas. */
function windowFor(s: StaffProfile, i: TeamSlotInput): { open: number; close: number; blocked: Range[] } | null {
  let open = i.companyOpen
  let close = i.companyClose
  const own = s.hours.find((h) => h.dayOfWeek === i.dow)
  if (own) {
    if (!own.isOpen) return null
    open = Math.max(open, timeToMinutes(own.openTime))
    close = Math.min(close, timeToMinutes(own.closeTime))
  }
  const blocked: Range[] = [...i.blockedRanges]
  for (const o of s.timeOff) {
    if (i.date < o.startDate || i.date > o.endDate) continue
    if (!o.startTime || !o.endTime) return null // absence journée entière
    blocked.push({ start: timeToMinutes(o.startTime), end: timeToMinutes(o.endTime) })
  }
  return close > open ? { open, close, blocked } : null
}

function slotsFor(s: StaffProfile, i: TeamSlotInput, fixed: string[] | undefined, minStart: number): string[] {
  if (!isCompetent(s, i.serviceIds)) return []
  const w = windowFor(s, i)
  if (!w) return []
  return computeSlotStarts({
    open: w.open,
    close: w.close,
    durationMin: i.durationMin,
    step: i.step,
    buffer: i.buffer,
    minStartFromNotice: minStart,
    busy: i.busy.filter((b) => b.staffId === s.id),
    blockedRanges: w.blocked,
    fixedStarts: fixed,
  })
}

/** Union des créneaux de chaque collaborateur libre et compétent (triée, sans doublon). */
export function computeTeamSlots(i: TeamSlotInput): string[] {
  const all = new Set<string>()
  for (const s of i.staff) for (const t of slotsFor(s, i, i.fixedStarts, i.minStartFromNotice)) all.add(t)
  return [...all].sort()
}

/**
 * Collaborateurs libres pour un départ précis, dans l'ordre d'attribution (sortOrder puis id).
 * `preferId` passé en premier s'il est libre (déplacement : garde le même collaborateur).
 */
export function freeStaffAt(i: TeamSlotInput, startMin: number, preferId?: number | null): StaffProfile[] {
  const t = minutesToTime(startMin)
  const free = byOrder(i.staff).filter((s) => slotsFor(s, i, [t], 0).includes(t))
  const pref = free.find((s) => s.id === preferId)
  return pref ? [pref, ...free.filter((s) => s !== pref)] : free
}
