"use server"

/**
 * L155 — astuces du terrain. SÉCURITÉ : `companyId` vient UNIQUEMENT de `requireCompanyMember()` ;
 * le navigateur n'envoie qu'une réponse (« useful », « not_for_me », « close ») ou un booléen,
 * jamais un identifiant d'astuce ni d'entreprise. Aucun envoi (SMS, e-mail, notification).
 */
import { revalidatePath } from "next/cache"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getFlowTipsPack } from "@/lib/flow/packs"
import { parseTipAnswer } from "@/lib/flow/tips/model"
import { answerWeekTip, setTipsEnabled } from "@/lib/flow/tips/service"

export type TipsActionResult = { ok: boolean; error?: string }

const MANAGERS: Role[] = ["OWNER", "ADMIN"]
const NOT_AVAILABLE: TipsActionResult = { ok: false, error: "Flow n'est pas disponible avec votre formule." }

async function guarded() {
  const { tenant, isSuperAdmin } = await requireCompanyMember(MANAGERS)
  const pack = getFlowTipsPack()
  const allowed = pack && !isSuperAdmin && showFlow({ customSiteKey: tenant.customSiteKey ?? null }) && (await canUseFeature(tenant.id, "flow"))
  return allowed && pack ? { tenant, pack } : null
}

/** « Utile », « Pas pour moi » ou la croix sur l'astuce de la semaine en cours. */
export async function answerTipAction(answer: unknown): Promise<TipsActionResult> {
  const parsed = parseTipAnswer(answer)
  if (!parsed) return { ok: false, error: "Choix invalide." }
  const g = await guarded()
  if (!g) return NOT_AVAILABLE
  const r = await answerWeekTip(g.tenant.id, g.pack, parsed, g.tenant.timezone)
  revalidatePath("/admin")
  revalidatePath("/admin/flow/bonnes-pratiques")
  return r
}

/** Interrupteur « Astuces du terrain » (gérant seul). */
export async function setTipsEnabledAction(enabled: unknown): Promise<TipsActionResult> {
  if (typeof enabled !== "boolean") return { ok: false, error: "Choix invalide." }
  const { tenant } = await requireCompanyMember(MANAGERS)
  const pack = getFlowTipsPack()
  if (!pack || !showFlow({ customSiteKey: tenant.customSiteKey ?? null }) || !(await canUseFeature(tenant.id, "flow"))) return NOT_AVAILABLE
  const r = await setTipsEnabled(tenant.id, pack, enabled)
  revalidatePath("/admin")
  revalidatePath("/admin/flow/reglages")
  return r
}
