/**
 * L89 — accès au CRM prospects, calculé côté serveur.
 * `read_only` : droit perdu (retour à Essentiel) mais des prospects existent : consultation seule, rien n'est supprimé.
 * Les écritures restent refusées par `guard()` dans les actions.
 */
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { leads } from "@/lib/db/schema"
import { canUseFeature } from "@/lib/licensing/enforce"
import { isMissingRelationError } from "@/lib/leads/server"

export type LeadsAccess = "full" | "read_only" | "locked"

export const LEADS_READ_ONLY_MESSAGE =
  "Votre abonnement DetailFlow n'est plus actif : vos prospects restent consultables, sans modification. Rien n'a été supprimé."

export async function getLeadsAccess(companyId: number): Promise<LeadsAccess> {
  if (await canUseFeature(companyId, "leads_crm")) return "full"
  try {
    const [row] = await db.select({ id: leads.id }).from(leads).where(eq(leads.companyId, companyId)).limit(1)
    return row ? "read_only" : "locked"
  } catch (error) {
    // Tables CRM pas encore créées : rien à consulter.
    if (isMissingRelationError(error)) return "locked"
    throw error
  }
}
