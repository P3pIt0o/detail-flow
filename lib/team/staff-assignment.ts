import "server-only"

/**
 * L94 — Attribution d'un rendez-vous à un collaborateur. À appeler DANS la transaction de réservation,
 * APRÈS `pg_advisory_xact_lock(companyId, date)` : la re-vérification et l'insertion sont ainsi sérialisées.
 * Mode équipe seulement (les appelants passent le résultat de `getTeamContext`).
 */
import { and, eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookingItems, bookings } from "@/lib/db/schema"
import { getBusinessHours, getSettings, getTimeOff, BLOCKING_STATUSES } from "@/lib/booking/queries"
import { getExternalBusyForDate } from "@/lib/calendar-sync/store"
import { timeToMinutes } from "@/lib/booking/slot-times"
import { freeStaffAt, unoccupiedAt, type Range, type StaffProfile, type TeamSlotInput } from "./staff-availability"
import { isMissingTableError, loadStaffBusy, loadStaffProfiles, type Run } from "./staff"
import { bookingStaff } from "./staff-schema"

export type PickInput = {
  companyId: number
  staff: StaffProfile[]
  date: string
  startMin: number
  durationMin: number
  serviceIds: number[]
  excludeBookingId?: number
  /** Déplacement : garde ce collaborateur s'il est libre. */
  preferStaffId?: number | null
}

/** Données du jour. `open` faux : entreprise fermée, congé ou journée bloquée. */
async function dayInput(run: Run, p: PickInput): Promise<{ open: boolean; input: TeamSlotInput }> {
  const [settings, hours, off, external, busy] = await Promise.all([
    getSettings(p.companyId),
    getBusinessHours(p.companyId),
    getTimeOff(p.companyId),
    getExternalBusyForDate(p.companyId, p.date),
    loadStaffBusy(run, p.companyId, p.date, p.excludeBookingId),
  ])
  const dow = new Date(p.date + "T00:00:00").getDay()
  const day = hours.find((h) => h.dayOfWeek === dow)
  const dayOff = off.filter((r) => p.date >= r.startDate && p.date <= r.endDate)
  const open = Boolean(day?.isOpen) && !external.fullDay && !dayOff.some((r) => !r.startTime || !r.endTime)
  const blocked: Range[] = dayOff
    .filter((r) => r.startTime && r.endTime)
    .map((r) => ({ start: timeToMinutes(r.startTime as string), end: timeToMinutes(r.endTime as string) }))
    .concat(external.ranges)
  const input: TeamSlotInput = {
    staff: p.staff,
    busy,
    date: p.date,
    dow,
    companyOpen: day?.isOpen ? timeToMinutes(day.openTime) : 0,
    companyClose: day?.isOpen ? timeToMinutes(day.closeTime) : 0,
    durationMin: p.durationMin,
    step: settings.slotIntervalMin,
    buffer: settings.bufferMin,
    minStartFromNotice: 0,
    blockedRanges: blocked,
    serviceIds: p.serviceIds,
  }
  return { open, input }
}

/** Collaborateurs libres (ordre d'attribution) pour ce départ ; vide = créneau pris. Règles du moteur actuel. */
export async function freeStaffFor(run: Run, p: PickInput): Promise<StaffProfile[]> {
  const { open, input } = await dayInput(run, p)
  return open ? freeStaffAt(input, p.startMin, p.preferStaffId) : []
}

/**
 * Déplacement par le GÉRANT : libre selon ses horaires d'abord, sinon tout collaborateur compétent sans
 * rendez-vous (comme sans équipe, le gérant peut placer hors horaires ou sur une absence).
 */
async function managerCandidates(run: Run, p: PickInput): Promise<StaffProfile[]> {
  const { open, input } = await dayInput(run, p)
  const free = open ? freeStaffAt(input, p.startMin, p.preferStaffId) : []
  return [...free, ...unoccupiedAt(input, p.startMin, p.preferStaffId)]
}

export async function pickStaffForManager(run: Run, p: PickInput): Promise<number | null> {
  return (await managerCandidates(run, p))[0]?.id ?? null
}

/** Premier collaborateur libre (ou le préféré), sinon null. */
export async function pickStaff(run: Run, p: PickInput): Promise<number | null> {
  return (await freeStaffFor(run, p))[0]?.id ?? null
}

