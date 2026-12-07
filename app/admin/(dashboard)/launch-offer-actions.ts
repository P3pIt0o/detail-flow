"use server"

import { requireCompanyMember } from "@/lib/admin"
import { dismissLaunchOffer } from "@/lib/billing/launch-offer-store"
import { isCompanyMember } from "@/lib/push/store"

/**
 * L158 — mémorise la fermeture de la fenêtre « offre de lancement ».
 * AUCUN argument : l'entreprise et l'utilisateur viennent uniquement de la session (requireCompanyMember).
 * Un super-admin en assistance (non membre) n'écrit rien.
 */
export async function dismissLaunchOfferAction(): Promise<{ ok: boolean }> {
  const member = await requireCompanyMember()
  if (!(await isCompanyMember(member.tenant.id, member.user.id))) return { ok: false }
  const ok = await dismissLaunchOffer(member.tenant.id, member.user.id)
  return { ok }
}
