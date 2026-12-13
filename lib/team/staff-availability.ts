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
/** `staffId` null (ou d'un collaborateur inactif) = rendez-vous non attribué : voir `resolveBusy`. */
export type StaffBusy = { staffId: number | null; start: number; end: number }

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
  /** Ne proposer que les créneaux de ce collaborateur (occupation résolue sur toute l'équipe). */
  only?: number | null
}

export function byOrder<T extends { id: number; sortOrder: number }>(list: T[]): T[] {
  return [...list].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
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

const overlaps = (a: Range, b: Range, buffer: number) => a.start < b.end + buffer && a.end + buffer > b.start

/**
 * Chaque rendez-vous non attribué (antérieur au mode équipe, collaborateur désactivé ou retiré) consomme un
 * collaborateur libre : d'abord un présent sur toute sa durée, compétent de préférence.
 */
export function resolveBusy(i: TeamSlotInput): StaffBusy[] {
  const team = byOrder(i.staff)
  const isAssigned = (b: StaffBusy) => team.some((s) => s.id === b.staffId)
  const out = i.busy.filter(isAssigned)
  for (const b of i.busy.filter((x) => !isAssigned(x)).sort((x, y) => x.start - y.start)) {
    const rank = (s: StaffProfile) => {
      const w = windowFor(s, { ...i, blockedRanges: [] })
      const present = w != null && b.start >= w.open && b.end <= w.close && !w.blocked.some((r) => overlaps(b, r, 0))
      return (present ? 2 : 0) + (isCompetent(s, i.serviceIds) ? 1 : 0)
    }
    const free = team.filter((s) => !out.some((o) => o.staffId === s.id && overlaps(b, o, i.buffer)))
    const taken = free.sort((x, y) => rank(y) - rank(x))[0]
    if (taken) out.push({ ...b, staffId: taken.id })
  }
  return out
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
  const r = { ...i, busy: resolveBusy(i) }
  for (const s of r.staff) {
    if (r.only != null && s.id !== r.only) continue
    for (const t of slotsFor(s, r, r.fixedStarts, r.minStartFromNotice)) all.add(t)
  }
  return [...all].sort()
}

/** `preferId` passé en premier (déplacement : garde le même collaborateur). */
function preferred(list: StaffProfile[], preferId?: number | null): StaffProfile[] {
  const pref = list.find((s) => s.id === preferId)
  return pref ? [pref, ...list.filter((s) => s !== pref)] : list
}

/** Collaborateurs libres pour un départ précis, dans l'ordre d'attribution (sortOrder puis id). */
export function freeStaffAt(i: TeamSlotInput, startMin: number, preferId?: number | null): StaffProfile[] {
  const t = minutesToTime(startMin)
  const r = { ...i, busy: resolveBusy(i) }
  return preferred(byOrder(r.staff).filter((s) => slotsFor(s, r, [t], 0).includes(t)), preferId)
}

/** Déplacement par le gérant : compétents sans rendez-vous à cette heure (horaires et absences ignorés). */
export function unoccupiedAt(i: TeamSlotInput, startMin: number, preferId?: number | null): StaffProfile[] {
  const busy = resolveBusy(i)
  const slot = { start: startMin, end: startMin + i.durationMin }
  const free = byOrder(i.staff).filter(
    (s) => isCompetent(s, i.serviceIds) && !busy.some((b) => b.staffId === s.id && overlaps(slot, b, i.buffer)),
  )
  return preferred(free, preferId)
}
