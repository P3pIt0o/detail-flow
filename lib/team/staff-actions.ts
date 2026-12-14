import "server-only"

/**
 * L94 — Écritures « collaborateurs-planning ». `companyId` = session du gérant (jamais le navigateur) ; chaque
 * identifiant reçu (collaborateur, absence, prestation, compte) est re-vérifié comme appartenant à ce tenant.
 * Le droit `team_members` et le rôle gérant sont contrôlés par l'appelant (equipe/actions.ts).
 */
import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { companyMembers } from "@/lib/db/schema"
import { canCreateWithinLimit } from "@/lib/licensing/enforce"
import { listCompanyServices } from "./staff"
import { teamStaff, teamStaffHours, teamStaffServices, teamStaffTimeOff } from "./staff-schema"
import { timeToMinutes } from "@/lib/booking/slot-times"

export type StaffResult = { ok: true } | { ok: false; error: string }
const fail = (error: string): StaffResult => ({ ok: false, error })
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const YMD = /^\d{4}-\d{2}-\d{2}$/

async function ownsStaff(companyId: number, staffId: number): Promise<boolean> {
  if (!Number.isInteger(staffId)) return false
  const [r] = await db.select({ id: teamStaff.id }).from(teamStaff).where(and(eq(teamStaff.id, staffId), eq(teamStaff.companyId, companyId))).limit(1)
  return Boolean(r)
}

const LIMIT_REACHED = "Le nombre maximum de collaborateurs de votre formule est atteint."

const agendas = (companyId: number) =>
  db.select({ id: teamStaff.id, active: teamStaff.active, sortOrder: teamStaff.sortOrder }).from(teamStaff).where(eq(teamStaff.companyId, companyId))

/** Plafond de la formule (`maxTeamMembers`, limite existante), appliqué aux agendas actifs. */
const withinLimit = (companyId: number, existing: { active: boolean }[]) =>
  canCreateWithinLimit(companyId, "maxTeamMembers", existing.filter((r) => r.active).length)

/** Compte de CETTE équipe sans autre agenda, sinon le message de refus. */
async function accountRefusal(companyId: number, userId: string, staffId?: number): Promise<string | null> {
  const [m] = await db
    .select({ id: companyMembers.id })
    .from(companyMembers)
    .where(and(eq(companyMembers.companyId, companyId), eq(companyMembers.userId, userId)))
    .limit(1)
  if (!m) return "Ce compte ne fait pas partie de votre équipe."
  const [dup] = await db.select({ id: teamStaff.id }).from(teamStaff).where(and(eq(teamStaff.companyId, companyId), eq(teamStaff.userId, userId))).limit(1)
  return dup && dup.id !== staffId ? "Ce compte a déjà un agenda." : null
}

/** Lie (ou délie, si vide) un compte à un agenda existant. */
export async function linkStaffAccount(companyId: number, staffId: number, account: string): Promise<StaffResult> {
  if (!(await ownsStaff(companyId, staffId))) return fail("Collaborateur introuvable.")
  const userId = account.trim() || null
  const refusal = userId ? await accountRefusal(companyId, userId, staffId) : null
  if (refusal) return fail(refusal)
  await db.update(teamStaff).set({ userId }).where(and(eq(teamStaff.id, staffId), eq(teamStaff.companyId, companyId)))
  return { ok: true }
}

export async function addStaff(companyId: number, input: { displayName: string; userId?: string | null }): Promise<StaffResult> {
  const name = input.displayName.trim()
  if (name.length < 1 || name.length > 60) return fail("Indiquez un nom (60 caractères au plus).")
  const userId = input.userId?.trim() || null
  const refusal = userId ? await accountRefusal(companyId, userId) : null
  if (refusal) return fail(refusal)
  const existing = await agendas(companyId)
  if (!(await withinLimit(companyId, existing))) return fail(LIMIT_REACHED)
  const sortOrder = existing.reduce((m, r) => Math.max(m, r.sortOrder), -1) + 1
  await db.insert(teamStaff).values({ companyId, displayName: name, userId, sortOrder })
  return { ok: true }
}

