/**
 * Helpers PURS de résolution de tenant (aucune dépendance serveur/DB).
 *
 * Ce fichier est importable À LA FOIS par le middleware (runtime edge) et par
 * le code serveur. Il ne contient donc que de la logique de parsing de hostname
 * et de validation de slug — jamais d'accès base de données.
 */

/**
 * Slugs réservés : ne peuvent pas être attribués à une entreprise car ils
 * entrent en conflit avec des sous-domaines techniques ou des routes système.
 */
/**
 * Entreprise par défaut utilisée en aperçu v0 / développement local quand aucun
 * `?tenant=` n'est fourni. C'est l'entreprise « DetailFlow » créée à la migration
 * (celle qui héberge les données historiques). Jamais utilisée en production.
 */
export const DEFAULT_TENANT_SLUG = "detailflow"

export const RESERVED_SLUGS = new Set<string>([
  "www",
  "admin",
  "api",
  "app",
  "dashboard",
  "login",
  "register",
  "auth",
  "support",
  "help",
  "mail",
  "demo",
  "status",
  "static",
  "assets",
  // Réservés supplémentaires propres à la plateforme
  "detailflow",
  "super-admin",
  "superadmin",
  "cdn",
  "blog",
  "docs",
  "billing",
  "account",
])

/** Normalise une saisie en slug : minuscules, sans accents, tirets. */
export function normalizeSlug(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // retire les accents
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-") // tout caractère non alphanumérique -> tiret
    .replace(/^-+|-+$/g, "") // pas de tiret en début/fin
    .replace(/-{2,}/g, "-") // pas de tirets consécutifs
}

/** Vrai si le slug est réservé (interdit). */
export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug)
}

/**
 * Valide un slug d'entreprise. Règles : 3–63 caractères, minuscules,
 * chiffres et tirets uniquement, ne commence/finit pas par un tiret, non réservé.
 */
export function isValidSlug(slug: string): boolean {
  if (slug.length < 3 || slug.length > 63) return false
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return false
  if (isReservedSlug(slug)) return false
  return true
}

/**
 * Normalise un domaine racine pour l'affichage des accès dans le Super Admin :
 * retire le protocole et les slashes superflus, puis garantit le préfixe `www.`
 * (le site public et l'admin vivent sur `https://www.<domaine>`). Le routing
 * multi-tenant se fait ensuite par `?tenant=`, jamais par sous-domaine.
 */
