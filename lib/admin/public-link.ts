/**
 * Résolution du MEILLEUR LIEN PUBLIC RÉEL d'une entreprise — logique PURE.
 *
 * Ce module décide, CÔTÉ SERVEUR, quelle URL propre partager au professionnel
 * quand il clique « Copier mon lien ». Il ne reconstruit JAMAIS d'URL technique
 * côté client et n'expose jamais `?tenant=...`, `localhost`, une preview, ou une
 * route d'administration. Il réutilise les résolveurs existants (`tenant-shared`).
 *
 * Priorité (dans l'ordre) :
 *  1. Adresse officielle : domaine personnalisé vérifié, ou sous-domaine si `TENANT_SUBDOMAIN_URLS=1` (L78, `tenantOfficialOrigin`).
 *  2. / 3. À défaut, l'URL PUBLIQUE CANONIQUE « jolie » selon le parcours :
 *     - booking_only → lien de réservation `/r/<slug>` (L108) ;
 *     - sinon (page publique, site custom sans domaine, legacy) →
 *       `/?tenant=<slug>` (même URL que le Super Admin, `tenantPublicUrl`).
 *
 * Un tenant suspendu/archivé n'est pas
 * joignable → `null` (le shell affiche alors un état neutre, aucune URL).
 */

import { bookingLinkUrl, tenantOfficialOrigin, tenantPublicUrl } from "@/lib/tenant-shared"
import type { OnboardingIntentValue } from "@/lib/onboarding/intent"

export type PublicLinkKind = "custom_domain" | "public_page" | "reservation"

export type ResolvedPublicLink = {
  /** URL publique absolue et propre (jamais de `?tenant=`, jamais technique). */
  url: string
  /** Nature du lien résolu (pour l'affichage / la microcopie). */
  kind: PublicLinkKind
}

export function resolvePublicLink(opts: {
  slug: string
  intent: OnboardingIntentValue | null
  customSiteKey: string | null
  status: string
  /** Domaine racine (`NEXT_PUBLIC_ROOT_DOMAIN`) — requis pour une URL absolue. */
  rootDomain?: string
}): ResolvedPublicLink | null {
  // Non joignable publiquement : on ne propose aucun lien plutôt qu'un faux.
  if (opts.status === "SUSPENDED" || opts.status === "ARCHIVED") return null

  // 1. Domaine personnalisé réellement connecté et vérifié.
  const canonical = tenantOfficialOrigin(opts.slug, { rootDomain: opts.rootDomain })
  if (canonical) return { url: canonical, kind: "custom_domain" }

  // 2. Parcours « réservation seule » : le lien utile est la prise de RDV
  // (L108 : le tunnel fermé `/r/<slug>`, comme « Ma réservation »).
  if (opts.intent === "booking_only") {
    const url = bookingLinkUrl(opts.slug, opts.rootDomain)
    return url.startsWith("https://") ? { url, kind: "reservation" } : null
  }

  // 3. Page publique / site custom sans domaine / legacy → même URL que le
  // Super Admin (`/?tenant=<slug>`) : la navigation interne du site standard
  // conserve le tenant via `?tenant=`, ce que `/p/<slug>` ne garantit pas.
  const url = tenantPublicUrl(opts.slug, opts.rootDomain)
  return url.startsWith("https://") ? { url, kind: "public_page" } : null
}

/**
 * SOURCE DE VÉRITÉ des URLs HUMAN-FACING (copier / ouvrir / partager) de
 * l'Admin. Domaine personnalisé connecté prioritaire ; sinon `?tenant=`.
 * Ne jamais renvoyer `/p/<slug>` (réservé à l'embed / l'aperçu interne).
 */
export function humanSiteUrl(slug: string, rootDomain?: string): string {
  return tenantOfficialOrigin(slug, { rootDomain }) ?? tenantPublicUrl(slug, rootDomain)
}

/**
 * L108 : lien de réservation partagé par l'admin = tunnel fermé `/r/<slug>`
 * (domaine personnalisé prioritaire). Spirit ACS / Rozan y sont renvoyés vers
 * leur page de réservation actuelle par la route elle-même.
 */
export function humanReservationUrl(slug: string, rootDomain?: string): string {
  return bookingLinkUrl(slug, rootDomain)
}
