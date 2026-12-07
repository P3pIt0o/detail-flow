"use server"

/**
 * L156 — gestes sur les propositions. OWNER / ADMIN seulement, jamais en assistance ; entreprise de la
 * session uniquement ; la clé reçue est relue avec ce `companyId` ; droit `flow` vérifié côté serveur.
 */
import { revalidatePath } from "next/cache"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { ignoreProposal, sendProposal, type ProposalResult, type SendInput } from "@/lib/flow/proposals"

const MANAGERS: Role[] = ["OWNER", "ADMIN"]

async function managed(fn: (companyId: number) => Promise<ProposalResult>): Promise<ProposalResult> {
  const { tenant, isSuperAdmin } = await requireCompanyMember(MANAGERS)
  if (isSuperAdmin) return { ok: false, message: "En assistance, rien n'est envoyé à la place du professionnel." }
  if (!showFlow({ customSiteKey: tenant.customSiteKey ?? null }) || !(await canUseFeature(tenant.id, "flow"))) {
    return { ok: false, message: "Flow n'est pas disponible avec votre formule." }
  }
  const r = await fn(tenant.id)
  revalidatePath("/admin/flow")
  return r
}

export async function sendProposalAction(key: unknown, input?: SendInput): Promise<ProposalResult> {
  return managed((companyId) => sendProposal(companyId, key, { text: input?.text, serviceId: input?.serviceId, discount: input?.discount }))
}

export async function ignoreProposalAction(key: unknown): Promise<ProposalResult> {
  return managed((companyId) => ignoreProposal(companyId, key))
}
