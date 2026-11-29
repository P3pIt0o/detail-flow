"use server"

import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { todayInTz } from "@/lib/flow/automation/rules"
import { coachSchemaReady, getMemberRole, patchPreferences, recordFeedback, savePreferences } from "@/lib/coach/store"
import { SPIRIT_SITE_KEY } from "@/lib/coach/send"
import { isCoachFeedback, isCoachLevel, parseCoachPreferences, type CoachChannel, type CoachLevel } from "@/lib/coach/types"

/**
 * L110 — gestes du conseil du jour. `companyId` vient UNIQUEMENT de
 * `requireCompanyMember()` ; l'utilisateur est celui de la session. Un
 * identifiant d'historique reçu du navigateur est revérifié (entreprise,
 * personne, jour). Super-admin non membre : aucune écriture (décision 12).
 * Spirit : refusé (décision 10).
 */

export type CoachActionResult = { ok: true } | { ok: false; error: string }

const UNAVAILABLE = "Le conseil du jour n'est pas disponible."
const NOT_MEMBER = "Réservé aux membres de l'entreprise."
const INVALID = "Choix invalide."
const SAVE_FAILED = "Enregistrement impossible. Réessayez plus tard."

type Ctx = { ok: true; companyId: number; userId: string; timezone: string } | { ok: false; error: string }

async function context(): Promise<Ctx> {
  const { tenant, user } = await requireCompanyMember()
  if (tenant.customSiteKey === SPIRIT_SITE_KEY) return { ok: false, error: UNAVAILABLE }
  if (!(await coachSchemaReady())) return { ok: false, error: UNAVAILABLE }
  if ((await getMemberRole(tenant.id, user.id)) === null) return { ok: false, error: NOT_MEMBER }
  return { ok: true, companyId: tenant.id, userId: user.id, timezone: tenant.timezone || "Europe/Paris" }
}

function failed(e: unknown): CoachActionResult {
  void e
  console.error("[coach] action_error")
  return { ok: false, error: SAVE_FAILED }
}

/** « Utile », « Pas pour moi », « Plus tard » sur le conseil du jour. */
export async function coachFeedbackAction(input: { historyId: unknown; feedback: unknown }): Promise<CoachActionResult> {
  const historyId = Number(input?.historyId)
  if (!Number.isInteger(historyId) || historyId <= 0 || !isCoachFeedback(input?.feedback)) return { ok: false, error: INVALID }
  const ctx = await context()
  if (!ctx.ok) return ctx
  try {
    const today = todayInTz(new Date(), ctx.timezone)
    const ok = await recordFeedback(ctx.companyId, ctx.userId, historyId, today, input.feedback)
    if (!ok) return { ok: false, error: INVALID }
    revalidatePath("/admin")
    return { ok: true }
  } catch (e) {
    return failed(e)
  }
}

/** Questions de la première carte : niveau, puis « Le recevoir chaque matin ? ». */
export async function coachAnswerAction(input: { level?: unknown; morning?: unknown }): Promise<CoachActionResult> {
  const patch: { level?: CoachLevel; channel?: CoachChannel } = {}
  if (input?.level !== undefined) {
    if (!isCoachLevel(input.level)) return { ok: false, error: INVALID }
    patch.level = input.level
  }
  if (input?.morning !== undefined) {
    if (typeof input.morning !== "boolean") return { ok: false, error: INVALID }
    patch.channel = input.morning ? "push_or_email" : "none"
  }
  if (!patch.level && !patch.channel) return { ok: false, error: INVALID }
  const ctx = await context()
  if (!ctx.ok) return ctx
  try {
    await patchPreferences(ctx.companyId, ctx.userId, patch)
    revalidatePath("/admin")
    return { ok: true }
  } catch (e) {
    return failed(e)
  }
}

/** Réglages complets (onglet « Conseil du jour ») : effet immédiat. */
export async function saveCoachSettingsAction(input: unknown): Promise<CoachActionResult> {
  const prefs = parseCoachPreferences(input)
  if (!prefs) return { ok: false, error: INVALID }
  const ctx = await context()
  if (!ctx.ok) return ctx
  try {
    await savePreferences(ctx.companyId, ctx.userId, prefs)
    revalidatePath("/admin")
    return { ok: true }
  } catch (e) {
    return failed(e)
  }
}
