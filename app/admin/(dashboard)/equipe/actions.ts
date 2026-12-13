"use server"

import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { sendInvitationEmail } from "@/lib/team/invitation-email"
import { cancelInvitation, createInvitation, removeMember } from "@/lib/team/invitations"
import { canManageTeam } from "@/lib/team/permissions"
import {
  addStaff,
  addStaffTimeOff,
  linkStaffAccount,
  removeStaffTimeOff,
  saveStaffHours,
  saveStaffServices,
  setStaffActive,
  type StaffResult,
} from "@/lib/team/staff-actions"
import { changeBookingStaff } from "@/lib/team/staff-assignment"
import { isMissingTableError } from "@/lib/team/staff"

/**
 * L93 — actions « Équipe ». `companyId` vient UNIQUEMENT de requireCompanyMember() (gérants seulement par défaut) ;
 * jamais du formulaire. Le droit `team_members` est revérifié côté serveur.
 */

export type TeamActionState = { ok: boolean; message: string } | null

async function guard() {
  const ctx = await requireCompanyMember()
  if (!canManageTeam(ctx.role) && !ctx.isSuperAdmin) return null
  return ctx
}

export async function inviteMemberAction(_prev: TeamActionState, formData: FormData): Promise<TeamActionState> {
  const ctx = await guard()
  if (!ctx) return { ok: false, message: "Action non autorisée." }
  if (!(await canUseFeature(ctx.tenant.id, "team_members"))) {
    return { ok: false, message: "Les comptes collaborateurs ne sont pas inclus dans votre formule." }
  }
  const res = await createInvitation({
    companyId: ctx.tenant.id,
    invitedBy: ctx.user.id,
    email: String(formData.get("email") ?? ""),
  })
  if (!res.ok) return { ok: false, message: res.error }
  const sent = await sendInvitationEmail({ to: res.email, companyName: ctx.tenant.name, token: res.token })
  revalidatePath("/admin/equipe")
  return sent
    ? { ok: true, message: `Invitation envoyée à ${res.email}.` }
    : { ok: true, message: "Invitation créée, mais l'e-mail n'a pas pu être envoyé. Annulez-la puis réessayez." }
}

export async function cancelInvitationAction(formData: FormData): Promise<void> {
  const ctx = await guard()
  if (!ctx) return
  const id = Number(formData.get("id"))
  if (!Number.isInteger(id)) return
  await cancelInvitation(ctx.tenant.id, id)
  revalidatePath("/admin/equipe")
}

export async function removeMemberAction(formData: FormData): Promise<void> {
  const ctx = await guard()
  if (!ctx) return
  const userId = String(formData.get("userId") ?? "")
  if (!userId || userId === ctx.user.id) return
  await removeMember(ctx.tenant.id, userId)
  revalidatePath("/admin/equipe")
}

/* ---------------------- L94 — agendas par collaborateur ---------------------- */

/** Gérant + droit `team_members` revérifiés côté serveur ; `companyId` = session, jamais le formulaire. */
async function staffGuard() {
  const ctx = await guard()
  if (!ctx) return null
  if (!(await canUseFeature(ctx.tenant.id, "team_members"))) return null
  return ctx
}

const num = (v: FormDataEntryValue | null) => Number(v)
const str = (v: FormDataEntryValue | null) => String(v ?? "")

async function run(fn: (companyId: number) => Promise<StaffResult>): Promise<TeamActionState> {
  const ctx = await staffGuard()
  if (!ctx) return { ok: false, message: "Action non autorisée." }
  let res: StaffResult
  try {
    res = await fn(ctx.tenant.id)
  } catch (e) {
    if (isMissingTableError(e)) return { ok: false, message: "Cette fonction n'est pas encore disponible." }
    throw e
  }
  if (!res.ok) return { ok: false, message: res.error }
  revalidatePath("/admin/equipe")
  revalidatePath("/admin/calendrier")
  return { ok: true, message: "Enregistré." }
}

export async function addStaffAction(_prev: TeamActionState, fd: FormData): Promise<TeamActionState> {
  return run((cid) => addStaff(cid, { displayName: str(fd.get("displayName")), userId: str(fd.get("userId")) }))
}

export async function linkStaffAccountAction(_prev: TeamActionState, fd: FormData): Promise<TeamActionState> {
  return run((cid) => linkStaffAccount(cid, num(fd.get("staffId")), str(fd.get("userId"))))
}

export async function setStaffActiveAction(_prev: TeamActionState, fd: FormData): Promise<TeamActionState> {
  return run((cid) => setStaffActive(cid, num(fd.get("staffId")), fd.get("active") === "1"))
}

export async function saveStaffHoursAction(_prev: TeamActionState, fd: FormData): Promise<TeamActionState> {
  return run((cid) => {
    // Une ligne par jour coché « horaires propres » ; aucun jour coché = suit l'entreprise.
    const hours = [0, 1, 2, 3, 4, 5, 6]
      .filter((d) => fd.get("custom" + d) === "1")
      .map((d) => ({ dayOfWeek: d, isOpen: fd.get("open" + d) === "1", openTime: str(fd.get("from" + d)), closeTime: str(fd.get("to" + d)) }))
    return saveStaffHours(cid, num(fd.get("staffId")), hours)
  })
}

export async function addStaffTimeOffAction(_prev: TeamActionState, fd: FormData): Promise<TeamActionState> {
  return run((cid) =>
    addStaffTimeOff(cid, num(fd.get("staffId")), {
      startDate: str(fd.get("startDate")),
      endDate: str(fd.get("endDate")) || str(fd.get("startDate")),
      startTime: str(fd.get("startTime")),
      endTime: str(fd.get("endTime")),
    }),
  )
}

export async function removeStaffTimeOffAction(_prev: TeamActionState, fd: FormData): Promise<TeamActionState> {
  return run((cid) => removeStaffTimeOff(cid, num(fd.get("id"))))
}

export async function saveStaffServicesAction(_prev: TeamActionState, fd: FormData): Promise<TeamActionState> {
  return run((cid) => saveStaffServices(cid, num(fd.get("staffId")), fd.getAll("serviceId").map(Number)))
}

/** Changement de collaborateur d'un rendez-vous (gérant) : réservation ET collaborateur re-vérifiés dans le tenant. */
export async function changeBookingStaffAction(_prev: TeamActionState, fd: FormData): Promise<TeamActionState> {
  const ctx = await staffGuard()
  if (!ctx) return { ok: false, message: "Action non autorisée." }
  const bookingId = num(fd.get("bookingId"))
  const res = await changeBookingStaff(ctx.tenant.id, bookingId, num(fd.get("staffId")))
  if (!res.ok) return { ok: false, message: res.error }
  revalidatePath("/admin/calendrier")
  revalidatePath("/admin/reservations/" + bookingId)
  return { ok: true, message: "Collaborateur modifié." }
}
