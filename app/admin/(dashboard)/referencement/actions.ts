"use server"

import { revalidatePath } from "next/cache"
import { requireCompanyMember } from "@/lib/admin"
import { canManageSeo, validateSeoSettings } from "@/lib/seo/settings"
import { saveSeoSettings } from "@/lib/seo/settings.server"

export type SeoActionResult = { ok: true } | { ok: false; error: string }

/**
 * Enregistre les réglages « Référencement » du tenant de la SESSION (jamais d'un companyId reçu).
 * Propriétaire et administrateurs uniquement ; saisie validée côté serveur.
 */
export async function saveSeoSettingsAction(raw: {
  homeTitle?: unknown
  homeDescription?: unknown
  googleSiteVerification?: unknown
  googleBusinessUrl?: unknown
}): Promise<SeoActionResult> {
  const { tenant, role, isSuperAdmin } = await requireCompanyMember()
  if (!canManageSeo(role, isSuperAdmin)) {
    return { ok: false, error: "Seuls le propriétaire et les administrateurs peuvent modifier le référencement." }
  }
  const v = validateSeoSettings(raw)
  if (!v.ok) return { ok: false, error: v.error }
  try {
    await saveSeoSettings(tenant.id, v.value)
  } catch {
    return { ok: false, error: "Enregistrement impossible pour le moment, réessayez plus tard." }
  }
  revalidatePath("/admin/referencement")
  revalidatePath("/", "layout")
  return { ok: true }
}
