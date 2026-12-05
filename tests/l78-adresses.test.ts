import { describe, expect, it } from "vitest"
import {
  subdomainSlugForHost,
  tenantOfficialHost,
  tenantOfficialOrigin,
  tenantSubdomainUrlsEnabled,
  platformRootHost,
} from "@/lib/tenant-shared"
import { SEO_BASE, tenantCanonicalUrl, tenantSeoIdentity } from "@/lib/seo/tenant-url"
import { robotsSitemapUrlForHost, sitemapEntriesForHost, tenantSlugForHost } from "@/lib/seo/host-sitemap"
import { humanSiteUrl, resolvePublicLink } from "@/lib/admin/public-link"

/**
 * L78 — Adresse officielle des sites detailers (D1) : `{slug}.detailflow.fr` seulement si
 * `TENANT_SUBDOMAIN_URLS=1`. Sinon comportement historique. Cleanyzer et Spirit ACS gardent leur domaine.
 */
const ON = { subdomainUrls: true, rootDomain: "detailflow.fr" }
const OFF = { subdomainUrls: false, rootDomain: "detailflow.fr" }
const hosts = (urls: string[]) => [...new Set(urls.map((u) => new URL(u).host))]

describe("L78 — interrupteur TENANT_SUBDOMAIN_URLS", () => {
  it("seule la valeur exacte « 1 » active la bascule", () => {
    expect(tenantSubdomainUrlsEnabled("1")).toBe(true)
    expect(tenantSubdomainUrlsEnabled(" 1 ")).toBe(true)
    for (const v of [undefined, "", "0", "true", "yes", "11"]) expect(tenantSubdomainUrlsEnabled(v)).toBe(false)
  })

  it("sans variable dans l'environnement de test : désactivé (comportement historique)", () => {
    expect(tenantSubdomainUrlsEnabled()).toBe(false)
    expect(tenantOfficialHost("garage-martin")).toBeNull()
  })

  it("domaine racine normalisé (protocole, www, port, slash)", () => {
    for (const r of ["detailflow.fr", "https://www.detailflow.fr/", "www.detailflow.fr:443", undefined]) {
      expect(platformRootHost(r)).toBe("detailflow.fr")
    }
  })
})

describe("L78 — hôte officiel et canonical", () => {
  it("site standard : sous-domaine si actif, null sinon", () => {
    expect(tenantOfficialHost("garage-martin", ON)).toBe("garage-martin.detailflow.fr")
    expect(tenantOfficialHost("garage-martin", OFF)).toBeNull()
    expect(tenantOfficialOrigin("garage-martin", ON)).toBe("https://garage-martin.detailflow.fr")
  })

  it("Cleanyzer et Spirit ACS gardent leur domaine personnel dans les deux cas", () => {
    for (const opts of [ON, OFF]) {
      expect(tenantOfficialHost("cleanyzer", opts)).toBe("www.cleanyzer.fr")
      expect(tenantOfficialHost("spirit-acs", opts)).toBe("www.spiritacs.com")
    }
  })

  it("slug réservé ou invalide : jamais de sous-domaine (dont le tenant historique « detailflow »)", () => {
    for (const s of ["detailflow", "admin", "www", "api", "A B", "ab", "-x-"]) expect(tenantOfficialHost(s, ON)).toBeNull()
  })

  it("canonical : sous-domaine sans ?tenant= (actif), forme historique (inactif)", () => {
    const on = tenantSeoIdentity({ slug: "garage-martin", publicDomain: tenantOfficialHost("garage-martin", ON) })
    const off = tenantSeoIdentity({ slug: "garage-martin", publicDomain: tenantOfficialHost("garage-martin", OFF) })
    expect(tenantCanonicalUrl("/", on)).toBe("https://garage-martin.detailflow.fr/")
    expect(tenantCanonicalUrl("/avis?x=1", on)).toBe("https://garage-martin.detailflow.fr/avis")
    expect(tenantCanonicalUrl("/blog/mon-article", on)).toBe("https://garage-martin.detailflow.fr/blog/mon-article")
    expect(tenantCanonicalUrl("/avis", off)).toBe(`${SEO_BASE}/avis?tenant=garage-martin`)
  })

  it("lien partagé dans l'admin : sous-domaine si actif, ?tenant= sinon ; domaine perso prioritaire", () => {
    expect(humanSiteUrl("garage-martin", "detailflow.fr")).toBe("https://www.detailflow.fr/?tenant=garage-martin")
    expect(humanSiteUrl("cleanyzer", "detailflow.fr")).toBe("https://www.cleanyzer.fr")
    expect(resolvePublicLink({ slug: "garage-martin", intent: null, customSiteKey: null, status: "ACTIVE", rootDomain: "detailflow.fr" })?.url).toBe(
      "https://www.detailflow.fr/?tenant=garage-martin",
    )
  })
})

