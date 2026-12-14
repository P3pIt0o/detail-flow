import { NextResponse, type NextRequest } from "next/server"
import {
  DEFAULT_TENANT_SLUG,
  bookingLinkRefererSlug,
  bookingLinkRequestSlug,
  hasSessionCookie,
  isWidgetRequest,
  marketingOrigin,
  parseBookingLinkPath,
  parsePublicPagePath,
  publicPageDomainRedirect,
  publicPagePathRedirect,
  resolveHost,
  tenantSubdomainRedirect,
  tenantSubdomainUrlsEnabled,
  WIDGET_ROBOTS_HEADER,
} from "@/lib/tenant-shared"
import {
  CUSTOM_DOMAIN_KIND,
  customDomainHost,
  customDomainRedirect,
  customDomainsEnabled,
} from "@/lib/custom-domains/shared"

/**
 * Routage multi-tenant par hostname.
 *
 * - detailflow.fr / www.detailflow.fr  → vitrine SaaS (réécrit vers /marketing)
 * - {slug}.detailflow.fr               → site + admin de l'entreprise {slug}
 * - aperçu v0 / local                  → tenant via ?tenant=, sinon défaut
 *
 * Le middleware NE fait AUCUN accès base de données (runtime edge). Il se
 * contente de calculer le slug et de le transmettre via des en-têtes de requête.
 * La résolution réelle (lecture DB, vérif du statut) a lieu dans
 * `getCurrentTenant()` côté serveur (runtime Node), qui lit ces en-têtes.
 */
