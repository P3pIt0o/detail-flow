import "server-only"

/**
 * L137 — enregistrement d'un mode, avec les contrôles EXISTANTS des demandes
 * d'avis (formule, lien d'avis, envoi disponible). Volontairement hors de tout
 * fichier « use server » : `companyId` vient de l'action appelante (session).
 */
import { getLotDSettings } from "@/lib/notifications/settings-store"
import { saveReviewRequestAction } from "@/app/admin/(dashboard)/parametres/notifications-actions"
import type { AutomationKey, AutomationMode } from "./settings"
import { saveMode } from "./settings-store"

export async function applyMode(companyId: number, key: AutomationKey, mode: AutomationMode): Promise<{ ok: boolean; error?: string }> {
  if (key === "reviews") {
    const current = await getLotDSettings(companyId)
    const r = await saveReviewRequestAction({
      enabled: mode === "auto",
      offsetHours: current.reviewRequestOffsetHours,
      link: current.reviewRequestLink,
    })
    if (!r.ok) return { ok: false, error: r.error ?? "Activation impossible." }
  }
  return (await saveMode(companyId, key, mode)).ok ? { ok: true } : { ok: false, error: "Choix invalide." }
}
