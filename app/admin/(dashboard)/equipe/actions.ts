"use server"

import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { sendInvitationEmail } from "@/lib/team/invitation-email"
import { cancelInvitation, createInvitation, removeMember } from "@/lib/team/invitations"
import { canManageTeam } from "@/lib/team/permissions"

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
