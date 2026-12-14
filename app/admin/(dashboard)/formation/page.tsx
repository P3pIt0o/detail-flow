import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { customDomainHost, customDomainsEnabled } from "@/lib/custom-domains/shared"
import { marketingOrigin, resolveHost } from "@/lib/tenant-shared"

/**
 * L175 — « Plus › Formation » : la formation est publique, sur l'hôte de la plateforme. Cette page ne lit
 * aucune donnée ; depuis l'hôte d'une entreprise, elle renvoie vers detailflow.fr.
 */
export default async function FormationRedirect() {
  const host = (await headers()).get("host")
  const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN
  const tenantHost = resolveHost(host, root, null).kind === "tenant" || (customDomainsEnabled() && customDomainHost(host, root) !== null)
  // La session n'est pas partagée avec le domaine public : on passe par la connexion (déjà connecté → formation).
  redirect(tenantHost ? `${marketingOrigin(root)}/formation/connexion` : "/formation")
}
