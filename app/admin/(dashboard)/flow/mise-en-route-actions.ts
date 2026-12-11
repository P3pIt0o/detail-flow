"use server"

/** L156 — mise en route en 3 questions. OWNER / ADMIN, jamais en assistance ; une seule fois par entreprise. */
import { revalidatePath } from "next/cache"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { agentSchemaReady } from "@/lib/flow/agent/settings-store"
import { flowSchemaReady } from "@/lib/flow/automation/store"
import { parseSetupAnswers } from "@/lib/flow/lines"
import { finishSetup, loadLines } from "@/lib/flow/lines-store"
import { FLOW_INTRO_KEY } from "@/lib/flow/home"
import { rememberFlowEntry } from "@/lib/flow/server"

export type SetupResult = { ok: boolean; error?: string; errors?: string[] }

const MANAGERS: Role[] = ["OWNER", "ADMIN"]

/** `raw` null : « Passer, je réglerai plus tard » (aucun réglage ne change). */
export async function finishSetupAction(raw: unknown): Promise<SetupResult> {
  const { tenant, isSuperAdmin } = await requireCompanyMember(MANAGERS)
  if (isSuperAdmin || !showFlow({ customSiteKey: tenant.customSiteKey ?? null }) || !(await canUseFeature(tenant.id, "flow"))) {
    return { ok: false, error: "Flow n'est pas disponible." }
  }
  if (!(await flowSchemaReady()) || !(await agentSchemaReady())) return { ok: false, error: "Bientôt disponible." }
  const answers = raw === null ? null : parseSetupAnswers(raw)
  if (raw !== null && !answers) return { ok: false, error: "Choix invalide." }
  if ((await loadLines(tenant.id)).setupDone) return { ok: true }
  const r = await finishSetup(tenant.id, answers)
  // La mise en route remplace la présentation L136 : le questionnaire peut s'ouvrir depuis le tableau de bord.
  await rememberFlowEntry(tenant.id, FLOW_INTRO_KEY, "done")
  // Réglage refusé : recharger la page remplacerait le message avant qu'il soit lu (« Continuer » la recharge).
  if (r.errors.length === 0) {
    revalidatePath("/admin/flow")
    revalidatePath("/admin/flow/reglages")
  }
  return { ok: r.ok, errors: r.errors }
}
