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
import { agentGate } from "@/lib/flow/agent/settings-store"
import { gatedCallSettings } from "@/lib/flow/lines"
import { and, eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { businessHours, services } from "@/lib/db/schema"
import { canUseFeature } from "@/lib/licensing/enforce"
import { showFlow } from "@/lib/admin/nav"
import { parseFlowAnswers, isFlowActionState, type FlowAnswersInput } from "@/lib/flow/types"
import { getFlowProfile, isFlowActionKey, rememberFlowEntry, rememberFlowFront, saveFlowAction, saveFlowAnswers, saveFlowHelpEnabled } from "@/lib/flow/server"
import { frontKey, isFrontEvent, isProposalType } from "@/lib/flow/plan"
import { FLOW_INTRO_KEY, homeSnoozeKey, isHomeSnoozeTarget } from "@/lib/flow/home"
import { saveBusinessHours } from "@/app/admin/(dashboard)/parametres/actions"
import { saveService } from "@/app/admin/(dashboard)/prestations/actions"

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

/** L156 — choix des lignes Flow ; illisible : prudence, comme l'écran (« Me demande »). */
const chosenLines = (companyId: number) =>
  agentGate(companyId)
    .then((g) => g.chosen)
    .catch(() => ({ reviews: "ask" as const, followups: "ask" as const }))

export async function answerFlowQuestionAction(input: {
  bookingId: number
  question: string
  answer: string
  note?: string | null
}): Promise<FlowActionResult> {
  return guarded(async (companyId) => {
    if (!isFlowQuestion(input?.question)) return { ok: false, error: t().checkin.invalid }
    // L156 — écran resté ouvert ou ancien lien : avis « Arrêté », aucune demande ne part.
    if (input.question === "review" && input.answer === "yes" && (await chosenLines(companyId)).reviews === "off") {
      return { ok: false, error: "Les demandes d'avis sont arrêtées dans vos réglages Flow." }
    }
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
    const res = await answerAllYes(flowAnswerDeps, companyId, Number(bookingId), async (s) => {
      const chosen = await chosenLines(companyId)
      return gatedCallSettings(s, chosen.reviews, chosen.followups)
    })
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

// ---------------------------------------------------------------------------
/**
 * L125 — Actions de Flow. `companyId` vient UNIQUEMENT de la session
 * (requireCompanyMember) ; le droit `flow` est vérifié côté serveur à chaque
 * appel. Aucune valeur du navigateur n'est enregistrée sans validation.
 */

export type FlowPlanResult = { ok: true } | { ok: false; error: string }

const DENIED: FlowPlanResult = { ok: false, error: "Flow n'est pas disponible avec votre formule." }
/** Migration `flow_profiles` non appliquée : message propre au lieu d'une erreur 500. */
const TABLE_MISSING: FlowPlanResult = {
  ok: false,
  error: "Flow est en cours d'installation. Réessayez dans quelques minutes.",
}

async function flowTenant(): Promise<number | null> {
  const { tenant } = await requireCompanyMember()
  // Même règle que la page : Flow est masqué pour les sites à accueil dédié (Spirit ACS).
  if (!showFlow({ customSiteKey: tenant.customSiteKey ?? null })) return null
  return (await canUseFeature(tenant.id, "flow")) ? tenant.id : null
}

function refresh() {
  revalidatePath("/admin")
  revalidatePath("/admin/flow")
}

export async function saveFlowAnswersAction(input: FlowAnswersInput): Promise<FlowPlanResult> {
  const companyId = await flowTenant()
  if (companyId === null) return DENIED
  const parsed = parseFlowAnswers(input ?? ({} as FlowAnswersInput))
  if (!parsed.ok) return { ok: false, error: parsed.error }
  if (!(await saveFlowAnswers(companyId, parsed.value))) return TABLE_MISSING
  refresh()
  return { ok: true }
}

export async function markFlowActionAction(key: unknown, state: unknown): Promise<FlowPlanResult> {
  const companyId = await flowTenant()
  if (companyId === null) return DENIED
  if (!isFlowActionKey(key) || !isFlowActionState(state)) return { ok: false, error: "Action inconnue." }
  if (!(await saveFlowAction(companyId, key, state))) return TABLE_MISSING
  refresh()
  return { ok: true }
}

export async function setFlowHelpAction(enabled: unknown): Promise<FlowPlanResult> {
  const companyId = await flowTenant()
  if (companyId === null) return DENIED
  if (typeof enabled !== "boolean") return { ok: false, error: "Valeur inconnue." }
  if (!(await saveFlowHelpEnabled(companyId, enabled))) return TABLE_MISSING
  refresh()
  return { ok: true }
}

/**
 * L136 — propriétaire / admin seulement, jamais un super-admin en assistance.
 * `needsFlow: false` : les lignes reportables (proposition, point, Instagram) sont
 * aussi affichées sans le droit `flow` ; les masquer 24 h ne donne aucun droit.
 */
async function rememberForManager(key: string, state: "done" | "later", needsFlow: boolean): Promise<FlowPlanResult> {
  const ctx = await requireCompanyMember()
  if (ctx.isSuperAdmin || (ctx.role !== "OWNER" && ctx.role !== "ADMIN")) {
    return { ok: false, error: "Réservé au responsable de l'entreprise." }
  }
  if (!showFlow({ customSiteKey: ctx.tenant.customSiteKey ?? null })) return DENIED
  const companyId = ctx.tenant.id
  if (needsFlow && !(await canUseFeature(companyId, "flow"))) return DENIED
  if (!(await rememberFlowEntry(companyId, key, state))) return TABLE_MISSING
  return { ok: true }
}

/** L136 — présentation vue (« Passer » ou « Essayer Flow »). */
export async function markFlowIntroSeenAction(): Promise<FlowPlanResult> {
  const res = await rememberForManager(FLOW_INTRO_KEY, "done", true)
  if (res.ok) refresh()
  return res
}

/** L136 — « Me le reproposer demain » pour une proposition, le point ou Instagram. */
export async function snoozeFlowHomeAction(itemKey: unknown): Promise<FlowPlanResult> {
  if (!isHomeSnoozeTarget(itemKey)) return { ok: false, error: "Action inconnue." }
  const res = await rememberForManager(homeSnoozeKey(itemKey), "later", false)
  if (res.ok) refresh()
  return res
}

/**
 * L151 — un type de proposition vient de passer en tête (une fois par jour et par type).
 * `companyId` : session seulement ; jamais en assistance ; type et événement validés.
 */
export async function markFlowShownAction(type: unknown, event: unknown): Promise<FlowPlanResult> {
  if (!isProposalType(type) || !isFrontEvent(event)) return { ok: false, error: "Action inconnue." }
  const ctx = await requireCompanyMember()
  if (ctx.isSuperAdmin || (ctx.role !== "OWNER" && ctx.role !== "ADMIN")) return { ok: false, error: "Réservé au responsable de l'entreprise." }
  if (!showFlow({ customSiteKey: ctx.tenant.customSiteKey ?? null }) || !(await canUseFeature(ctx.tenant.id, "flow"))) return DENIED
  const companyId = ctx.tenant.id
  const now = new Date()
  const last = (await getFlowProfile(companyId))?.actions[frontKey(type)]
  if (last && last.ev === event && Date.parse(last.at) > now.getTime() - 12 * 3_600_000) return { ok: true }
  return (await rememberFlowFront(companyId, type, event, now)) ? { ok: true } : TABLE_MISSING
}

/** Horaires proposés par « Faites-le pour moi » : lundi → vendredi, 9 h – 18 h. */
const FLOW_DEFAULT_HOURS =[0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  isOpen: dayOfWeek >= 1 && dayOfWeek <= 5,
  openTime: "09:00",
  closeTime: "18:00",
}))

/** « Faites-le pour moi » : seulement si AUCUN jour n'est encore ouvert. */
export async function flowFillHoursAction(): Promise<FlowPlanResult> {
  const companyId = await flowTenant()
  if (companyId === null) return DENIED
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(businessHours)
    .where(and(eq(businessHours.companyId, companyId), eq(businessHours.isOpen, true)))
  if (Number(n) > 0) return { ok: false, error: "Vos horaires sont déjà remplis." }
  const res = await saveBusinessHours(FLOW_DEFAULT_HOURS)
  if (!res.ok) return { ok: false, error: res.error ?? "Enregistrement impossible." }
  refresh()
  return { ok: true }
}

/**
 * « Faites-le pour moi » : première prestation. Nom et durée pré-remplis, le
 * PRIX est TOUJOURS saisi par le pro (jamais inventé par Flow).
 */
export async function flowCreateFirstServiceAction(input: {
  name: unknown
  durationMin: unknown
  basePriceCents: unknown
}): Promise<FlowPlanResult> {
  const companyId = await flowTenant()
  if (companyId === null) return DENIED
  const name = typeof input?.name === "string" ? input.name.trim().slice(0, 120) : ""
  const duration = Number(input?.durationMin)
  const price = Number(input?.basePriceCents)
  if (!name) return { ok: false, error: "Le nom est requis." }
  if (!Number.isInteger(duration) || duration < 15 || duration > 24 * 60) return { ok: false, error: "Durée invalide." }
  if (!Number.isInteger(price) || price <= 0 || price > 10_000_000) return { ok: false, error: "Indiquez votre prix." }
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(services)
    .where(eq(services.companyId, companyId))
  if (Number(n) > 0) return { ok: false, error: "Vous avez déjà une prestation." }
  const res = await saveService({
    name,
    description: "",
    categoryId: null,
    basePriceCents: price,
    durationMin: duration,
    visible: true,
  })
  if (!res.ok) return { ok: false, error: res.error ?? "Enregistrement impossible." }
  refresh()
  return { ok: true }
}
