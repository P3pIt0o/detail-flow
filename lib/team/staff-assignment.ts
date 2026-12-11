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
import { freeStaffAt, type Range, type StaffProfile, type TeamSlotInput } from "./staff-availability"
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

/** Collaborateurs libres (ordre d'attribution) pour ce départ ; vide = créneau pris. Règles du moteur actuel. */
export async function freeStaffFor(run: Run, p: PickInput): Promise<StaffProfile[]> {
  const [settings, hours, off, external, busy] = await Promise.all([
    getSettings(p.companyId),
    getBusinessHours(p.companyId),
    getTimeOff(p.companyId),
    getExternalBusyForDate(p.companyId, p.date),
    loadStaffBusy(run, p.companyId, p.date, p.staff, p.excludeBookingId),
  ])
  const dow = new Date(p.date + "T00:00:00").getDay()
  const day = hours.find((h) => h.dayOfWeek === dow)
  if (!day || !day.isOpen || external.fullDay) return []
  const dayOff = off.filter((r) => p.date >= r.startDate && p.date <= r.endDate)
  if (dayOff.some((r) => !r.startTime || !r.endTime)) return []
  const blocked: Range[] = dayOff
    .filter((r) => r.startTime && r.endTime)
    .map((r) => ({ start: timeToMinutes(r.startTime as string), end: timeToMinutes(r.endTime as string) }))
    .concat(external.ranges)
  const input: TeamSlotInput = {
    staff: p.staff,
    busy,
    date: p.date,
    dow,
    companyOpen: timeToMinutes(day.openTime),
    companyClose: timeToMinutes(day.closeTime),
    durationMin: p.durationMin,
    step: settings.slotIntervalMin,
    buffer: settings.bufferMin,
    minStartFromNotice: 0,
    blockedRanges: blocked,
    serviceIds: p.serviceIds,
  }
  return freeStaffAt(input, p.startMin, p.preferStaffId)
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
      AND "bookingId" NOT IN (SELECT id FROM bookings WHERE "companyId" = ${a.companyId} AND status IN ('pending_deposit','confirmed','completed'))`)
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
      const [b] = await tx
        .select({ id: bookings.id, date: bookings.date, startTime: bookings.startTime, endTime: bookings.endTime, status: bookings.status })
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, companyId)))
        .limit(1)
      if (!b || !BLOCKING_STATUSES.includes(b.status)) return { ok: false as const, error: "Rendez-vous introuvable." }
      const dateKey = Number.parseInt(String(b.date).replace(/-/g, "").slice(2), 10)
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${companyId}, ${dateKey})`)
      const staff = await loadStaffProfiles(tx, companyId)
      if (!staff.some((s) => s.id === staffId)) return { ok: false as const, error: "Collaborateur introuvable ou inactif." }
      const items = await tx.select({ serviceId: bookingItems.serviceId }).from(bookingItems).where(eq(bookingItems.bookingId, bookingId))
      const serviceIds = items.map((i) => i.serviceId).filter((x): x is number => x != null)
      const startMin = timeToMinutes(b.startTime)
      const free = await freeStaffFor(tx, {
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

