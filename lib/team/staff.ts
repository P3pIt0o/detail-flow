import "server-only"

/**
 * L94 — Lectures « agenda par collaborateur ». TOUTES les requêtes filtrent par `companyId` (fourni par le serveur).
 * Mode équipe = droit `team_members` (contrôlé ici, côté serveur) ET au moins un collaborateur actif.
 * Tables absentes (migration non appliquée) : mode désactivé, chemin historique inchangé.
 */
import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookings, services } from "@/lib/db/schema"
import { canUseFeature } from "@/lib/licensing/enforce"
// Liste pure : `lib/booking/queries` chargerait tenant → auth dans tout module qui lit ce fichier (factures, etc.).
import { AGENDA_BLOCKING_STATUSES } from "@/lib/admin/agenda-slots"
import { timeToMinutes } from "@/lib/booking/slot-times"
import { can } from "./permissions"
import type { StaffBusy, StaffProfile } from "./staff-availability"
import { bookingStaff, teamStaff, teamStaffHours, teamStaffServices, teamStaffTimeOff } from "./staff-schema"

/** `db` ou la transaction en cours. */
export type Run = Pick<typeof db, "select" | "execute" | "insert" | "delete" | "update">

export function isMissingTableError(err: unknown): boolean {
  let e: unknown = err
  for (let i = 0; i < 3 && e && typeof e === "object"; i++) {
    const code = (e as { code?: unknown }).code
    if (code === "42P01" || code === "42703") return true
    e = (e as { cause?: unknown }).cause
  }
  return false
}

/** Profils (collaborateurs actifs ou tous) de CETTE entreprise, avec horaires, absences et compétences. */
export async function loadStaffProfiles(run: Run, companyId: number, activeOnly = true): Promise<StaffProfile[]> {
  const rows = await run
    .select()
    .from(teamStaff)
    .where(and(eq(teamStaff.companyId, companyId), activeOnly ? eq(teamStaff.active, true) : undefined))
  if (!rows.length) return []
  const ids = rows.map((r) => r.id)
  const [hours, off, svc] = await Promise.all([
    run.select().from(teamStaffHours).where(and(eq(teamStaffHours.companyId, companyId), inArray(teamStaffHours.staffId, ids))),
    run.select().from(teamStaffTimeOff).where(and(eq(teamStaffTimeOff.companyId, companyId), inArray(teamStaffTimeOff.staffId, ids))),
    run.select().from(teamStaffServices).where(and(eq(teamStaffServices.companyId, companyId), inArray(teamStaffServices.staffId, ids))),
  ])
  // Une prestation supprimée ne doit pas rendre un collaborateur incompétent pour tout.
  const existing = svc.length
    ? new Set((await run.select({ id: services.id }).from(services).where(and(eq(services.companyId, companyId), inArray(services.id, svc.map((s) => s.serviceId))))).map((s) => s.id))
    : new Set<number>()
  return rows.map((r) => ({
    id: r.id,
    sortOrder: r.sortOrder,
    hours: hours.filter((h) => h.staffId === r.id),
    timeOff: off.filter((o) => o.staffId === r.id),
    serviceIds: svc.filter((s) => s.staffId === r.id && existing.has(s.serviceId)).map((s) => s.serviceId),
  }))
}

/** Prestations de CETTE entreprise pour les compétences, masquées comprises (le moteur en tient compte). */
export async function listCompanyServices(companyId: number): Promise<{ id: number; name: string }[]> {
  const rows = await db.select().from(services).where(eq(services.companyId, companyId))
  return rows
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
    .map((s) => ({ id: s.id, name: s.visible ? s.name : `${s.name} (masquée)` }))
}

/**
 * Le « test unique » du mode équipe : profils actifs si le mode est actif, sinon `null`
 * (aucun collaborateur actif, droit absent ou tables absentes). Un seul SELECT pour une entreprise sans équipe.
 */
export async function getTeamContext(companyId: number): Promise<StaffProfile[] | null> {
  try {
    const head = await db.select({ id: teamStaff.id }).from(teamStaff).where(and(eq(teamStaff.companyId, companyId), eq(teamStaff.active, true))).limit(1)
    if (!head.length) return null
    if (!(await canUseFeature(companyId, "team_members"))) return null
    const staff = await loadStaffProfiles(db, companyId)
    return staff.length ? staff : null
  } catch (e) {
    if (isMissingTableError(e)) return null
    throw e
  }
}

/** Rendez-vous bloquants d'une date avec leur collaborateur (null = non attribué, réparti par `resolveBusy`). */
export async function loadStaffBusy(
  run: Run,
  companyId: number,
  date: string,
  excludeBookingId?: number,
): Promise<StaffBusy[]> {
  const rows = await run
    .select({ id: bookings.id, start: bookings.startTime, end: bookings.endTime, staffId: bookingStaff.staffId })
    .from(bookings)
    .leftJoin(bookingStaff, and(eq(bookingStaff.bookingId, bookings.id), eq(bookingStaff.companyId, companyId)))
    .where(and(eq(bookings.companyId, companyId), eq(bookings.date, date), inArray(bookings.status, AGENDA_BLOCKING_STATUSES)))
  return rows
    .filter((r) => r.id !== excludeBookingId)
    .map((r) => ({ staffId: r.staffId, start: timeToMinutes(r.start), end: timeToMinutes(r.end) }))
}

export type StaffRow = { id: number; userId: string | null; displayName: string; active: boolean; sortOrder: number }

/** Collaborateurs-planning de CETTE entreprise (noms pour l'affichage). Table absente = liste vide. */
export async function listStaff(companyId: number, activeOnly = false): Promise<StaffRow[]> {
  try {
    const rows = await db
      .select()
      .from(teamStaff)
      .where(and(eq(teamStaff.companyId, companyId), activeOnly ? eq(teamStaff.active, true) : undefined))
    return rows.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
  } catch (e) {
    if (isMissingTableError(e)) return []
    throw e
  }
}

/** Membre tel que renvoyé par `requireCompanyMember()` (session, jamais le navigateur). */
export type Member = { role: string; isSuperAdmin?: boolean; user: { id: string } }

/**
 * Agenda auquel ce membre est limité : `null` = aucune restriction (gérant, ou aucun agenda créé, comme L93) ;
 * dès qu'un agenda existe (actif ou non), fermé par défaut : `"none"` sans agenda actif à son nom.
 */
export async function ownAgenda(companyId: number, member: Member): Promise<StaffRow | "none" | null> {
  if (member.role !== "EMPLOYEE" || member.isSuperAdmin || can(member.role, "team")) return null
  const all = await listStaff(companyId)
  if (!all.length) return null
  return all.find((s) => s.active && s.userId === member.user.id) ?? "none"
}

/** Rendez-vous visibles par ce membre (`null` = tous), selon `ownAgenda`. */
export async function visibleBookingIds(companyId: number, member: Member): Promise<Set<number> | null> {
  const mine = await ownAgenda(companyId, member)
  if (!mine) return null
  if (mine === "none") return new Set()
  const rows = await db
    .select({ bookingId: bookingStaff.bookingId })
    .from(bookingStaff)
    .where(and(eq(bookingStaff.companyId, companyId), eq(bookingStaff.staffId, mine.id)))
  return new Set(rows.map((r) => r.bookingId))
}

export async function canSeeBooking(companyId: number, member: Member, bookingId: number): Promise<boolean> {
  const ids = await visibleBookingIds(companyId, member)
  return !ids || ids.has(bookingId)
}