describe("L78 — hôte → tenant (sitemap/robots)", () => {
  it("sous-domaine reconnu seulement si actif, slug validé, un seul niveau", () => {
    expect(subdomainSlugForHost("garage-martin.detailflow.fr", ON)).toBe("garage-martin")
    expect(subdomainSlugForHost("Garage-Martin.detailflow.fr:443", ON)).toBe("garage-martin")
    expect(subdomainSlugForHost("garage-martin.detailflow.fr", OFF)).toBeNull()
    for (const h of ["www.detailflow.fr", "detailflow.fr", "a.b.detailflow.fr", "admin.detailflow.fr", "evil.com", "garage.detailflow.fr.evil.com", ""]) {
      expect(subdomainSlugForHost(h, ON)).toBeNull()
    }
    // Un tenant à domaine personnel n'est jamais servi « officiellement » sur son sous-domaine.
    expect(subdomainSlugForHost("cleanyzer.detailflow.fr", ON)).toBeNull()
  })

  it("domaine personnel reconnu dans les deux modes", () => {
    expect(tenantSlugForHost("www.cleanyzer.fr", OFF)).toBe("cleanyzer")
    expect(tenantSlugForHost("spiritacs.com", ON)).toBe("spirit-acs")
  })
})

describe("L78 — sitemap par hôte", () => {
  it("interrupteur inactif : sitemap de la plateforme strictement identique à l'historique", () => {
    const strip = (e: ReturnType<typeof sitemapEntriesForHost>) => e.map(({ url, priority }) => ({ url, priority }))
    expect(strip(sitemapEntriesForHost("www.detailflow.fr", OFF))).toEqual(strip(sitemapEntriesForHost("www.detailflow.fr")))
    expect(strip(sitemapEntriesForHost("www.cleanyzer.fr", OFF))).toEqual(strip(sitemapEntriesForHost("www.cleanyzer.fr")))
  })

  it("interrupteur actif : la plateforme ne liste plus que ses pages et les tenants sans adresse propre", () => {
    const urls = sitemapEntriesForHost("www.detailflow.fr", ON).map((e) => e.url)
    expect(urls).toContain("https://www.detailflow.fr")
    expect(urls.some((u) => u.includes("tenant=rozancleaningservice"))).toBe(false)
    expect(hosts(urls)).toEqual(["www.detailflow.fr"])
  })

  it("sous-domaine d'un site sur mesure sans domaine (Rozan) : uniquement ses pages, sur son hôte", () => {
    const urls = sitemapEntriesForHost("rozancleaningservice.detailflow.fr", ON).map((e) => e.url)
    expect(urls.length).toBeGreaterThan(0)
    expect(hosts(urls)).toEqual(["rozancleaningservice.detailflow.fr"])
    expect(urls.some((u) => u.includes("?tenant="))).toBe(false)
  })

  it("sous-domaine d'un site standard : aucune page statique d'un autre tenant ni de la plateforme", () => {
    expect(sitemapEntriesForHost("garage-martin.detailflow.fr", ON)).toEqual([])
  })

  it("Cleanyzer et Spirit ACS : uniquement leurs pages sur leur domaine, dans les deux modes", () => {
    for (const opts of [ON, OFF]) {
      expect(hosts(sitemapEntriesForHost("www.cleanyzer.fr", opts).map((e) => e.url))).toEqual(["www.cleanyzer.fr"])
      expect(hosts(sitemapEntriesForHost("www.spiritacs.com", opts).map((e) => e.url))).toEqual(["www.spiritacs.com"])
    }
  })

  it("robots.txt pointe vers le sitemap de l'hôte (jamais un hôte recopié)", () => {
    expect(robotsSitemapUrlForHost("garage-martin.detailflow.fr", ON)).toBe("https://garage-martin.detailflow.fr/sitemap.xml")
    expect(robotsSitemapUrlForHost("garage-martin.detailflow.fr", OFF)).toBe("https://www.detailflow.fr/sitemap.xml")
    expect(robotsSitemapUrlForHost("evil.com", ON)).toBe("https://www.detailflow.fr/sitemap.xml")
    expect(robotsSitemapUrlForHost("www.cleanyzer.fr", ON)).toBe("https://www.cleanyzer.fr/sitemap.xml")
  })
})
