"use server"

/**
 * Actions Flow (L130). L'entreprise vient UNIQUEMENT de la session
 * (`requireCompanyMember`) ; chaque identifiant reçu est revérifié côté
 * serveur comme appartenant à cette entreprise (requêtes filtrées par companyId).
 */
import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { answerProposal, sendSeasonOffer, type ActionResult } from "@/lib/flow/automation/run"
import { flowSchemaReady, isFlowSettingKey, isValidFollowupMonths, saveFlowSetting, saveServiceFollowup } from "@/lib/flow/automation/store"

const UNAVAILABLE: ActionResult = { ok: false, message: "Bientôt disponible." }
const INVALID: ActionResult = { ok: false, message: "Choix invalide." }

function isId(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v > 0
}

function refresh() {
  revalidatePath("/admin")
  revalidatePath("/admin/flow/automatisations")
}

export async function answerFlowProposalAction(id: number, accept: boolean): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  if (!isId(id) || typeof accept !== "boolean") return INVALID
  if (!(await flowSchemaReady())) return UNAVAILABLE
  const r = await answerProposal(tenant.id, id, accept)
  refresh()
  return r
}

export async function sendFlowSeasonOfferAction(id: number, serviceId: number, discount: string): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  if (!isId(id) || !isId(serviceId) || typeof discount !== "string" || discount.length > 12) return INVALID
  if (!(await flowSchemaReady())) return UNAVAILABLE
  const r = await sendSeasonOffer(tenant.id, id, serviceId, discount)
  refresh()
  return r
}

export async function saveFlowSettingAction(key: "weather" | "followups" | "autoSend", value: boolean): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  if (!isFlowSettingKey(key) || typeof value !== "boolean") return INVALID
  if (!(await flowSchemaReady())) return UNAVAILABLE
  const r = await saveFlowSetting(tenant.id, key, value)
  refresh()
  return r
}

export async function saveFlowServiceFollowupAction(serviceId: number, months: number | null): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  if (!isId(serviceId) || !isValidFollowupMonths(months)) return INVALID
  if (!(await flowSchemaReady())) return UNAVAILABLE
  const r = await saveServiceFollowup(tenant.id, serviceId, months)
  refresh()
  return r.ok ? r : INVALID
}
