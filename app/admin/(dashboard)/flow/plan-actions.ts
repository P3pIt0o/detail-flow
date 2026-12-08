"use server"

/**
 * L137 — gestes du pro sur le plan de la semaine et la prospection. Gérant seul ;
 * entreprise de la session uniquement ; chaque identifiant reçu est re-filtré par
 * `companyId` ; droit `flow` vérifié côté serveur.
 */
import { revalidatePath } from "next/cache"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { showFlow } from "@/lib/admin/nav"
import { isOutcome, type ActionKind } from "@/lib/flow/agent/plan"
import { listPlans, markOutcome, skipPlan } from "@/lib/flow/agent/plan-store"
import { agentSchemaReady, answerAutoOffer } from "@/lib/flow/agent/settings-store"
import { applyMode } from "@/lib/flow/agent/apply-mode"
import { approveOutreach, canSendOutreach, markAnswer, markReplied, passProspect } from "@/lib/flow/agent/outreach"
import { isAnswer } from "@/lib/flow/agent/missions"
import { acceptPlan, loadSettings } from "@/lib/flow/agent/service"
import type { AutomationKey } from "@/lib/flow/agent/settings"

export type PlanActionResult = { ok: boolean; error?: string; message?: string }

const MANAGERS: Role[] = ["OWNER", "ADMIN"]
const GONE: PlanActionResult = { ok: false, error: "Cette action n'est plus disponible." }
const INVALID: PlanActionResult = { ok: false, error: "Choix invalide." }
const isId = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0

async function managed(fn: (companyId: number) => Promise<PlanActionResult>): Promise<PlanActionResult> {
  const { tenant } = await requireCompanyMember(MANAGERS)
  if (!showFlow({ customSiteKey: tenant.customSiteKey ?? null }) || !(await canUseFeature(tenant.id, "flow"))) {
    return { ok: false, error: "Flow n'est pas disponible avec votre formule." }
  }
  if (!(await agentSchemaReady())) return { ok: false, error: "Bientôt disponible." }
  const r = await fn(tenant.id)
  revalidatePath("/admin/flow")
  revalidatePath("/admin/flow/clients-pros")
  revalidatePath("/admin/flow/reglages")
  return r
}

export async function validatePlanAction(planId: number, removed: string[]): Promise<PlanActionResult> {
  return managed(async (companyId) => {
    if (!isId(planId) || !Array.isArray(removed) || removed.length > 10 || !removed.every((a) => typeof a === "string")) return INVALID
    return (await acceptPlan(companyId, planId, removed, new Date())) ? { ok: true, message: "Objectif validé." } : GONE
  })
}

export async function skipPlanAction(planId: number): Promise<PlanActionResult> {
  return managed(async (companyId) => (isId(planId) && (await skipPlan(companyId, planId)) ? { ok: true } : GONE))
}

const KIND_AUTOMATION: Partial<Record<ActionKind, AutomationKey>> = {
  prospect: "prospecting",
  followups: "followups",
  reviews: "reviews",
  instagram: "instagram",
}

/** Après la première validation : « Flow s'en occupe » pour les actions du plan, ou « Me demander avant ». */
export async function answerAutoOfferAction(accept: boolean): Promise<PlanActionResult> {
  return managed(async (companyId) => {
    if (typeof accept !== "boolean") return INVALID
    const [settings, plans] = await Promise.all([loadSettings(companyId), listPlans(companyId)])
    const plan = plans.find((p) => p.status === "validated")
    if (!plan || settings.autoOfferAnswered) return GONE
    const refused: string[] = []
    if (accept) {
      for (const a of plan.data.actions) {
        const key = KIND_AUTOMATION[a.kind]
        if (!key || a.removed || settings.modes[key] !== "ask") continue
        const r = await applyMode(companyId, key, "auto")
        if (!r.ok && r.error) refused.push(r.error)
      }
    }
    await answerAutoOffer(companyId)
    return { ok: true, message: refused[0] }
  })
}

export async function approveOutreachAction(planId: number): Promise<PlanActionResult> {
  return managed(async (companyId) => {
    if (!isId(planId)) return INVALID
    const n = await approveOutreach(companyId, planId)
    if (n === 0) return GONE
    // Sans adresse d'expéditeur valide, rien ne part : on ne le promet pas.
    return {
      ok: true,
      message: (await canSendOutreach(companyId))
        ? "C'est noté : les e-mails partiront en semaine, entre 9 h et 18 h."
        : "C'est noté, mais aucun e-mail ne partira tant que l'adresse e-mail de votre entreprise n'est pas renseignée dans vos réglages.",
    }
  })
}

export async function markRepliedAction(outreachId: number): Promise<PlanActionResult> {
  return managed(async (companyId) =>
    isId(outreachId) && (await markReplied(companyId, outreachId, new Date())) ? { ok: true, message: "Aucune relance ne partira." } : GONE,
  )
}

/** L147 — réponse d'un prospect notée en une touche (intéressé, pas intéressé, à rappeler). */
export async function answerOutreachAction(outreachId: number, answer: string): Promise<PlanActionResult> {
  return managed(async (companyId) => {
    if (!isId(outreachId) || !isAnswer(answer)) return INVALID
    try {
      return (await markAnswer(companyId, outreachId, answer, new Date())) ? { ok: true, message: "C'est noté : aucune relance ne partira." } : GONE
    } catch {
      return { ok: false, error: "Bientôt disponible." }
    }
  })
}

/** L147 — « Passer » un prospect sans e-mail. */
export async function passProspectAction(leadId: number): Promise<PlanActionResult> {
  return managed(async (companyId) =>
    isId(leadId) && (await passProspect(companyId, leadId, new Date())) ? { ok: true, message: "C'est noté : ce prospect est écarté." } : GONE,
  )
}

export async function markOutcomeAction(planId: number, angle: string, outcome: string): Promise<PlanActionResult> {
  return managed(async (companyId) => {
    if (!isId(planId) || typeof angle !== "string" || !isOutcome(outcome)) return INVALID
    return (await markOutcome(companyId, planId, angle, outcome)) ? { ok: true } : GONE
  })
}
