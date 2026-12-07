"use server"

/** L137 — « Ce que Flow fait pour moi ». Gérant seul ; entreprise de la session uniquement. */
import { revalidatePath } from "next/cache"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { canUseFeature, FEATURE_LOCKED_MESSAGE } from "@/lib/licensing/enforce"
import { setConsoEnabled } from "@/lib/flow/conso-store"
import { PRODUCTS_FEATURE } from "@/lib/flow/store"
import { showFlow } from "@/lib/admin/nav"
import { getLotDSettings } from "@/lib/notifications/settings-store"
import { REVIEW_OFFSET_CHOICES } from "@/lib/notifications/schedule"
import { saveReviewRequestAction } from "@/app/admin/(dashboard)/parametres/notifications-actions"
import { outreachDomain } from "@/lib/brand"
import { isAutomationKey, isAutomationMode, isKnobKey, isKnobValue, PROSPECTING_SOON } from "@/lib/flow/agent/settings"
import { applyMode } from "@/lib/flow/agent/apply-mode"
import { agentSchemaReady, saveExtraMode, saveKnob, setPaused } from "@/lib/flow/agent/settings-store"
import { configuredRhythmCents } from "@/lib/flow/engine/rhythm"

export type AgentActionResult = { ok: boolean; error?: string }

const MANAGERS: Role[] = ["OWNER", "ADMIN"]
const INVALID: AgentActionResult = { ok: false, error: "Choix invalide." }
const UNAVAILABLE: AgentActionResult = { ok: false, error: "Bientôt disponible." }

async function managed(fn: (companyId: number) => Promise<AgentActionResult>): Promise<AgentActionResult> {
  const { tenant } = await requireCompanyMember(MANAGERS)
  if (!showFlow({ customSiteKey: tenant.customSiteKey ?? null }) || !(await canUseFeature(tenant.id, "flow"))) return { ok: false, error: "Flow n'est pas disponible avec votre formule." }
  if (!(await agentSchemaReady())) return UNAVAILABLE
  const r = await fn(tenant.id)
  revalidatePath("/admin/flow")
  revalidatePath("/admin/flow/reglages")
  return r
}

export async function saveAutomationModeAction(key: unknown, mode: unknown): Promise<AgentActionResult> {
  return managed(async (companyId) => {
    if (!isAutomationKey(key) || !isAutomationMode(mode)) return INVALID
    // L151 : tant que l'adresse d'envoi n'est pas prête, le mode de la prospection ne change pas.
    if (key === "prospecting" && mode === "auto" && !outreachDomain()) return { ok: false, error: PROSPECTING_SOON }
    const r = await applyMode(companyId, key, mode)
    // L153 : choisir ici « Automatique » pour les relances vaut aussi pour la relance au rythme du client.
    if (r.ok && key === "followups") await saveExtraMode(companyId, "rhythm", mode, await configuredRhythmCents(companyId))
    return r
  })
}

/** L153 — ligne « Produits » : « Arrêté » coupe le suivi ; les deux autres positions préviennent seulement. */
export async function saveProductsModeAction(mode: unknown): Promise<AgentActionResult> {
  if (!isAutomationMode(mode)) return INVALID
  // Droits (gérant, `flow`, produits) vérifiés par l'action existante, avant toute écriture.
  const r = await setProductTrackingAction(mode !== "off")
  if (r.ok && (await agentSchemaReady())) await saveExtraMode((await requireCompanyMember(MANAGERS)).tenant.id, "products", mode)
  return r
}

export async function saveAutomationKnobAction(key: unknown, value: unknown): Promise<AgentActionResult> {
  return managed(async (companyId) => (isKnobKey(key) && isKnobValue(key, value) ? saveKnob(companyId, key, value) : INVALID))
}

/** Délai de la demande d'avis (réglage existant). */
export async function saveReviewDelayAction(hours: unknown): Promise<AgentActionResult> {
  return managed(async (companyId) => {
    if (!(REVIEW_OFFSET_CHOICES as readonly unknown[]).includes(hours)) return INVALID
    const current = await getLotDSettings(companyId)
    const r = await saveReviewRequestAction({ enabled: current.reviewRequestEnabled, offsetHours: hours as number, link: current.reviewRequestLink })
    return r.ok ? { ok: true } : { ok: false, error: r.error ?? "Enregistrement impossible." }
  })
}

/** L142 — ligne « Suivi des produits » : active ou coupe les alertes de consommation (gérant seul). */
export async function setProductTrackingAction(enabled: unknown): Promise<AgentActionResult> {
  const { tenant } = await requireCompanyMember(MANAGERS)
  if (!showFlow({ customSiteKey: tenant.customSiteKey ?? null }) || !(await canUseFeature(tenant.id, "flow"))) return { ok: false, error: "Flow n'est pas disponible avec votre formule." }
  if (typeof enabled !== "boolean") return INVALID
  if (!(await canUseFeature(tenant.id, PRODUCTS_FEATURE))) return { ok: false, error: FEATURE_LOCKED_MESSAGE }
  if (!(await setConsoEnabled(tenant.id, enabled))) return UNAVAILABLE
  revalidatePath("/admin")
  revalidatePath("/admin/flow/reglages")
  return { ok: true }
}

export async function setFlowPauseAction(paused: unknown): Promise<AgentActionResult> {
  return managed(async (companyId) => (typeof paused === "boolean" ? setPaused(companyId, paused) : INVALID))
}
