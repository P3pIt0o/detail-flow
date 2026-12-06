"use server"

import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { cancelScheduledCampaign, createPorts } from "@/lib/campaigns/store"
import { createCampaign, previewCampaign, type CreateResult, type PreviewResult } from "@/lib/campaigns/engine"
import type { DraftInput } from "@/lib/campaigns/core"

/**
 * L90 — Actions serveur des campagnes. Le tenant vient UNIQUEMENT de
 * requireCompanyMember() (propriétaire ou administrateur) ; tout companyId
 * envoyé par le navigateur est ignoré. Droits (`client_campaigns`, `sms`) et
 * interrupteur CAMPAIGNS_ENABLED sont revérifiés dans le moteur.
 */

const ROLES: ("OWNER" | "ADMIN")[] = ["OWNER", "ADMIN"]
const GENERIC_ERROR = "Une erreur est survenue. Réessayez dans un instant."

function pickDraft(input: unknown): DraftInput {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>
  return {
    segment: o.segment,
    serviceId: o.serviceId,
    channel: o.channel,
    subject: o.subject,
    body: o.body,
    sendMode: o.sendMode,
    scheduledLocal: o.scheduledLocal,
    smsConsent: o.smsConsent,
  }
}

export async function previewCampaignAction(input: unknown): Promise<PreviewResult> {
  const ctx = await requireCompanyMember(ROLES)
  try {
    return await previewCampaign(ctx.tenant.id, pickDraft(input), createPorts(), new Date())
  } catch {
    console.error("[campaigns] preview_error", { companyId: ctx.tenant.id })
    return { ok: false, error: GENERIC_ERROR }
  }
}

export async function createCampaignAction(input: unknown): Promise<CreateResult> {
  const ctx = await requireCompanyMember(ROLES)
  let res: CreateResult
  try {
    res = await createCampaign(ctx.tenant.id, ctx.user.id, pickDraft(input), createPorts(), new Date())
  } catch {
    console.error("[campaigns] create_error", { companyId: ctx.tenant.id })
    return { ok: false, error: GENERIC_ERROR }
  }
  if (res.ok) revalidatePath("/admin/clients/campagnes")
  return res
}

export async function cancelCampaignAction(campaignId: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await requireCompanyMember(ROLES)
  const id = Number(campaignId)
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Campagne introuvable." }
  try {
    const done = await cancelScheduledCampaign(ctx.tenant.id, id)
    if (!done) return { ok: false, error: "Cette campagne ne peut plus être annulée." }
  } catch {
    console.error("[campaigns] cancel_error", { companyId: ctx.tenant.id, campaignId: id })
    return { ok: false, error: GENERIC_ERROR }
  }
  revalidatePath("/admin/clients/campagnes")
  return { ok: true }
}
