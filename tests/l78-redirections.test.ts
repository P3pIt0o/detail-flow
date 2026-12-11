import { afterEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { middleware } from "@/middleware"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { hasSessionCookie, INDEXABLE_LOCAL_SLUGS, isIndexablePublicPath, tenantSubdomainRedirect } from "@/lib/tenant-shared"
import { rozanLocalSlugs } from "@/components/custom-sites/rozan/content"
import { CLZ_ZONE_PAGE } from "@/components/custom-sites/cleanyzer/seo-content"
import { SPIRIT_ZONE_SLUG } from "@/components/custom-sites/spirit-acs/seo-content"

/** Dossiers de routes de premier niveau (hors groupes, segments dynamiques et fichiers). */
const routeDirs = (dir: string) =>
  readdirSync(join(process.cwd(), dir), { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("(") && !e.name.startsWith("[") && !e.name.startsWith("_"))
    .map((e) => e.name)

describe("L78 — liste blanche des pages indexables synchronisée avec les routes", () => {
  it("chaque page locale existante est indexable, et rien d'autre en segment seul", () => {
    const local = [...rozanLocalSlugs(), CLZ_ZONE_PAGE.slug, SPIRIT_ZONE_SLUG].sort()
    expect([...INDEXABLE_LOCAL_SLUGS].sort()).toEqual(local)
    for (const s of local) expect(isIndexablePublicPath(`/${s}`), s).toBe(true)
  })

  it("la route des pages locales n'a pas d'autre source que celles synchronisées ci-dessus", () => {
    // Revue métier L78 : un futur site personnalisé avec pages locales doit faire échouer ce test
    // tant que `INDEXABLE_LOCAL_SLUGS` n'est pas mis à jour (sinon page servie sous deux adresses).
    const src = readFileSync(join(process.cwd(), "app/(site)/[localSlug]/page.tsx"), "utf8")
    expect(src).toContain("return [...rozanLocalSlugs(), CLZ_ZONE_PAGE.slug, SPIRIT_ZONE_SLUG].map(")
    const branches = [...src.matchAll(/customSite\?\.key (?:===|!==) "([a-z-]+)"/g)].map((m) => m[1])
    expect([...new Set(branches)].sort()).toEqual(["cleanyzer", "rozan", "spirit-acs"])
  })

  it("la route des pages locales n'importe que Rozan, Cleanyzer et Spirit ACS", () => {
    // R5 : un autre site sur mesure branché dans `[localSlug]` doit faire échouer ce test
    // tant que `INDEXABLE_LOCAL_SLUGS` n'est pas mis à jour.
    const src = readFileSync(join(process.cwd(), "app/(site)/[localSlug]/page.tsx"), "utf8")
    const sites = [...src.matchAll(/from "@\/components\/custom-sites\/([a-z0-9-]+)\//g)].map((m) => m[1])
    expect([...new Set(sites)].sort()).toEqual(["cleanyzer", "rozan", "spirit-acs"])
  })

  it("aucune nouvelle route dynamique sous app/(site) sans classement des redirections", () => {
    // R5 : toute nouvelle route dynamique doit être classée (indexable ou non) dans `isIndexablePublicPath`.
    const found = readdirSync(join(process.cwd(), "app/(site)"), { recursive: true, withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name.startsWith("["))
      .map((e) => join(e.parentPath, e.name).split("(site)")[1].replaceAll("\\", "/"))
      .sort()
    expect(found).toEqual(
      [
        "/[localSlug]",
        "/blog/[slug]",
        "/cartes-cadeaux/carte/[code]", // L74 : sous /cartes-cadeaux, non indexable
        "/demande/[token]",
        "/detailing/[commune]",
        "/prestations/[service]",
        "/reservation/deplacer/[token]", // ajoutée depuis L78 : sous /reservation, non indexable
        "/reservation/gerer/[token]",
        "/reservation/paiement/[bookingId]",
      ].sort(),
    )
  })

  it("chaque route réelle est classée : seules les rubriques vitrines sont redirigées", () => {
    const indexable = new Set(["prestations", "avis", "contact", "formules", "mentions-legales", "blog", "detailing"])
    const dirs = [...routeDirs("app"), ...routeDirs("app/(site)")]
    expect(dirs).toContain("reservation")
    for (const d of dirs) expect(isIndexablePublicPath(`/${d}`), d).toBe(indexable.has(d))
  })
})

/**
 * L78 — Redirections 308 vers le sous-domaine officiel (D1, D3) : `?tenant=` et `/p/{slug}`, même chemin,
 * pages indexables seulement, GET/HEAD, jamais un visiteur connecté ni le widget, jamais de boucle.
 */
const go = (url: string, over: Partial<Parameters<typeof tenantSubdomainRedirect>[0]> = {}) => {
  const u = new URL(url, "https://www.detailflow.fr")
  return tenantSubdomainRedirect({
    enabled: true,
    method: "GET",
    host: u.host,
    rootDomain: "detailflow.fr",
    pathname: u.pathname,
    searchParams: u.searchParams,
    signedIn: false,
    ...over,
  })
}

describe("L78 — redirections vers le sous-domaine", () => {
  it("?tenant= et /p/{slug} → même chemin sur le sous-domaine, paramètres conservés sauf tenant", () => {
    expect(go("/?tenant=garage-martin")).toBe("https://garage-martin.detailflow.fr/")
    expect(go("https://detailflow.fr/avis?tenant=garage-martin&utm_source=ig")).toBe("https://garage-martin.detailflow.fr/avis?utm_source=ig")
    expect(go("/p/garage-martin")).toBe("https://garage-martin.detailflow.fr/")
    expect(go("/p/garage-martin/prestations/lavage-complet")).toBe("https://garage-martin.detailflow.fr/prestations/lavage-complet")
    expect(go("/blog/proteger-sa-peinture?tenant=garage-martin")).toBe("https://garage-martin.detailflow.fr/blog/proteger-sa-peinture")
    expect(go("/contact?tenant=garage-martin")).toBe("https://garage-martin.detailflow.fr/contact")
    expect(go("/formules?tenant=garage-martin")).toBe("https://garage-martin.detailflow.fr/formules")
    expect(go("/mentions-legales?tenant=garage-martin")).toBe("https://garage-martin.detailflow.fr/mentions-legales")
    expect(go("/nettoyage-auto-geneve?tenant=garage-martin")).toBe("https://garage-martin.detailflow.fr/nettoyage-auto-geneve")
    // Segment inconnu (page future de gestion, demande…) : jamais redirigé (liste blanche D3).
    expect(go("/nettoyage-voiture-annecy?tenant=garage-martin")).toBeNull()
    expect(go("/suivi?tenant=garage-martin")).toBeNull()
    expect(go("/", { method: "HEAD", searchParams: new URLSearchParams("tenant=garage-martin") })).toBe("https://garage-martin.detailflow.fr/")
  })

  it("interrupteur inactif : aucune redirection", () => {
    expect(go("/?tenant=garage-martin", { enabled: false })).toBeNull()
    expect(go("/p/garage-martin", { enabled: false })).toBeNull()
  })

  it("cas exclus (D3) : réservation, paiement, gestion, demandes, admin, API, widget, /book, POST, connecté", () => {
    const excluded = [
      "/reservation?tenant=garage-martin",
      "/reservation/paiement?tenant=garage-martin",
      "/reservation/gerer?tenant=garage-martin",
      "/reservation/confirmation?tenant=garage-martin",
      "/demande?tenant=garage-martin",
      "/demande/abc123?tenant=garage-martin",
      "/admin?tenant=garage-martin",
      "/api/blog-image?tenant=garage-martin",
      "/book/garage-martin",
      "/compte?tenant=garage-martin",
      "/cgv?tenant=garage-martin",
      "/?tenant=garage-martin&embed=1",
      "/p/garage-martin/reservation",
      "/p/garage-martin/reservation?embed=1",
      "/p/garage-martin?embed=1",
      "/prestations/a/b?tenant=garage-martin",
    ]
    for (const url of excluded) expect(go(url), url).toBeNull()
    expect(go("/?tenant=garage-martin", { method: "POST" })).toBeNull()
    expect(go("/?tenant=garage-martin", { signedIn: true })).toBeNull()
  })

  it("domaines personnels, slugs réservés ou invalides : règles existantes, pas de sous-domaine", () => {
    for (const url of ["/?tenant=cleanyzer", "/p/cleanyzer/avis", "/?tenant=spirit-acs", "/p/spirit-acs", "/?tenant=admin", "/?tenant=detailflow", "/p/detailflow", "/?tenant=a%20b"]) {
      expect(go(url), url).toBeNull()
    }
  })

  it("seul l'hôte racine redirige : jamais de boucle, jamais en aperçu", () => {
    const target = go("/avis?tenant=garage-martin")!
    const again = new URL(target)
    expect(go(again.toString(), { host: again.host })).toBeNull()
    expect(go("/?tenant=garage-martin", { host: "garage-martin.detailflow.fr" })).toBeNull()
    expect(go("/?tenant=garage-martin", { host: "localhost:3000" })).toBeNull()
    expect(go("/?tenant=garage-martin", { host: "projet.vercel.app" })).toBeNull()
    expect(go("/?tenant=garage-martin", { host: "www.cleanyzer.fr" })).toBeNull()
    expect(go("/?tenant=garage-martin", { rootDomain: undefined })).toBeNull()
    expect(go("/p/garage-martin/p/autre")).toBeNull()
  })

  it("pages indexables (D3)", () => {
    for (const p of ["/", "/prestations", "/prestations/lavage", "/avis", "/contact", "/formules", "/mentions-legales", "/blog", "/blog/article", "/detailing/annecy", "/zone-intervention"]) {
      expect(isIndexablePublicPath(p), p).toBe(true)
    }
    for (const p of ["/ma-ville", "/suivi", "/gerer", "/reservation", "/demande", "/admin/x", "/api/x", "/book/x", "/avis/x", "/Majuscule", "/a/b/c", "/confidentialite"]) {
      expect(isIndexablePublicPath(p), p).toBe(false)
    }
  })

  it("cookie de session Better Auth détecté (http et https)", () => {
    expect(hasSessionCookie(["better-auth.session_token"])).toBe(true)
    expect(hasSessionCookie(["__Secure-better-auth.session_token"])).toBe(true)
    expect(hasSessionCookie(["_ga", "theme"])).toBe(false)
  })
})

describe("L78 — middleware", () => {
  afterEach(() => vi.unstubAllEnvs())
  const run = (url: string, init: { cookie?: string; method?: string } = {}) => {
    const u = new URL(url)
    const headers: Record<string, string> = { host: u.host }
    if (init.cookie) headers.cookie = init.cookie
    return middleware(new NextRequest(u, { headers, method: init.method ?? "GET" }))
  }

  it("interrupteur actif : 308 vers le sous-domaine", () => {
    vi.stubEnv("TENANT_SUBDOMAIN_URLS", "1")
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.fr")
    const res = run("https://www.detailflow.fr/avis?tenant=garage-martin")
    expect(res.status).toBe(308)
    expect(res.headers.get("location")).toBe("https://garage-martin.detailflow.fr/avis")
  })

  it("interrupteur actif mais visiteur connecté : pas de redirection", () => {
    vi.stubEnv("TENANT_SUBDOMAIN_URLS", "1")
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.fr")
    const res = run("https://www.detailflow.fr/?tenant=garage-martin", { cookie: "__Secure-better-auth.session_token=x" })
    expect(res.status).not.toBe(308)
  })

  it("interrupteur absent : aucune redirection vers un sous-domaine", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.fr")
    const res = run("https://www.detailflow.fr/avis?tenant=garage-martin")
    expect(res.status).not.toBe(308)
    expect(res.headers.get("location")).toBeNull()
  })

  it("pages du widget (embed=1) : en-tête noindex", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.fr")
    expect(run("https://www.detailflow.fr/p/garage-martin/reservation?embed=1").headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(run("https://garage-martin.detailflow.fr/reservation?embed=1").headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(run("https://garage-martin.detailflow.fr/reservation").headers.get("x-robots-tag")).toBeNull()
  })
})
