import "server-only"
import { notFound } from "next/navigation"
import { getSession } from "@/lib/admin"
import { getPartnerAccess, hasCompanyOrSuperAdmin, type PartnerAccess } from "@/lib/shop/partner"

/**
 * L172 — garde de l'espace partenaire, vérifiée à chaque requête.
 * Sans session : null (formulaire de connexion). Connecté sans accès, membre
 * d'une entreprise ou super-admin : 404.
 */
export async function requirePartner(): Promise<(PartnerAccess & { userId: string }) | null> {
  const session = await getSession()
  if (!session?.user) return null
  const access = await getPartnerAccess(session.user.id)
  if (!access || (await hasCompanyOrSuperAdmin(session.user.id))) notFound()
  return { ...access, userId: session.user.id }
}
