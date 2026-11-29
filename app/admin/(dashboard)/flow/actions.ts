"use server"

import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { eachModeAvailable, flowAnswerDeps, flowSchemaReady, getFlowSettings, saveFlowSettings } from "@/lib/flow/calls-store"
import {
  answerAllYes,
  answerQuestion,
  isFlowQuestion,
  parseCallTime,
  requestFollowUp,
  setQuestionRetired,
  type AnswerResult,
} from "@/lib/flow/calls"
import { getFlowPack } from "@/lib/flow/pack"

export type FlowActionResult = { ok: boolean; error?: string; message?: string; messages?: string[]; announce?: string }

/** Réglages et réponses réservés au propriétaire ; companyId UNIQUEMENT depuis la session. */
async function ownerCompanyId(): Promise<number> {
  const ctx = await requireCompanyMember(["OWNER"])
  return ctx.tenant.id
}

const t = () => getFlowPack().calls

async function guarded(fn: (companyId: number) => Promise<FlowActionResult>): Promise<FlowActionResult> {
  const companyId = await ownerCompanyId()
  try {
    if (!(await flowSchemaReady())) return { ok: false, error: t().settings.migrationPending }
    const res = await fn(companyId)
    revalidatePath("/admin/flow")
    revalidatePath("/admin")
    return res
  } catch {
    return { ok: false, error: t().checkin.error }
  }
}

const fromAnswer = (r: AnswerResult): FlowActionResult =>
  r.ok ? { ok: true, message: r.message, announce: r.announce } : { ok: false, error: r.error }

export async function saveFlowSettingsAction(formData: FormData): Promise<FlowActionResult> {
  return guarded(async (companyId) => {
    const callTime = String(formData.get("callTime") ?? "").trim()
    if (parseCallTime(callTime) == null) return { ok: false, error: t().settings.invalidTime }
    const mode = formData.get("mode") === "each" ? "each" : "daily"
    if (mode === "each" && !(await eachModeAvailable())) return { ok: false, error: t().settings.eachUnavailable }
    const s = await getFlowSettings(companyId)
    await saveFlowSettings(companyId, {
      ...s,
      enabled: formData.get("enabled") === "on",
      mode,
      callTime,
      inviteAnswered: true,
    })
    return { ok: true, message: t().settings.saved }
  })
}

/** Réponse à l'encart de l'écran Aujourd'hui. */
export async function answerFlowInviteAction(accept: boolean): Promise<FlowActionResult> {
  return guarded(async (companyId) => {
    const s = await getFlowSettings(companyId)
    await saveFlowSettings(companyId, { ...s, enabled: accept === true ? true : s.enabled, inviteAnswered: true })
    return { ok: true }
  })
}

export async function answerFlowQuestionAction(input: {
  bookingId: number
  question: string
  answer: string
  note?: string | null
}): Promise<FlowActionResult> {
  return guarded(async (companyId) => {
    if (!isFlowQuestion(input?.question)) return { ok: false, error: t().checkin.invalid }
    return fromAnswer(
      await answerQuestion(flowAnswerDeps, companyId, {
        bookingId: Number(input.bookingId),
        question: input.question,
        answer: input.answer as "yes" | "no" | "skip" | "note",
        note: typeof input.note === "string" ? input.note : null,
      }),
    )
  })
}

export async function answerFlowAllYesAction(bookingId: number): Promise<FlowActionResult> {
  return guarded(async (companyId) => {
    const res = await answerAllYes(flowAnswerDeps, companyId, Number(bookingId))
    const failed = res.find((r) => !r.ok)
    if (failed && !failed.ok) return { ok: false, error: failed.error }
    const ok = res.filter((r): r is Extract<AnswerResult, { ok: true }> => r.ok)
    return { ok: true, messages: ok.map((r) => r.message), announce: ok.find((r) => r.announce)?.announce }
  })
}

export async function setFlowQuestionRetiredAction(question: string, retired: boolean): Promise<FlowActionResult> {
  return guarded(async (companyId) => {
    if (!isFlowQuestion(question)) return { ok: false, error: t().checkin.invalid }
    await setQuestionRetired(flowAnswerDeps, companyId, question, retired === true)
    return { ok: true }
  })
}

export async function requestFlowFollowUpAction(bookingId: number): Promise<FlowActionResult> {
  return guarded(async (companyId) => fromAnswer(await requestFollowUp(flowAnswerDeps, companyId, Number(bookingId), new Date())))
}
