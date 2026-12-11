"use server"

import { requireCompanyMember } from "@/lib/admin"
import {
  deleteSubscription,
  getSubscription,
  isCompanyMember,
  isMissingPushTable,
  saveSubscription,
  updateSubscriptionTypes,
} from "@/lib/push/store"
import { isAllowedPushEndpoint, normalizeDisabledTypes, parseSubscriptionInput, type PushEventType } from "@/lib/push/types"
import { getVapidConfig } from "@/lib/push/web-push"

/**
 * L123 — notifications de CET appareil. `companyId` vient UNIQUEMENT de
 * `requireCompanyMember()` ; l'utilisateur est celui de la session. Un
 * super-admin en assistance (non membre) ne peut pas s'abonner.
 */

export type PushActionResult =
  | { ok: true; subscribed: boolean; disabledTypes: PushEventType[] }
  | { ok: false; error: string }

const UNAVAILABLE = "Les notifications ne sont pas encore disponibles."
const NOT_MEMBER = "Réservé aux membres de l'entreprise."
const INVALID = "Cet appareil ne peut pas recevoir les notifications."

async function memberContext() {
  const ctx = await requireCompanyMember()
  const member = await isCompanyMember(ctx.tenant.id, ctx.user.id)
  return { companyId: ctx.tenant.id, userId: ctx.user.id, member }
}

function failure(err: unknown): PushActionResult {
  if (!isMissingPushTable(err)) {
    const e = err as { code?: string } | null
    console.error("[push] action impossible", { code: e?.code ?? "inconnu" })
  }
  return { ok: false, error: UNAVAILABLE }
}

export async function subscribeDeviceAction(input: { subscription: unknown; disabledTypes?: unknown }): Promise<PushActionResult> {
  const { companyId, userId, member } = await memberContext()
  if (!member) return { ok: false, error: NOT_MEMBER }
  if (!getVapidConfig()) return { ok: false, error: UNAVAILABLE }
  const sub = parseSubscriptionInput(input?.subscription)
  if (!sub) return { ok: false, error: INVALID }
  const disabledTypes = normalizeDisabledTypes(input?.disabledTypes)
  try {
    await saveSubscription({ companyId, userId, sub, disabledTypes })
    return { ok: true, subscribed: true, disabledTypes }
  } catch (err) {
    return failure(err)
  }
}

export async function getDeviceStateAction(input: { endpoint: unknown }): Promise<PushActionResult> {
  const { companyId, userId } = await memberContext()
  if (!isAllowedPushEndpoint(input?.endpoint)) return { ok: true, subscribed: false, disabledTypes: [] }
  try {
    const row = await getSubscription({ companyId, userId, endpoint: input.endpoint })
    return { ok: true, subscribed: Boolean(row), disabledTypes: row?.disabledTypes ?? [] }
  } catch (err) {
    return failure(err)
  }
}

export async function updateDeviceTypesAction(input: { endpoint: unknown; disabledTypes: unknown }): Promise<PushActionResult> {
  const { companyId, userId, member } = await memberContext()
  if (!member) return { ok: false, error: NOT_MEMBER }
  if (!isAllowedPushEndpoint(input?.endpoint)) return { ok: false, error: INVALID }
  const disabledTypes = normalizeDisabledTypes(input?.disabledTypes)
  try {
    const updated = await updateSubscriptionTypes({ companyId, userId, endpoint: input.endpoint, disabledTypes })
    if (!updated) return { ok: false, error: "Activez d'abord les notifications sur cet appareil." }
    return { ok: true, subscribed: true, disabledTypes }
  } catch (err) {
    return failure(err)
  }
}

export async function unsubscribeDeviceAction(input: { endpoint: unknown }): Promise<PushActionResult> {
  const { companyId, userId } = await memberContext()
  if (!isAllowedPushEndpoint(input?.endpoint)) return { ok: true, subscribed: false, disabledTypes: [] }
  try {
    await deleteSubscription({ companyId, userId, endpoint: input.endpoint })
    return { ok: true, subscribed: false, disabledTypes: [] }
  } catch (err) {
    return failure(err)
  }
}
