import "server-only"

/**
 * L121 — garde des écrans « Prospects pros ». Entreprise de la SESSION,
 * gérant seulement (un employé reçoit une 404), droit `pro_prospecting`
 * contrôlé côté serveur (sans le droit : 404, l'onglet n'est pas affiché).
 */
import { notFound } from "next/navigation"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { prospectionSchemaReady } from "./store"

export const PROSPECT_PAGE_ROLES: Role[] = ["OWNER", "ADMIN"]

export async function requireProspectionPage() {
  const ctx = await requireCompanyMember(PROSPECT_PAGE_ROLES)
  if (!(await canUseFeature(ctx.tenant.id, "pro_prospecting"))) notFound()
  const ready = await prospectionSchemaReady()
  return { company: ctx.tenant, companyId: ctx.tenant.id, ready }
}

/** L'onglet « Prospects pros » est-il visible pour ce membre ? (défense en profondeur, jamais l'unique garde) */
export async function prospectsTabVisible(companyId: number, role: Role, isSuperAdmin: boolean): Promise<boolean> {
  if (role === "EMPLOYEE" && !isSuperAdmin) return false
  return canUseFeature(companyId, "pro_prospecting")
}