/** Enregistre l'attribution (une ligne par rendez-vous). Nettoie d'abord une ligne périmée sur le même créneau. */
export async function attachStaff(
  run: Run,
  a: { companyId: number; bookingId: number; staffId: number; date: string; startTime: string; endTime: string },
): Promise<void> {
  await run.execute(sql`
    DELETE FROM booking_staff WHERE "companyId" = ${a.companyId} AND "staffId" = ${a.staffId}
      AND date = ${a.date} AND "startTime" = ${a.startTime}
      AND "bookingId" NOT IN (SELECT id FROM bookings WHERE "companyId" = ${a.companyId} AND status IN ('pending_deposit','confirmed','completed')
        AND date = ${a.date} AND "startTime" = ${a.startTime})`)
  await run
    .insert(bookingStaff)
    .values(a)
    .onConflictDoUpdate({
      target: bookingStaff.bookingId,
      set: { staffId: a.staffId, date: a.date, startTime: a.startTime, endTime: a.endTime },
    })
}

/** Libère l'attribution (annulation). Jamais bloquant : table absente = rien à libérer. */
export async function releaseStaff(companyId: number, bookingId: number): Promise<void> {
  try {
    await db.delete(bookingStaff).where(and(eq(bookingStaff.companyId, companyId), eq(bookingStaff.bookingId, bookingId)))
  } catch (e) {
    if (isMissingTableError(e) || !(e instanceof Error) || e.name === "TypeError") return
    console.error("[team] release_staff_failed", { companyId, bookingId, error: e instanceof Error ? e.name : "unknown" })
  }
}

export type ChangeResult = { ok: true } | { ok: false; error: string }

/**
 * Changement de collaborateur par le gérant. `companyId` = session (jamais le navigateur) ; la réservation ET le
 * collaborateur sont re-vérifiés comme appartenant à ce tenant ; collaborateur actif, compétent et libre.
 */
export async function changeBookingStaff(companyId: number, bookingId: number, staffId: number): Promise<ChangeResult> {
  if (!Number.isInteger(bookingId) || !Number.isInteger(staffId)) return { ok: false, error: "Demande invalide." }
  try {
    return await db.transaction(async (tx) => {
      const read = async () =>
        (
          await tx
            .select({ id: bookings.id, date: bookings.date, startTime: bookings.startTime, endTime: bookings.endTime, status: bookings.status })
            .from(bookings)
            .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, companyId)))
            .limit(1)
        )[0]
      const before = await read()
      if (!before) return { ok: false as const, error: "Rendez-vous introuvable." }
      const dateKey = Number.parseInt(String(before.date).replace(/-/g, "").slice(2), 10)
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${companyId}, ${dateKey})`)
      // Relu APRÈS le verrou : un déplacement ou une annulation a pu passer entre-temps.
      const b = await read()
      if (!b || b.date !== before.date || !BLOCKING_STATUSES.includes(b.status)) return { ok: false as const, error: "Rendez-vous introuvable." }
      const staff = await loadStaffProfiles(tx, companyId)
      if (!staff.some((s) => s.id === staffId)) return { ok: false as const, error: "Collaborateur introuvable ou inactif." }
      const items = await tx.select({ serviceId: bookingItems.serviceId }).from(bookingItems).where(eq(bookingItems.bookingId, bookingId))
      const serviceIds = items.map((i) => i.serviceId).filter((x): x is number => x != null)
      const startMin = timeToMinutes(b.startTime)
      // Même règle qu'au déplacement : le gérant peut changer un rendez-vous placé hors horaires.
      const free = await managerCandidates(tx, {
        companyId,
        staff,
        date: String(b.date),
        startMin,
        durationMin: timeToMinutes(b.endTime) - startMin,
        serviceIds,
        excludeBookingId: bookingId,
      })
      if (!free.some((s) => s.id === staffId)) {
        return { ok: false as const, error: "Ce collaborateur n'est pas disponible (ou pas compétent) sur ce créneau." }
      }
      await attachStaff(tx, { companyId, bookingId, staffId, date: String(b.date), startTime: b.startTime, endTime: b.endTime })
      return { ok: true as const }
    })
  } catch (e) {
    console.error("[team] change_staff_failed", { companyId, bookingId, error: e instanceof Error ? e.name : "unknown" })
    return { ok: false, error: "Le changement n'a pas pu être enregistré." }
  }
}

