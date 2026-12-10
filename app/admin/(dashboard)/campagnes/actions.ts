"use server"

/**
 * L100 — Campagnes pub : actions serveur.
 * Chaque action : tenant résolu côté serveur (`requireCompanyMember`), droit
 * `ad_campaigns` vérifié (`canUseFeature`), identifiants revérifiés pour le tenant.
 */

import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { canUseFeature, FEATURE_LOCKED_MESSAGE } from "@/lib/licensing/enforce"
import { parseEurosToCents, parseZone } from "@/lib/ad-campaigns/model"
import {
  CampaignsSchemaNotReadyError,
  createCampaign,
  deleteCampaign,
  markCampaignLaunched,
  saveWeekSpend,
} from "@/lib/ad-campaigns/store"

export type CampaignActionResult = { ok: true; id?: number } | { ok: false; error: string }

const NOT_READY = "Le module Campagnes pub est en cours d'installation. Réessayez plus tard."

async function guard() {
  // Écritures réservées aux propriétaires et administrateurs (fiche, reprise du 05/12).
  const ctx = await requireCompanyMember(["OWNER", "ADMIN"])
  if (!(await canUseFeature(ctx.tenant.id, "ad_campaigns"))) return null
  return ctx
}

function toId(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : v
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : null
}

async function safely(run: () => Promise<CampaignActionResult>): Promise<CampaignActionResult> {
  try {
    return await run()
  } catch (err) {
    if (err instanceof CampaignsSchemaNotReadyError) return { ok: false, error: NOT_READY }
    throw err
  }
}

export async function createCampaignAction(input: {
  serviceId: unknown
  margin: unknown
  zone: { mode?: unknown; radiusKm?: unknown; center?: unknown; communes?: unknown }
  photoIds: unknown
  adText: unknown
}): Promise<CampaignActionResult> {
  const ctx = await guard()
  if (!ctx) return { ok: false, error: FEATURE_LOCKED_MESSAGE }
  const serviceId = toId(input?.serviceId)
  if (!serviceId) return { ok: false, error: "Choisissez une prestation." }
  const marginCents = parseEurosToCents(input?.margin)
  if (marginCents == null || marginCents === 0) {
    return { ok: false, error: "Indiquez ce qu'une réservation vous rapporte, en euros." }
  }
  const zone = parseZone(input?.zone ?? {})
  if (!zone) return { ok: false, error: "Indiquez votre zone." }
  const photoIds = Array.isArray(input?.photoIds) ? input.photoIds.map(toId) : []
  if (photoIds.some((id) => id == null)) return { ok: false, error: "Choisissez 3 photos." }

  return safely(async () => {
    const res = await createCampaign(ctx.tenant.id, {
      serviceId,
      marginCents,
      zone,
      photoIds: photoIds as number[],
      adText: typeof input.adText === "string" ? input.adText : "",
    })
    if (res.ok) revalidatePath("/admin/campagnes")
    return res
  })
}

export async function markLaunchedAction(campaignId: unknown): Promise<CampaignActionResult> {
  const ctx = await guard()
  if (!ctx) return { ok: false, error: FEATURE_LOCKED_MESSAGE }
  const id = toId(campaignId)
  if (!id) return { ok: false, error: "Campagne introuvable." }
  return safely(async () => {
    const ok = await markCampaignLaunched(ctx.tenant.id, id)
    if (!ok) return { ok: false, error: "Campagne introuvable." }
    revalidatePath(`/admin/campagnes/${id}`)
    return { ok: true, id }
  })
}

/** `week` absent : semaine en cours ; sinon une semaine déjà commencée (revérifiée côté serveur). */
export async function saveSpendAction(campaignId: unknown, spend: unknown, week?: unknown): Promise<CampaignActionResult> {
  const ctx = await guard()
  if (!ctx) return { ok: false, error: FEATURE_LOCKED_MESSAGE }
  const id = toId(campaignId)
  if (!id) return { ok: false, error: "Campagne introuvable." }
  const cents = parseEurosToCents(spend)
  if (cents == null) return { ok: false, error: "Indiquez un montant en euros (exemple : 70 ou 70,50)." }
  if (week !== undefined && (typeof week !== "number" || !Number.isInteger(week) || week < 1)) {
    return { ok: false, error: "Semaine invalide." }
  }
  return safely(async () => {
    const res = await saveWeekSpend(ctx.tenant.id, id, cents, ctx.tenant.timezone, new Date(), week as number | undefined)
    if (res.ok) revalidatePath(`/admin/campagnes/${id}`)
    return res
  })
}

export async function deleteCampaignAction(campaignId: unknown): Promise<CampaignActionResult> {
  const ctx = await guard()
  if (!ctx) return { ok: false, error: FEATURE_LOCKED_MESSAGE }
  const id = toId(campaignId)
  if (!id) return { ok: false, error: "Campagne introuvable." }
  return safely(async () => {
    const ok = await deleteCampaign(ctx.tenant.id, id)
    if (!ok) return { ok: false, error: "Campagne introuvable." }
    revalidatePath("/admin/campagnes")
    return { ok: true }
  })
}