function normalizeRootHost(rootDomain?: string): string {
  let root = (rootDomain || "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "")
  if (!root) return ""
  if (!root.startsWith("www.")) root = `www.${root}`
  return root
}

/**
 * Construit l'URL publique COMPLÈTE d'une entreprise à partir de son slug et du
 * domaine racine. Le routing multi-tenant se fait par `?tenant=` sur le domaine
 * racine (et non par sous-domaine) : on renvoie donc toujours une URL absolue
 * `https://www.<root>/?tenant=<slug>`. En l'absence de domaine racine
 * (aperçu/local), on retombe sur un chemin relatif.
 */
export function tenantPublicUrl(slug: string, rootDomain?: string): string {
  const root = normalizeRootHost(rootDomain)
  if (root) return `https://${root}/?tenant=${slug}`
  return `/?tenant=${slug}`
}

/**
 * Construit l'URL d'administration COMPLÈTE d'une entreprise
 * (`https://www.<root>/admin?tenant=<slug>`). En l'absence de domaine racine
 * (aperçu/local), retombe sur un chemin relatif.
 */
export function tenantAdminUrl(slug: string, rootDomain?: string): string {
  const root = normalizeRootHost(rootDomain)
  if (root) return `https://${root}/admin?tenant=${slug}`
  return `/admin?tenant=${slug}`
}

/**
 * Construit l'URL ABSOLUE d'un chemin arbitraire pour une entreprise, sur le
 * même modèle que `tenantPublicUrl` : `https://www.<root><path>?tenant=<slug>`.
 * Sert aux liens transactionnels des emails (gestion de RDV, nouvelle
 * réservation). En l'absence de domaine racine (aperçu/local), retombe sur un
 * chemin relatif `<path>?tenant=<slug>`.
 */
export function tenantPathUrl(path: string, slug: string, rootDomain?: string): string {
  const p = path.startsWith("/") ? path : `/${path}`
  const sep = p.includes("?") ? "&" : "?"
  const query = `${sep}tenant=${encodeURIComponent(slug)}`
  const root = normalizeRootHost(rootDomain)
  if (root) return `https://${root}${p}${query}`
  return `${p}${query}`
}

/**
 * URL de RÉSERVATION HUMAN-FACING (copiée / ouverte / partagée) :
 * `https://www.<root>/reservation?tenant=<slug>`. Même modèle que
 * `tenantPublicUrl` (le contexte tenant est porté par `?tenant=`, conservé par
 * la navigation publique). `/p/<slug>/reservation` reste réservé à l'embed.
 */
export function tenantReservationUrl(slug: string, rootDomain?: string): string {
  return tenantPathUrl("/reservation", slug, rootDomain)
}

/** Chemin public canonique « joli » d'une entreprise : `/p/<slug>`. */
export function publicPagePath(slug: string): string {
  return `/p/${slug}`
}

/**
 * URL publique ABSOLUE « jolie » d'une entreprise via le chemin `/p/<slug>`
 * (alias de `tenantPublicUrl`, format chemin). En l'absence de domaine racine
 * (aperçu/local), retombe sur le chemin relatif `/p/<slug>`.
 */
export function publicPageUrl(slug: string, rootDomain?: string): string {
  const root = normalizeRootHost(rootDomain)
  const path = publicPagePath(slug)
  return root ? `https://${root}${path}` : path
}

/**
 * Chemin public canonique de RÉSERVATION d'une entreprise : `/p/<slug>/reservation`.
 *
 * C'est le lien à partager par un professionnel qui a DÉJÀ son propre site
 * (Cas A) : il fonctionne immédiatement (le tunnel de réservation n'est pas
 * conditionné à la publication de la page publique standard).
 */
export function publicReservationPath(slug: string): string {
  return `/p/${slug}/reservation`
}

/**
 * URL publique ABSOLUE de réservation (`https://www.<root>/p/<slug>/reservation`).
 * En l'absence de domaine racine (aperçu/local), retombe sur le chemin relatif.
 */
export function publicReservationUrl(slug: string, rootDomain?: string): string {
  const root = normalizeRootHost(rootDomain)
  const path = publicReservationPath(slug)
  return root ? `https://${root}${path}` : path
}

/**
 * Analyse un pathname pour la route publique par chemin `/p/<slug>[/reste]`.
 *
 * PURE (aucun accès réseau/DB) : sert au middleware (edge) et aux tests.
 *  - `/p/mon-garage`            → { slug: "mon-garage", rest: "/" }
 *  - `/p/mon-garage/reservation`→ { slug: "mon-garage", rest: "/reservation" }
 *  - `/p` ou `/p/`              → null (pas de slug)
 *  - slug syntaxiquement invalide (ex. `/p/ADMIN espace`) → null
 *
 * On ne vérifie PAS l'existence du tenant ici (pas de DB en edge) : c'est
 * `getCurrentTenant()` qui tranche côté serveur à partir de l'en-tête posé.
 */
export function parsePublicPagePath(pathname: string): { slug: string; rest: string } | null {
  if (pathname !== "/p" && !pathname.startsWith("/p/")) return null
  const after = pathname.slice("/p".length) // "" | "/" | "/slug" | "/slug/reste"
  const segments = after.split("/").filter(Boolean)
  if (segments.length === 0) return null
  const [slug, ...rest] = segments
  // Exception de ROUTING pour le tenant historique DetailFlow : son slug est
  // volontairement présent dans RESERVED_SLUGS (interdit à la création d'un
  // nouveau tenant), mais l'entreprise existe déjà et doit rester accessible
  // via `/p/detailflow`. On l'accepte donc explicitement ici, sans jamais
  // relâcher la validation pour les autres slugs réservés.
  const isLegacyDefaultTenant = slug === DEFAULT_TENANT_SLUG
  if (!isLegacyDefaultTenant && !isValidSlug(slug)) return null
  return { slug, rest: rest.length ? `/${rest.join("/")}` : "/" }
}

/**
 * L108 — Lien de réservation (tunnel fermé) `/r/<slug>[/paiement/…]`.
 * Analyse PURE du chemin (edge) : même validation de slug que `/p/<slug>`.
 * Aucune réécriture : la route vit dans `app/r/[slug]`.
 */
export function parseBookingLinkPath(pathname: string): { slug: string } | null {
  if (!pathname.startsWith("/r/")) return null
  const slug = pathname.slice("/r/".length).split("/")[0]
  if (!slug) return null
  if (slug !== DEFAULT_TENANT_SLUG && !isValidSlug(slug)) return null
  return { slug }
}

/**
 * Tenant posé dans `x-tenant-slug` pour `/r/<slug>`. Sur le domaine d'un detailer
 * (sous-domaine ou domaine personnalisé), l'hôte fait foi : la page compare ensuite
 * ce tenant au slug du chemin et répond 404 s'ils diffèrent. Ailleurs, le chemin
 * fait foi (`?tenant=` est ignoré).
 */
export function bookingLinkRequestSlug(pathSlug: string, host: HostResolution): string {
  return host.kind === "tenant" ? host.slug : pathSlug
}

/**
 * Slug du lien `/r/<slug>` d'où vient un appel (suivi des visites sur le domaine
 * racine, où `/api/track` n'a ni hôte ni `?tenant=`). Même hôte exigé.
 */
export function bookingLinkRefererSlug(referer: string | null, host: string | null): string | null {
  if (!referer || !host) return null
  try {
    const url = new URL(referer)
    return url.host === host ? (parseBookingLinkPath(url.pathname)?.slug ?? null) : null
  } catch {
    return null
  }
}

/** Chemin du lien de réservation d'une entreprise. */
export function bookingLinkPath(slug: string): string {
  return `/r/${encodeURIComponent(slug)}`
}

/**
 * URL ABSOLUE du lien de réservation : domaine personnalisé connecté prioritaire,
 * sinon `https://www.<racine>/r/<slug>` (jamais `?tenant=`). Chemin relatif sans racine.
 */
export function bookingLinkUrl(slug: string, rootDomain?: string): string {
  const path = bookingLinkPath(slug)
  const origin = tenantCanonicalOrigin(slug)
  if (origin) return `${origin}${path}`
  const root = normalizeRootHost(rootDomain)
  return root ? `https://${root}${path}` : path
}

/**
 * Domaines personnalisés VÉRIFIÉS, mappés explicitement vers le slug du tenant.
 *
 * Table FERMÉE et exhaustive : seuls les domaines listés ici sont reconnus
 * comme appartenant à un tenant. Tout autre domaine inconnu reste traité comme
 * la racine (vitrine DetailFlow), exactement comme avant. Ce mapping est donc
 * strictement additif et ne peut jamais rediriger un domaine vers le mauvais
 * tenant.
 *
 * Convention de clé : hostname en minuscules, SANS `www.` ni port. Le préfixe
 * `www.` est retiré avant la correspondance, ce qui couvre à la fois l'apex
 * (`spiritacs.com`) et le sous-domaine `www` (`www.spiritacs.com`).
 */
export const CUSTOM_DOMAIN_TENANTS: Record<string, string> = {
  "spiritacs.com": "spirit-acs",
  "cleanyzer.fr": "cleanyzer",
}

/**
 * Résout le slug de tenant associé à un domaine personnalisé, ou `null` si le
 * domaine n'est pas un domaine personnalisé connu. Fonction PURE.
 */
export function resolveCustomDomainSlug(cleanHost: string): string | null {
  const apex = cleanHost.startsWith("www.") ? cleanHost.slice(4) : cleanHost
  return CUSTOM_DOMAIN_TENANTS[apex] ?? null
}

/**
 * Hôte public CANONIQUE (forme `www.` retenue) d'un tenant dont le domaine
 * personnalisé est réellement connecté et vérifié, indexé par slug.
 *
 * UNIQUE SOURCE DE VÉRITÉ du domaine public d'un tenant, consommée par :
 *   - la bascule SEO (canonical, og:url, image OG, JSON-LD, sitemap) ;
 *   - l'origine des liens PUBLICS transactionnels (emails client).
 *
 * Un slug absent de cette table → `null` → comportement historique inchangé
 * (URL DetailFlow avec `?tenant=<slug>`). N'affecte donc aucun autre tenant.
 */
export const TENANT_CANONICAL_HOST: Record<string, string> = {
  "spirit-acs": "www.spiritacs.com",
  cleanyzer: "www.cleanyzer.fr",
}

/** Hôte canonique (`www.spiritacs.com`) d'un tenant, ou `null`. Fonction PURE. */
export function tenantCanonicalHost(slug: string): string | null {
  return TENANT_CANONICAL_HOST[slug] ?? null
}

/**
 * Tenants dont le site personnalisé est servi ET lié sous `/p/<slug>` sur le
 * domaine DetailFlow, tant qu'aucun domaine personnalisé n'est connecté.
 * Leur canonique, leur sitemap et leurs liens internes utilisent alors cette
 * forme (`https://www.detailflow.fr/p/<slug>/…`) au lieu de `?tenant=<slug>` :
 * une seule URL par page, identique aux liens réellement suivis.
 *
 * Table FERMÉE : un tenant absent garde exactement la forme `?tenant=`.
 * Dès qu'un domaine est ajouté dans `TENANT_CANONICAL_HOST`, il est prioritaire.
 */
export const TENANT_PATH_CANONICAL: ReadonlySet<string> = new Set<string>()

/**
 * Préfixe canonique `/p/<slug>` d'un tenant (voir `TENANT_PATH_CANONICAL`), ou
 * `null` (domaine connecté, ou tenant hors table). Fonction PURE.
 */
export function tenantCanonicalPathPrefix(slug: string): string | null {
  if (tenantCanonicalHost(slug)) return null
  return TENANT_PATH_CANONICAL.has(slug) ? publicPagePath(slug) : null
}

/**
 * Slug du tenant de chaque site sur mesure (clé de `customSiteMetaRegistry`).
 * Table FERMÉE : le middleware (edge, sans DB) ne connaît pas `customSiteKey`.
 * Un test impose qu'elle couvre exactement les clés enregistrées.
 */
export const CUSTOM_SITE_TENANT_SLUGS: Readonly<Record<string, string>> = Object.freeze({
  "spirit-acs": "spirit-acs",
  rozan: "rozancleaningservice",
  cleanyzer: "cleanyzer",
})

const PATH_REWRITE_KEPT_SLUGS: ReadonlySet<string> = new Set([
  ...Object.values(CUSTOM_SITE_TENANT_SLUGS),
  ...Object.keys(TENANT_CANONICAL_HOST),
  ...TENANT_PATH_CANONICAL,
])

/**
 * Cible de redirection d'un `/p/<slug>[/reste]` de site STANDARD vers
 * `/<reste>?…&tenant=<slug>` : les liens publics lisent `?tenant=` dans l'URL
 * du navigateur, absent sous `/p/` (→ « Réserver » en 404). `null` = garder la
 * réécriture historique : embed, sites sur mesure, domaines personnalisés,
 * reste lui-même en `/p/…` (jamais de boucle). Paramètres conservés ; `tenant`
 * est toujours celui du chemin. Fonction PURE.
 */
export function publicPagePathRedirect(pathname: string, searchParams: URLSearchParams): string | null {
  const parsed = parsePublicPagePath(pathname)
  if (!parsed) return null
  if (searchParams.get("embed") === "1") return null
  if (PATH_REWRITE_KEPT_SLUGS.has(parsed.slug)) return null
  if (parsePublicPagePath(parsed.rest)) return null
  const params = new URLSearchParams(searchParams)
  params.set("tenant", parsed.slug)
  return `${parsed.rest}?${params.toString()}`
}

/**
 * Slugs dont l'ancien chemin `/p/<slug>[/reste]` redirige (308) vers leur
 * domaine personnalisé. Table FERMÉE : Spirit garde sa réécriture `/p/spirit-acs`.
 */
const PATH_TO_DOMAIN_REDIRECT: ReadonlySet<string> = new Set(["cleanyzer"])

/**
 * Cible ABSOLUE de redirection `/p/<slug>[/reste]` → `https://<domaine>/<reste>`
 * pour un slug de `PATH_TO_DOMAIN_REDIRECT`. `null` = aucune redirection :
 * Preview (le site reste testable sous `/p/`), embed, slug hors table, domaine
 * absent, ou reste lui-même en `/p/…` (jamais de boucle). Paramètres conservés.
 * Fonction PURE.
 */
export function publicPageDomainRedirect(
  pathname: string,
  searchParams: URLSearchParams,
  kind: HostResolution["kind"],
): string | null {
  if (kind === "preview") return null
  const parsed = parsePublicPagePath(pathname)
  if (!parsed || !PATH_TO_DOMAIN_REDIRECT.has(parsed.slug)) return null
  if (searchParams.get("embed") === "1") return null
  if (parsePublicPagePath(parsed.rest)) return null
  const origin = tenantCanonicalOrigin(parsed.slug)
  if (!origin) return null
  const query = searchParams.toString()
  return `${origin}${parsed.rest}${query ? `?${query}` : ""}`
}

/** Origine canonique absolue (`https://www.spiritacs.com`) d'un tenant, ou `null`. */
export function tenantCanonicalOrigin(slug: string): string | null {
  const host = tenantCanonicalHost(slug)
  return host ? `https://${host}` : null
}

/**
 * URL ABSOLUE d'un chemin PUBLIC (côté client) pour un tenant.
 *
 * - Tenant à domaine personnalisé connecté → `https://<domaine>{path}`, SANS
 *   `?tenant=` : le hostname suffit à résoudre le tenant (voir `resolveHost`).
 * - Sinon → comportement historique via `tenantPathUrl` (racine + `?tenant=`).
 *
 * RÉSERVÉ AUX LIENS PUBLICS (demande/devis, gestion de réservation, ajout de
 * photos, liens client). NE PAS utiliser pour l'espace `/admin`, qui reste servi
 * sur le domaine racine (session/cookies inchangés).
 */
export function tenantPublicPathUrl(path: string, slug: string, rootDomain?: string): string {
  const origin = tenantCanonicalOrigin(slug)
  if (origin) {
    const p = path.startsWith("/") ? path : `/${path}`
    return `${origin}${p}`
  }
  return tenantPathUrl(path, slug, rootDomain)
}

/**
 * Origine officielle du site marketing DetailFlow. Sert de repli lorsque
 * `NEXT_PUBLIC_ROOT_DOMAIN` n'est pas configuré (aperçu/local).
 */
export const DETAILFLOW_MARKETING_ORIGIN = "https://www.detailflow.fr"

/**
 * Origine ABSOLUE du site marketing DetailFlow (`https://www.<root>`), calculée
 * depuis le domaine racine. Repli sur l'origine officielle si le domaine racine
 * n'est pas fourni. Fonction PURE (importable en edge/middleware).
 */
export function marketingOrigin(rootDomain?: string): string {
  const root = (rootDomain || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .replace(/^www\./, "")
  if (!root) return DETAILFLOW_MARKETING_ORIGIN
  return `https://www.${root}`
}

/* ------------------------------------------------------------------------- */
/*  L78 — Adresse officielle sur sous-domaine (interrupteur TENANT_SUBDOMAIN_URLS). */
/* ------------------------------------------------------------------------- */

/**
 * Vrai seulement si `TENANT_SUBDOMAIN_URLS` vaut exactement « 1 » (décision D1).
 * Absente (et côté navigateur, où elle n'existe pas) → comportement historique.
 */
export function tenantSubdomainUrlsEnabled(flag: string | undefined = readSubdomainFlag()): boolean {
  return (flag ?? "").trim() === "1"
}

function readSubdomainFlag(): string | undefined {
  return process.env.TENANT_SUBDOMAIN_URLS
}

/** Domaine racine nu (« detailflow.fr »), sans protocole, `www.` ni slash. Repli : domaine officiel. */
export function platformRootHost(rootDomain?: string): string {
  const root = (rootDomain || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "")
    .replace(/^www\./, "")
  return root || new URL(DETAILFLOW_MARKETING_ORIGIN).hostname.replace(/^www\./, "")
}

/** Vrai si `host` est le domaine racine DetailFlow (apex ou `www.`). Fonction PURE. */
export function isPlatformRootHost(host: string | null | undefined, rootDomain?: string): boolean {
  if (!rootDomain?.trim()) return false
  const clean = (host || "").split(":")[0].toLowerCase().trim()
  const root = platformRootHost(rootDomain)
  return clean === root || clean === `www.${root}`
}

/** Sous-domaine officiel `{slug}.{racine}`, ou null pour un slug invalide ou réservé (dont « detailflow »). */
export function tenantSubdomainHost(slug: string, rootDomain?: string): string | null {
  if (!isValidSlug(slug)) return null
  return `${slug}.${platformRootHost(rootDomain)}`
}

/**
 * Hôte OFFICIEL d'un tenant (canonical, sitemap, liens partagés) :
 *  1. domaine personnalisé de la table fermée (Cleanyzer, Spirit ACS) — inchangé ;
 *  2. sinon, interrupteur actif → `{slug}.{racine}` ;
 *  3. sinon → null (forme historique `?tenant=`).
 */
export function tenantOfficialHost(
  slug: string,
  opts: { subdomainUrls?: boolean; rootDomain?: string } = {},
): string | null {
  const custom = tenantCanonicalHost(slug)
  if (custom) return custom
  const enabled = opts.subdomainUrls ?? tenantSubdomainUrlsEnabled()
  if (!enabled) return null
  return tenantSubdomainHost(slug, opts.rootDomain ?? readRootDomain())
}

function readRootDomain(): string | undefined {
  return process.env.NEXT_PUBLIC_ROOT_DOMAIN
}

/** Origine officielle absolue (`https://garage.detailflow.fr`) d'un tenant, ou null. */
export function tenantOfficialOrigin(slug: string, opts: { subdomainUrls?: boolean; rootDomain?: string } = {}): string | null {
  const host = tenantOfficialHost(slug, opts)
  return host ? `https://${host}` : null
}

/**
 * Slug d'un hôte `{slug}.{racine}` quand l'interrupteur est actif, sinon null.
 * Le slug est validé (jamais un hôte recopié tel quel). Fonction PURE.
 */
export function subdomainSlugForHost(
  host: string | null | undefined,
  opts: { subdomainUrls?: boolean; rootDomain?: string } = {},
): string | null {
  if (!(opts.subdomainUrls ?? tenantSubdomainUrlsEnabled())) return null
  const rootDomain = opts.rootDomain ?? readRootDomain()
  const clean = (host || "").split(":")[0].toLowerCase().trim()
  const root = platformRootHost(rootDomain)
  if (!clean.endsWith(`.${root}`)) return null
  const label = clean.slice(0, -(root.length + 1))
  if (label.includes(".") || !isValidSlug(label) || tenantCanonicalHost(label)) return null
  return label
}

/** Premier segment des pages INDEXABLES (décision D3) : LISTE BLANCHE, tout segment inconnu n'est jamais redirigé. */
const INDEXABLE_SECTIONS = new Set(["prestations", "avis", "contact", "formules", "mentions-legales", "blog", "detailing"])
const INDEXABLE_NESTED = new Set(["prestations", "blog", "detailing"])
/**
 * Pages locales `/[localSlug]` existantes (Rozan, Cleanyzer, Spirit ACS). Recopiées ici pour ne pas charger
 * le contenu des sites dans le middleware ; `tests/l78-redirections.test.ts` vérifie qu'elles restent synchronisées.
 */
export const INDEXABLE_LOCAL_SLUGS: ReadonlySet<string> = new Set([
  "nettoyage-canape-geneve",
  "nettoyage-canape-gex",
  "nettoyage-auto-geneve",
  "zone-intervention-annecy",
  "zone-intervention",
])
const NON_INDEXABLE_SEGMENTS = new Set([
  "reservation",
  "demande",
  "devis",
  "rdv",
  "compte",
  "admin",
  "api",
  "book",
  "embed",
  "p",
  "paiement",
  "marketing",
  "super-admin",
  "demarrer",
  "abonnement-entretien",
  "abonnements",
  "mockups",
  "rozan-preview",
  "cleanyzer-preview",
  "cgv",
  "conditions",
  "confidentialite",
])

/** Vrai si `pathname` est une page publique indexable (D3). Tout le reste n'est jamais redirigé. */
export function isIndexablePublicPath(pathname: string): boolean {
  if (pathname === "/" || pathname === "") return true
  const segments = pathname.split("/").filter(Boolean)
  if (segments.length === 0) return true
  if (segments.some((s) => !/^[a-z0-9][a-z0-9-]*$/.test(s))) return false
  const [first] = segments
  if (NON_INDEXABLE_SEGMENTS.has(first)) return false
  if (segments.length === 1) return INDEXABLE_SECTIONS.has(first) || INDEXABLE_LOCAL_SLUGS.has(first)
  if (segments.length === 2) return INDEXABLE_NESTED.has(first)
  return false
}

/** L78 : page servie dans le widget de réservation (`?embed=1`) → jamais indexée (en-tête X-Robots-Tag). */
export function isWidgetRequest(searchParams: URLSearchParams): boolean {
  return searchParams.get("embed") === "1"
}

export const WIDGET_ROBOTS_HEADER = "noindex, nofollow"

/** Vrai si la requête porte un cookie de session Better Auth (visiteur connecté → jamais de redirection). */
export function hasSessionCookie(cookieNames: Iterable<string>): boolean {
  for (const name of cookieNames) if (name.endsWith("better-auth.session_token")) return true
  return false
}

/**
 * Cible ABSOLUE de la redirection 308 vers le sous-domaine officiel (D1, D3), ou null.
 * Sources : `www.<racine>/…?tenant=<slug>` et `www.<racine>/p/<slug>/…`, même chemin, paramètres
 * conservés sauf `tenant`. Jamais : interrupteur inactif, méthode autre que GET/HEAD, visiteur connecté,
 * widget (`embed=1`), hôte autre que la racine (donc jamais de boucle), domaine personnalisé
 * (règles existantes), slug invalide ou réservé, page non indexable. Fonction PURE.
 */
export function tenantSubdomainRedirect(input: {
  enabled: boolean
  method: string
  host: string | null | undefined
  rootDomain: string | undefined
  pathname: string
  searchParams: URLSearchParams
  signedIn: boolean
}): string | null {
  if (!input.enabled || input.signedIn) return null
  if (input.method !== "GET" && input.method !== "HEAD") return null
  if (!isPlatformRootHost(input.host, input.rootDomain)) return null
  if (input.searchParams.get("embed") === "1") return null

  let slug: string
  let rest: string
  const parsed = parsePublicPagePath(input.pathname)
  if (parsed) {
    if (parsePublicPagePath(parsed.rest)) return null
    slug = parsed.slug
    rest = parsed.rest
  } else {
    const q = (input.searchParams.get("tenant") || "").toLowerCase().trim()
    if (!q) return null
    slug = q
    rest = input.pathname || "/"
  }
  if (tenantCanonicalHost(slug)) return null
  if (!isIndexablePublicPath(rest)) return null
  const host = tenantSubdomainHost(slug, input.rootDomain)
  if (!host) return null
  const params = new URLSearchParams(input.searchParams)
  params.delete("tenant")
  const qs = params.toString()
  return `https://${host}${rest}${qs ? `?${qs}` : ""}`
}

export type HostResolution =
  | { kind: "root" } // domaine principal DetailFlow (vitrine)
  | { kind: "tenant"; slug: string } // sous-domaine d'une entreprise
  | { kind: "preview"; slug: string | null } // aperçu v0 / vercel preview / local

/**
 * Détermine le contexte à partir du hostname entrant.
 *
 * @param host  hostname brut (peut inclure le port), ex. "elite.detailflow.fr"
 * @param rootDomain  domaine racine, ex. "detailflow.fr" (NEXT_PUBLIC_ROOT_DOMAIN)
 * @param queryTenant  valeur éventuelle de ?tenant= (dev/preview uniquement)
 */
export function resolveHost(
  host: string | null | undefined,
  rootDomain: string | undefined,
  queryTenant?: string | null,
): HostResolution {
  const cleanHost = (host || "").split(":")[0].toLowerCase().trim()

  // Environnements sans vrais sous-domaines : local + aperçus.
  const isPreviewHost =
    !cleanHost ||
    cleanHost === "localhost" ||
    cleanHost === "127.0.0.1" ||
    cleanHost.endsWith(".localhost") ||
    cleanHost.endsWith(".vercel.run") ||
    cleanHost.endsWith(".vusercontent.net") ||
    cleanHost.endsWith(".vercel.app")

  // Support de {slug}.localhost:3000 en développement local.
  if (cleanHost.endsWith(".localhost")) {
    const sub = cleanHost.slice(0, -".localhost".length)
    if (sub && sub !== "www") return { kind: "tenant", slug: sub }
  }

  if (isPreviewHost) {
    // En aperçu/dev, le tenant est choisi via ?tenant=. Sinon null (→ défaut).
    const q = (queryTenant || "").toLowerCase().trim()
    return { kind: "preview", slug: q ? q : null }
  }

  // Domaine personnalisé vérifié (table fermée) : mappe explicitement vers son
  // tenant, avant même la logique du domaine racine. `www.` est ignoré, donc
  // l'apex et le sous-domaine `www` renvoient le même tenant. Un domaine absent
  // de la table poursuit vers la logique racine/sous-domaine habituelle.
  const customSlug = resolveCustomDomainSlug(cleanHost)
  if (customSlug) return { kind: "tenant", slug: customSlug }

  const root = (rootDomain || "").toLowerCase().trim()
  if (!root) {
    // Pas de domaine racine configuré : on considère la racine par défaut.
    return { kind: "root" }
  }

  if (cleanHost === root || cleanHost === `www.${root}`) {
    // Sur le domaine racine, ?tenant=<slug> sélectionne EXPLICITEMENT la vitrine
    // d'une entreprise. Cela rend fonctionnelles les URLs publiques du type
    // https://detailflow.fr/?tenant=slug (et conserve le tenant sur toute la
    // navigation, via withTenant). Sans ?tenant=, c'est la vitrine DetailFlow.
    const q = (queryTenant || "").toLowerCase().trim()
    if (q) return { kind: "tenant", slug: q }
    return { kind: "root" }
  }

  if (cleanHost.endsWith(`.${root}`)) {
    const sub = cleanHost.slice(0, -(root.length + 1))
    // Un sous-domaine multi-niveaux (a.b.detailflow.fr) : on prend le 1er label.
    const label = sub.split(".")[0]
    if (label && label !== "www") return { kind: "tenant", slug: label }
    return { kind: "root" }
  }

  // Domaine totalement inconnu (ni racine ni sous-domaine) : traité comme racine
  // par défaut faute de mieux ; la résolution DB renverra 404 si nécessaire.
  return { kind: "root" }
}
