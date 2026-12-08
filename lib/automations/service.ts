import "server-only"

/**
 * L91 — Enregistrement des réglages. `companyId` est TOUJOURS fourni par l'appelant serveur
 * (requireCompanyMember) ; le droit `automations` est contrôlé ici, côté serveur.
 */
import { canUseFeature, FEATURE_LOCKED_MESSAGE } from "@/lib/licensing/enforce"
import { isValidFollowupMonths, saveServiceFollowup } from "@/lib/flow/automation/store"
import { AUTOMATIONS_FEATURE, automationSchemaReady, getRules, saveRule } from "./store"
import { effectiveDelay, isAutomationType, isValidDelay, sanitizeBody } from "./rules"

export type RuleResult = { ok: boolean; error?: string }

const INVALID: RuleResult = { ok: false, error: "Choix invalide." }
const UNAVAILABLE: RuleResult = { ok: false, error: "Bientôt disponible." }

async function gate(companyId: number): Promise<RuleResult | null> {
  if (!(await canUseFeature(companyId, AUTOMATIONS_FEATURE))) return { ok: false, error: FEATURE_LOCKED_MESSAGE }
  if (!(await automationSchemaReady())) return UNAVAILABLE
  return null
}

/** Active ou coupe une automatisation, règle son délai et son texte. */
export async function saveAutomationRule(
  companyId: number,
  input: { type: unknown; enabled: unknown; delay?: unknown; body?: unknown },
): Promise<RuleResult> {
  if (!isAutomationType(input.type) || typeof input.enabled !== "boolean") return INVALID
  const delay = input.delay === undefined ? null : input.delay
  const body = sanitizeBody(input.body)
  if (!body.ok || !isValidDelay(input.type, delay)) return INVALID
  // Un plan rétrogradé peut toujours COUPER une règle (jamais l'activer ni la modifier).
  const blocked = input.enabled === false && !(await canUseFeature(companyId, AUTOMATIONS_FEATURE)) ? null : await gate(companyId)
  if (blocked) return blocked
  if (input.enabled === false && !(await automationSchemaReady())) return UNAVAILABLE
  await saveRule(companyId, input.type, { enabled: input.enabled, delay: effectiveDelay(input.type, delay as number | null), body: body.body })
  return { ok: true }
}

/** « Rétablir le texte d'origine » : efface le texte, garde l'interrupteur et le délai. */
export async function resetAutomationBody(companyId: number, type: unknown): Promise<RuleResult> {
  if (!isAutomationType(type)) return INVALID
  const blocked = await gate(companyId)
  if (blocked) return blocked
  const current = (await getRules(companyId)).find((r) => r.type === type)
  await saveRule(companyId, type, { enabled: current?.enabled ?? false, delay: current?.delay ?? null, body: null })
  return { ok: true }
}

/** Délai d'entretien d'UNE prestation (même table que Flow). La prestation doit être à l'entreprise. */
export async function saveMaintenanceDelay(companyId: number, serviceId: unknown, months: unknown): Promise<RuleResult> {
  if (typeof serviceId !== "number" || !Number.isInteger(serviceId) || serviceId <= 0 || !isValidFollowupMonths(months)) return INVALID
  const blocked = await gate(companyId)
  if (blocked) return blocked
  const r = await saveServiceFollowup(companyId, serviceId, months as number | null)
  return r.ok ? { ok: true } : INVALID
}
