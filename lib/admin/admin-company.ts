import "server-only"
import type { Role } from "@/lib/admin"

/**
 * Identifiant de l'entreprise courante pour le code EXCLUSIVEMENT admin :
 * exige session + appartenance au tenant (ou super-admin) via
 * requireCompanyMember, au lieu de la seule résolution du tenant demandé
 * (requireCompanyId), réservée aux chemins publics.
 *
 * L93 : sans `roles`, gérants (OWNER/ADMIN) seulement — refus par défaut du Collaborateur.
 *
 * Import dynamique : évite de charger la configuration d'authentification au
 * simple import des modules de requêtes admin (tests qui passent companyId).
 */
export async function requireAdminCompanyId(roles?: readonly Role[]): Promise<number> {
  const { requireCompanyMember } = await import("@/lib/admin")
  const { tenant } = await requireCompanyMember(roles)
  return tenant.id
}