export async function setStaffActive(companyId: number, staffId: number, active: boolean): Promise<StaffResult> {
  const existing = await agendas(companyId)
  const target = existing.find((r) => r.id === staffId)
  if (!target) return fail("Collaborateur introuvable.")
  if (active && !target.active && !(await withinLimit(companyId, existing))) return fail(LIMIT_REACHED)
  await db.update(teamStaff).set({ active }).where(and(eq(teamStaff.id, staffId), eq(teamStaff.companyId, companyId)))
  return { ok: true }
}

export type HoursInput = Array<{ dayOfWeek: number; isOpen: boolean; openTime: string; closeTime: string }>

/** Remplace les horaires propres (liste vide = suit l'entreprise). */
export async function saveStaffHours(companyId: number, staffId: number, hours: HoursInput): Promise<StaffResult> {
  if (!(await ownsStaff(companyId, staffId))) return fail("Collaborateur introuvable.")
  const seen = new Set<number>()
  for (const h of hours) {
    if (!Number.isInteger(h.dayOfWeek) || h.dayOfWeek < 0 || h.dayOfWeek > 6 || seen.has(h.dayOfWeek)) return fail("Jour invalide.")
    seen.add(h.dayOfWeek)
    if (h.isOpen && (!HHMM.test(h.openTime) || !HHMM.test(h.closeTime) || timeToMinutes(h.closeTime) <= timeToMinutes(h.openTime))) {
      return fail("Horaires invalides (la fin doit suivre le début).")
    }
  }
  await db.transaction(async (tx) => {
    await tx.delete(teamStaffHours).where(and(eq(teamStaffHours.companyId, companyId), eq(teamStaffHours.staffId, staffId)))
    if (hours.length) {
      await tx.insert(teamStaffHours).values(
        hours.map((h) => ({ companyId, staffId, dayOfWeek: h.dayOfWeek, isOpen: h.isOpen, openTime: h.isOpen ? h.openTime : "00:00", closeTime: h.isOpen ? h.closeTime : "00:00" })),
      )
    }
  })
  return { ok: true }
}

export async function addStaffTimeOff(
  companyId: number,
  staffId: number,
  input: { startDate: string; endDate: string; startTime?: string | null; endTime?: string | null },
): Promise<StaffResult> {
  if (!(await ownsStaff(companyId, staffId))) return fail("Collaborateur introuvable.")
  if (!YMD.test(input.startDate) || !YMD.test(input.endDate) || input.endDate < input.startDate) return fail("Dates invalides.")
  const st = input.startTime || null
  const et = input.endTime || null
  if ((st && !et) || (!st && et)) return fail("Indiquez les deux heures, ou aucune pour la journée entière.")
  if (st && et && (!HHMM.test(st) || !HHMM.test(et) || timeToMinutes(et) <= timeToMinutes(st))) return fail("Heures invalides.")
  await db.insert(teamStaffTimeOff).values({ companyId, staffId, startDate: input.startDate, endDate: input.endDate, startTime: st, endTime: et })
  return { ok: true }
}

export async function removeStaffTimeOff(companyId: number, id: number): Promise<StaffResult> {
  if (!Number.isInteger(id)) return fail("Absence introuvable.")
  await db.delete(teamStaffTimeOff).where(and(eq(teamStaffTimeOff.id, id), eq(teamStaffTimeOff.companyId, companyId)))
  return { ok: true }
}

/** Compétences : liste vide = toutes les prestations. Les prestations doivent appartenir à CETTE entreprise. */
export async function saveStaffServices(companyId: number, staffId: number, serviceIds: number[]): Promise<StaffResult> {
  if (!(await ownsStaff(companyId, staffId))) return fail("Collaborateur introuvable.")
  const mine = new Set((await listCompanyServices(companyId)).map((s) => s.id))
  const ids = [...new Set(serviceIds)]
  if (ids.some((id) => !Number.isInteger(id) || !mine.has(id))) return fail("Prestation introuvable.")
  await db.transaction(async (tx) => {
    await tx.delete(teamStaffServices).where(and(eq(teamStaffServices.companyId, companyId), eq(teamStaffServices.staffId, staffId)))
    if (ids.length) await tx.insert(teamStaffServices).values(ids.map((serviceId) => ({ companyId, staffId, serviceId })))
  })
  return { ok: true }
}

