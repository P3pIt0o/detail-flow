/**
 * L90 — droit d'accès aux campagnes (règle PURE).
 *
 * Différence volontaire avec `canUseFeature` : un compte ancien sans offre
 * (licensePlan NULL, « LEGACY ») n'obtient PAS les campagnes. La fiche les réserve
 * à Performance (BUSINESS) et Équipe (ENTERPRISE), FOUNDER dérivé. La règle LEGACY
 * « aucun changement de comportement » protège l'existant ; une fonction nouvelle
 * d'envoi de masse (et de crédits SMS) reste donc fermée sans plan explicite.
 */
import { resolveFeature, type LicenseContext } from "@/lib/licensing/resolver"
import type { CampaignFeature } from "./engine"

export function campaignFeatureAllowed(ctx: LicenseContext | null, key: CampaignFeature, now: Date): boolean {
  if (!ctx || ctx.plan == null) return false
  return resolveFeature(ctx, key, now)
}
