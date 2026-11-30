"use server"

import { revalidatePath } from "next/cache"
import { and, eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { businessHours, services } from "@/lib/db/schema"
import { requireCompanyMember } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { showFlow } from "@/lib/admin/nav"
import { parseFlowAnswers, isFlowActionState, type FlowAnswersInput } from "@/lib/flow/types"
import { isFlowActionKey, saveFlowAction, saveFlowAnswers, saveFlowHelpEnabled } from "@/lib/flow/server"
import { saveBusinessHours } from "@/app/admin/(dashboard)/parametres/actions"
import { saveService } from "@/app/admin/(dashboard)/prestations/actions"

/**
 * L125 — Actions de Flow. `companyId` vient UNIQUEMENT de la session
 * (requireCompanyMember) ; le droit `flow` est vérifié côté serveur à chaque
 * appel. Aucune valeur du navigateur n'est enregistrée sans validation.
 */

export type FlowActionResult = { ok: true } | { ok: false; error: string }

const DENIED: FlowActionResult = { ok: false, error: "Flow n'est pas disponible avec votre formule." }
/** Migration `flow_profiles` non appliquée : message propre au lieu d'une erreur 500. */
const TABLE_MISSING: FlowActionResult = {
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

export async function saveFlowAnswersAction(input: FlowAnswersInput): Promise<FlowActionResult> {
  const companyId = await flowTenant()
  if (companyId === null) return DENIED
  const parsed = parseFlowAnswers(input ?? ({} as FlowAnswersInput))
  if (!parsed.ok) return { ok: false, error: parsed.error }
  if (!(await saveFlowAnswers(companyId, parsed.value))) return TABLE_MISSING
  refresh()
  return { ok: true }
}

export async function markFlowActionAction(key: unknown, state: unknown): Promise<FlowActionResult> {
  const companyId = await flowTenant()
  if (companyId === null) return DENIED
  if (!isFlowActionKey(key) || !isFlowActionState(state)) return { ok: false, error: "Action inconnue." }
  if (!(await saveFlowAction(companyId, key, state))) return TABLE_MISSING
  refresh()
  return { ok: true }
}

export async function setFlowHelpAction(enabled: unknown): Promise<FlowActionResult> {
  const companyId = await flowTenant()
  if (companyId === null) return DENIED
  if (typeof enabled !== "boolean") return { ok: false, error: "Valeur inconnue." }
  if (!(await saveFlowHelpEnabled(companyId, enabled))) return TABLE_MISSING
  refresh()
  return { ok: true }
}

/** Horaires proposés par « Faites-le pour moi » : lundi → vendredi, 9 h – 18 h. */
const FLOW_DEFAULT_HOURS =[0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  isOpen: dayOfWeek >= 1 && dayOfWeek <= 5,
  openTime: "09:00",
  closeTime: "18:00",
}))

/** « Faites-le pour moi » : seulement si AUCUN jour n'est encore ouvert. */
export async function flowFillHoursAction(): Promise<FlowActionResult> {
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
}): Promise<FlowActionResult> {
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