export function middleware(req: NextRequest) {
  const host = req.headers.get("host")
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN
  const queryTenant = req.nextUrl.searchParams.get("tenant")
  const res = resolveHost(host, rootDomain, queryTenant)

  const path = req.nextUrl.pathname

  // ── L92 : DOMAINE PERSONNALISÉ D'UN PRO ──────────────────────────────────
  // Interrupteur CUSTOM_DOMAINS_ENABLED coupé (défaut) : bloc ignoré, aucun
  // changement. Allumé : un hôte inconnu (ni DetailFlow, ni Preview, ni la table
  // fermée Cleanyzer/Spirit) est marqué « custom-domain » SANS slug ; le serveur
  // le résout UNIQUEMENT via la table des domaines vérifiés (404 sinon).
  // `?tenant=` est ignoré ; admin, inscription, marketing, /book et /p
  // renvoient vers detailflow.fr.
  const customHost = customDomainsEnabled() ? customDomainHost(host, rootDomain) : null

  // L172 : l'espace partenaire est une page DetailFlow, jamais servie sous le domaine d'un pro.
  const isPartnerSpace = path === "/partenaire" || path.startsWith("/partenaire/")
  if (isPartnerSpace && (customHost || res.kind === "tenant")) {
    // Sans `tenant` : gardé sur le domaine racine, il relancerait la redirection en boucle.
    const target = new URL(`${marketingOrigin(rootDomain)}${path}${req.nextUrl.search}`)
    target.searchParams.delete("tenant")
    return NextResponse.redirect(target, 307)
  }

  if (customHost) {
    const target = customDomainRedirect(path, req.nextUrl.searchParams, rootDomain)
    if (target) return NextResponse.redirect(target, 307)
    const ch = new Headers(req.headers)
    ch.set("x-tenant-kind", CUSTOM_DOMAIN_KIND)
    ch.set("x-tenant-slug", "")
    return NextResponse.next({ request: { headers: ch } })
  }

  // ── L78 : ADRESSE OFFICIELLE SUR SOUS-DOMAINE (interrupteur TENANT_SUBDOMAIN_URLS) ──
  // `www.<racine>/…?tenant=<slug>` et `/p/<slug>/…` → 308 vers `https://<slug>.<racine>/…`,
  // pages indexables seulement, GET/HEAD, jamais pour un visiteur connecté ni le widget.
  // Interrupteur absent → aucun effet (null). Domaines personnalisés : règles ci-dessous.
  const subdomainRedirect = tenantSubdomainRedirect({
    enabled: tenantSubdomainUrlsEnabled(),
    method: req.method,
    host,
    rootDomain,
    pathname: path,
    searchParams: req.nextUrl.searchParams,
    signedIn: hasSessionCookie(req.cookies.getAll().map((c) => c.name)),
  })
  if (subdomainRedirect) {
    return NextResponse.redirect(subdomainRedirect, 308)
  }

  // ── PAGE PUBLIQUE PAR CHEMIN : /p/<slug>[/reste] (LOT 2) ──────────────────
  // Alias « joli » d'un site tenant, indépendant du sous-domaine. On résout le
  // slug depuis le chemin (analyse PURE, aucun accès DB en edge), on le pose
  // dans `x-tenant-slug` — exactement comme un sous-domaine — puis on réécrit
  // vers l'arbre `app/(site)` en retirant le préfixe `/p/<slug>`.
  //
  // Conséquence : le rendu réutilise TOUT l'existant (hero, prestations, avis,
  // réservation) ET le dispatch des sites personnalisés (via customSiteKey dans
  // getCurrentTenant → resolveCustomSite). Spirit ACS, Rozan, Cleanyzer et tout
  // tenant custom gardent donc automatiquement leur rendu dédié sur /p/<slug>.
  //
  // Cohabitation : les sous-domaines et domaines personnalisés ne passent jamais
  // par ce bloc (leur chemin ne commence pas par /p/) → priorité inchangée. Le
  // mécanisme `?tenant=` et `[localSlug]` existant n'est pas modifié.
  //
  // L30 : un site STANDARD sous `/p/<slug>` est redirigé vers `?tenant=<slug>`
  // (sinon ses liens perdent le tenant → 404). Embed, sites sur mesure et
  // domaines personnalisés gardent la réécriture ci-dessous.
  //
  // L50 : `/p/cleanyzer/*` (table fermée) redirige en 308 vers son domaine
  // personnalisé, hors Preview. Évalué avant L30.
  const domainRedirect = publicPageDomainRedirect(path, req.nextUrl.searchParams, res.kind)
  if (domainRedirect) {
    return NextResponse.redirect(domainRedirect, 308)
  }
  const publicPageRedirect = publicPagePathRedirect(path, req.nextUrl.searchParams)
  if (publicPageRedirect) {
    return NextResponse.redirect(new URL(publicPageRedirect, req.nextUrl), 307)
  }
  const publicPage = parsePublicPagePath(path)
  if (publicPage) {
    const ph = new Headers(req.headers)
    ph.set("x-tenant-kind", "path")
    ph.set("x-tenant-slug", publicPage.slug)
    const url = req.nextUrl.clone()
    url.pathname = publicPage.rest
    return widgetNoindex(req, NextResponse.rewrite(url, { request: { headers: ph } }))
  }

  // ── L108 : LIEN DE RÉSERVATION /r/<slug> (tunnel fermé) ───────────────────
  // Tenant posé depuis le chemin (domaine racine, aperçu) ou depuis l'hôte sur le
  // domaine d'un detailer ; la page répond 404 si les deux diffèrent. Servi tel
  // quel (ni réécriture marketing, ni `?tenant=`). Les actions serveur du moteur
  // de réservation, postées sur ce même chemin, héritent du même tenant.
  const bookingLink = parseBookingLinkPath(path)
  if (bookingLink) {
    const bh = new Headers(req.headers)
    bh.set("x-tenant-kind", res.kind === "tenant" ? "tenant" : "path")
    bh.set("x-tenant-slug", bookingLinkRequestSlug(bookingLink.slug, res))
    return NextResponse.next({ request: { headers: bh } })
  }

  // ── PROTECTION ANTI-FUITE MARKETING ──────────────────────────────────────
  // Le site marketing DetailFlow vit physiquement sous /marketing. Sur le
  // domaine racine, le middleware y réécrit proprement `/` → /marketing. Mais
  // rien n'empêchait une requête DIRECTE vers /marketing* d'être servie sous
  // le domaine d'un TENANT (sous-domaine {slug}.detailflow.fr OU domaine
  // personnalisé vérifié comme spiritacs.com) : la page marketing s'affichait
  // alors que l'URL restait celle du tenant.
  //
  // Règle générique (vaut pour TOUT tenant présent et futur) : aucune route
  // marketing ne doit être rendue sous un hôte tenant. On redirige (308,
  // permanent) vers le domaine officiel DetailFlow en retirant le préfixe
  // /marketing (le marketing est servi à la racine sur detailflow.fr). Cela
  // corrige l'affichage ET empêche toute indexation d'une copie du marketing
  // sous le domaine d'un tenant.
  if (res.kind === "tenant" && (path === "/marketing" || path.startsWith("/marketing/"))) {
    const rest = path.slice("/marketing".length) || "/"
    const target = new URL(`${marketingOrigin(rootDomain)}${rest}`)
    target.search = req.nextUrl.search
    return NextResponse.redirect(target, 308)
  }

  // Un tenant est « explicite » lorsqu'il provient d'un vrai sous-domaine
  // ({slug}.detailflow.fr) ou du paramètre ?tenant=. Le tenant PAR DÉFAUT
  // (aperçu v0 / dev sans ?tenant=) n'est PAS explicite.
  const hasExplicitTenant =
    res.kind === "tenant" || (res.kind === "preview" && Boolean(res.slug))

  // Slug transmis au code serveur selon le contexte.
  let slug =
    res.kind === "tenant"
      ? res.slug
      : res.kind === "preview"
        ? (res.slug ?? DEFAULT_TENANT_SLUG)
        : "" // racine (vitrine) : pas de tenant

  // Espace admin d'un utilisateur CONNECTÉ : le tenant par défaut ne doit jamais
  // primer sur SON entreprise. Sans tenant explicite, on n'injecte donc PAS le
  // défaut pour /admin → côté serveur, `getCurrentTenant()` renvoie null et
  // `resolveRequestTenant()` se rabat sur l'entreprise liée à l'appartenance
  // (`getTenantFromMembership`). Le site public, lui, conserve le défaut : cette
  // exception ne concerne que l'espace admin. Les sous-domaines et ?tenant=
  // (explicites) restent prioritaires, ainsi que le repli super-admin existant.
  if (!hasExplicitTenant && path.startsWith("/admin")) {
    slug = ""
  }

  const requestHeaders = new Headers(req.headers)
  requestHeaders.set("x-tenant-kind", res.kind)
  requestHeaders.set("x-tenant-slug", slug)

  // L108 : visites du tunnel sur le domaine racine (ou l'aperçu sans ?tenant=).
  if (path === "/api/track" && !hasExplicitTenant) {
    const linkSlug = bookingLinkRefererSlug(req.headers.get("referer"), host)
    if (linkSlug) {
      requestHeaders.set("x-tenant-kind", "path")
      requestHeaders.set("x-tenant-slug", linkSlug)
    }
  }

  // En aperçu v0 / dev, sans ?tenant= explicite, on se comporte comme le
  // domaine racine : `/` affiche la vitrine SaaS. Un site d'entreprise reste
  // accessible via ?tenant=slug. La PRODUCTION n'est pas concernée (elle passe
  // par res.kind === "root" | "tenant", jamais "preview").
  const isPreviewRoot = res.kind === "preview" && !res.slug
  const showMarketing = res.kind === "root" || isPreviewRoot

  // Sur le domaine racine (ou l'aperçu sans tenant), la vitrine vit sous
  // /marketing. On réécrit proprement /<x> → /marketing/<x> pour garder des
  // URLs propres (detailflow.fr/beta) tout en isolant les pages tenant.
  if (
    showMarketing &&
    !path.startsWith("/marketing") &&
    !path.startsWith("/api") &&
    !path.startsWith("/admin") &&
    !path.startsWith("/super-admin") &&
    // L172 : /partenaire (mais pas la vitrine /partenaires).
    !isPartnerSpace &&
    // Tunnel d'inscription self-service : route ISOLÉE servie telle quelle
    // (app/demarrer), sans réécriture vers la vitrine ni contexte tenant.
    !path.startsWith("/demarrer") &&
    // Maquettes Rozan (Phase 2) : route ISOLÉE et temporaire, servie telle
    // quelle sans réécriture vers la vitrine. N'affecte aucun tenant.
    !path.startsWith("/rozan-preview") &&
    // Maquettes CLEANYZER (Phase 1) : idem, route ISOLÉE et temporaire servie
    // telle quelle. Validation DA/UX uniquement, aucun tenant impacté.
    !path.startsWith("/cleanyzer-preview") &&
    // Lien de réservation autonome /book/{slug} : servi hors vitrine marketing.
    !path.startsWith("/book/")
  ) {
    const url = req.nextUrl.clone()
    url.pathname = `/marketing${path === "/" ? "" : path}`
    return NextResponse.rewrite(url, { request: { headers: requestHeaders } })
  }

  return widgetNoindex(req, NextResponse.next({ request: { headers: requestHeaders } }))
}

/** L78 : pages du widget de réservation (`?embed=1`) jamais indexées, quel que soit l'hôte. */
function widgetNoindex(req: NextRequest, response: NextResponse): NextResponse {
  if (isWidgetRequest(req.nextUrl.searchParams)) response.headers.set("X-Robots-Tag", WIDGET_ROBOTS_HEADER)
  return response
}

export const config = {
  // Exclut les assets internes Next et les fichiers statiques (avec extension).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.).*)"],
}
