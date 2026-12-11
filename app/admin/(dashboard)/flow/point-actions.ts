"use server"

/**
 * L129 — Actions du point du jour et de « Ce que Flow sait de moi ».
 *
 * SÉCURITÉ : `companyId` vient UNIQUEMENT de `requireCompanyMember(["OWNER", "ADMIN"])`
 * (D11) ; le droit `flow` est vérifié côté serveur à chaque appel. Toute valeur
 * reçue du navigateur est validée ; un identifiant de proposition n'est cherché
 * que dans le point du jour du tenant courant.
 */
import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getFlowProfile } from "@/lib/flow/server"
import { isTopicAnswer, parseBriefTime, removeRule, restoreTopic, NOTES_MAX_LENGTH, type FlowMemory } from "@/lib/flow/memory/model"
import { getMemory, saveMemory } from "@/lib/flow/memory/store"
import { answerDailyProposal, sendFreeText, type AnswerResult } from "@/lib/flow/daily/service"
import { saveGapSettings } from "@/lib/flow/gaps/store"
import { declineGapOffer, launchGapOffer } from "@/lib/flow/gaps/run"

export type PointResult = { ok: true; message?: string } | { ok: false; error: string }

const DENIED = "Flow n'est pas disponible avec votre formule."
const UNAVAILABLE = "Flow est en cours d'installation. Réessayez dans quelques minutes."

async function flowTenant(): Promise<{ id: number; timezone: string | null } | null> {
  const { tenant, isSuperAdmin } = await requireCompanyMember(["OWNER", "ADMIN"])
  // Super-admin en assistance : il ne pilote pas le point du jour du professionnel (la page l'exclut aussi).
  if (isSuperAdmin) return null
  if (!showFlow({ customSiteKey: tenant.customSiteKey ?? null })) return null
  return (await canUseFeature(tenant.id, "flow")) ? { id: tenant.id, timezone: tenant.timezone ?? null } : null
}

function refresh() {
  revalidatePath("/admin")
  revalidatePath("/admin/flow")
  revalidatePath("/admin/flow/memoire")
}

async function change(fn: (m: FlowMemory) => FlowMemory | string): Promise<PointResult> {
  const t = await flowTenant()
  if (!t) return { ok: false, error: DENIED }
  const m = await getMemory(t.id)
  if (!m) return { ok: false, error: UNAVAILABLE }
  const next = fn(m)
  if (typeof next === "string") return { ok: false, error: next }
  const profile = await getFlowProfile(t.id).catch(() => null)
  if (!(await saveMemory(t.id, next, profile))) return { ok: false, error: UNAVAILABLE }
  refresh()
  return { ok: true }
}

/** « Activer le point du jour » (D1) : heure et SMS choisis ; rien ne part avant. */
export async function activateDailyAction(input: { time: unknown; sms: unknown }): Promise<PointResult> {
  const time = parseBriefTime(input?.time)
  if (!time || typeof input?.sms !== "boolean") return { ok: false, error: "Heure invalide." }
  return change((m) => ({ ...m, enabled: true, activatedAt: m.activatedAt ?? new Date().toISOString(), briefTime: time, smsEnabled: input.sms as boolean }))
}

export async function updateDailySettingsAction(input: { enabled: unknown; time: unknown; sms: unknown }): Promise<PointResult> {
  const time = parseBriefTime(input?.time)
  if (!time || typeof input?.sms !== "boolean" || typeof input?.enabled !== "boolean") return { ok: false, error: "Heure invalide." }
  return change((m) => ({
    ...m,
    enabled: input.enabled as boolean,
    activatedAt: input.enabled ? (m.activatedAt ?? new Date().toISOString()) : m.activatedAt,
    briefTime: time,
    smsEnabled: input.sms as boolean,
  }))
}

/** L152 — réglages « Remplir mes jours creux » : valeurs validées côté serveur, `companyId` de la session. */
export async function gapSettingsAction(input: { mode?: unknown; maxCents?: unknown; perWeek?: unknown }): Promise<PointResult> {
  const t = await flowTenant()
  if (!t) return { ok: false, error: DENIED }
  const r = await saveGapSettings(t.id, { mode: input?.mode, maxCents: input?.maxCents, perWeek: input?.perWeek })
  if (!r.ok) return { ok: false, error: "Choix invalide." }
  refresh()
  return { ok: true }
}

/** L152 — « Envoyer » la proposition d'un jour creux (la ligne est cherchée chez le tenant de la session). */
export async function gapSendAction(id: unknown): Promise<PointResult> {
  const t = await flowTenant()
  if (!t) return { ok: false, error: DENIED }
  if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) return { ok: false, error: "Proposition inconnue." }
  const r = await launchGapOffer(t.id, id)
  refresh()
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message ?? "Envoi impossible." }
}

export async function gapDeclineAction(id: unknown): Promise<PointResult> {
  const t = await flowTenant()
  if (!t) return { ok: false, error: DENIED }
  if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) return { ok: false, error: "Proposition inconnue." }
  const r = await declineGapOffer(t.id, id)
  refresh()
  return r.ok ? { ok: true } : { ok: false, error: r.message ?? "Proposition inconnue." }
}

export async function answerProposalAction(id: unknown, answer: unknown): Promise<AnswerResult> {
  const t = await flowTenant()
  if (!t) return { ok: false, error: DENIED }
  if (typeof id !== "string" || !/^p[1-9]$/.test(id) || !isTopicAnswer(answer)) return { ok: false, error: "Réponse inconnue." }
  const res = await answerDailyProposal(t.id, { id, answer, timezone: t.timezone })
  refresh()
  return res
}

export async function sendFreeTextAction(text: unknown): Promise<{ ok: true; reply: string } | { ok: false; error: string }> {
  const t = await flowTenant()
  if (!t) return { ok: false, error: DENIED }
  if (typeof text !== "string") return { ok: false, error: "Message invalide." }
  const res = await sendFreeText(t.id, { text: text.slice(0, 500), timezone: t.timezone })
  refresh()
  return res
}

export async function removeRuleAction(id: unknown): Promise<PointResult> {
  if (typeof id !== "string" || id.length > 40) return { ok: false, error: "Règle inconnue." }
  return change((m) => (m.rules.some((r) => r.id === id) ? removeRule(m, id) : "Règle inconnue."))
}

export async function restoreTopicAction(key: unknown): Promise<PointResult> {
  if (typeof key !== "string" || key.length > 40) return { ok: false, error: "Sujet inconnu." }
  return change((m) => (m.topics[key] ? restoreTopic(m, key) : "Sujet inconnu."))
}

export async function saveNotesAction(notes: unknown): Promise<PointResult> {
  if (typeof notes !== "string") return { ok: false, error: "Texte invalide." }
  return change((m) => ({ ...m, notes: notes.slice(0, NOTES_MAX_LENGTH) }))
}
