import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  SPIRIT_OPENING_HOURS,
  SPIRIT_SOCIALS,
  SPIRIT_SERVICES,
} from "@/components/custom-sites/spirit-acs/seo-content"
import { entretienBaseCents, FAMILIES } from "@/components/custom-sites/spirit-acs/configurator/flow-data"
import { tenantCanonicalUrl } from "@/lib/seo/tenant-url"
import { sitemapEntriesForHost } from "@/lib/seo/host-sitemap"
import { buildLocalBusinessJsonLd } from "@/lib/seo/structured-data"

const read = (p: string) => readFileSync(p, "utf8")
const service = (slug: string) => SPIRIT_SERVICES.find((s) => s.slug === slug)!
const price = (slug: string, start: string) =>
  service(slug).formules!.find((f) => f.label.startsWith(start))?.priceCents

describe("L150 — grilles de prix Spirit ACS", () => {
  it("C1 entretien : mensuel / bimestriel exacts, 7 places incluse", () => {
    const m = (k: "citadine" | "berline" | "sportive" | "suv" | "monospace5" | "monospace7") => entretienBaseCents("mensuel", k)
    const b = (k: "citadine" | "berline" | "sportive" | "suv" | "monospace5" | "monospace7") => entretienBaseCents("bimestriel", k)
    expect([m("citadine"), m("berline"), m("sportive"), m("suv"), m("monospace5"), m("monospace7")]).toEqual([9000, 10000, 10000, 11000, 12000, 13000])
    expect([b("citadine"), b("berline"), b("sportive"), b("suv"), b("monospace5"), b("monospace7")]).toEqual([11000, 12000, 12000, 13000, 14000, 15000])
    const notes = service("nettoyage-automobile").formules!.filter((f) => f.label.startsWith("Entretien régulier")).map((f) => f.note)
    expect(notes).toEqual([
      "Mensuel 90 € · Bimestriel 110 €.",
      "Mensuel 100 € · Bimestriel 120 €.",
      "Mensuel 110 € · Bimestriel 130 €.",
      "Mensuel 120 € · Bimestriel 140 €.",
      "Mensuel 130 € · Bimestriel 150 €.",
    ])
  })

  it("jamais « trimestriel » dans le site Spirit", () => {
    for (const f of ["seo-content.ts", "configurator/flow-data.ts"]) {
      expect(read(`components/custom-sites/spirit-acs/${f}`).toLowerCase()).not.toContain("trimestriel")
    }
  })

  it("C2 formule complète : 160 / 180 / 200 / 220 / 240 €", () => {
    const cents = service("nettoyage-automobile")
      .formules!.filter((f) => f.label.startsWith("Formule Intérieur comme neuf + Extérieur indispensable"))
      .map((f) => f.priceCents)
    expect(cents).toEqual([16000, 18000, 20000, 22000, 24000])
  })

  it("C4 protections : 120 / 200 / 300 / 350 € (site)", () => {
    expect(price("protection-ceramique", "Cire 1 an")).toBe(12000)
    expect(price("protection-ceramique", "Céramique CarPro 2 ans")).toBe(20000)
    expect(price("protection-ceramique", "Céramique Gyeon 36 mois")).toBe(30000)
    expect(price("protection-ceramique", "Céramique bicouche Gtechniq 5 ans")).toBe(35000)
  })

  it("C4 protections : mêmes montants dans le configurateur", () => {
    const formulas = FAMILIES.flatMap((f) => f.formulaGroups ?? []).flatMap((g) => g.formulas)
    const get = (l: string) => formulas.find((f) => f.label === l)?.priceCents
    expect(get("Cire 1 an")).toBe(12000)
    expect(get("Céramique CarPro 2 ans")).toBe(20000)
    expect(get("Céramique Gyeon 36 mois")).toBe(30000)
    expect(get("Céramique bicouche Gtechniq 5 ans")).toBe(35000)
  })
})

describe("L150 — horaires, Facebook, canonical", () => {
  it("C3 horaires : lun-ven 9-18, sam 10-17, dim fermé", () => {
    const by = Object.fromEntries(SPIRIT_OPENING_HOURS.map((h) => [h.day, h]))
    for (const d of [1, 2, 3, 4, 5]) expect([by[d].open, by[d].from, by[d].to]).toEqual([true, "09:00", "18:00"])
    expect([by[6].open, by[6].from, by[6].to]).toEqual([true, "10:00", "17:00"])
    expect(by[0].open).toBe(false)
  })

  it("C3 horaires dans le JSON-LD", () => {
    const ld = JSON.stringify(buildLocalBusinessJsonLd({ name: "Spirit ACS", openingHours: SPIRIT_OPENING_HOURS }))
    expect(ld).toContain("09:00")
    expect(ld).toContain("18:00")
    expect(ld).toContain("10:00")
    expect(ld).toContain("17:00")
    expect(ld).toContain("Saturday")
    expect(ld).not.toContain("Sunday")
  })

  it("C3 horaires affichés : pied de page, contact, JSON-LD Spirit", () => {
    expect(read("components/custom-sites/spirit-acs/spirit-footer.tsx")).toContain("SPIRIT_OPENING_HOURS")
    expect(read("app/(site)/contact/page.tsx")).toContain("SPIRIT_OPENING_HOURS")
    expect(read("lib/seo/tenant-seo.server.ts")).toContain("seo.isSpirit ? SPIRIT_OPENING_HOURS")
  })

  it("C5 Facebook : URL officielle, footer et sameAs", () => {
    expect(SPIRIT_SOCIALS.facebook).toBe("https://www.facebook.com/share/19A8aeRPXs/")
    const footer = read("components/custom-sites/spirit-acs/spirit-footer.tsx")
    expect(footer).toContain("Facebook de ${brandName}")
    expect(footer).toContain("noopener")
    expect(read("lib/seo/tenant-seo.server.ts")).toContain("SPIRIT_SOCIALS.facebook")
    const ld = JSON.stringify(buildLocalBusinessJsonLd({ name: "Spirit ACS", sameAs: [SPIRIT_SOCIALS.facebook!] }))
    expect(ld).toContain("facebook.com/share/19A8aeRPXs")
  })

  it("C6 canonical sans ?tenant sur le domaine personnalisé", () => {
    const id = { slug: "spirit-acs", customDomain: "www.spiritacs.com" }
    expect(tenantCanonicalUrl("/prestations/nettoyage-automobile?tenant=spirit-acs", id)).toBe(
      "https://www.spiritacs.com/prestations/nettoyage-automobile",
    )
    expect(tenantCanonicalUrl("/blog", id)).toBe("https://www.spiritacs.com/blog")
  })

  it("C6 sitemap Spirit : aucune URL à paramètre, /blog présent", () => {
    const urls = sitemapEntriesForHost("www.spiritacs.com").map((e) => e.url)
    expect(urls.length).toBeGreaterThan(5)
    expect(urls.some((u) => u.includes("?") || u.includes("tenant="))).toBe(false)
  })

  it("C6 canonical des pages : construit depuis le chemin, jamais depuis la requête", () => {
    const meta = read("lib/seo/tenant-seo.server.ts")
    expect(meta).toContain("tenantCanonicalUrl(")
    expect(meta).not.toMatch(/searchParams|headers\(\)\.get\("x-url"\)/)
    expect(read("app/(site)/prestations/[service]/page.tsx")).toContain("buildTenantMetadata")
    expect(read("components/custom-sites/spirit-acs/service-page.tsx")).not.toContain("searchParams")
  })

  it("footer : « sur rendez-vous » sur chaque plage ouverte", () => {
    expect(read("components/custom-sites/spirit-acs/spirit-footer.tsx")).toContain("${SPIRIT_OPENING_NOTE.toLowerCase()}")
  })

  it("C6 /blog : page servie sans paramètre (tenant résolu par le domaine)", () => {
    const blog = read("app/(site)/blog/page.tsx")
    expect(blog).not.toMatch(/searchParams/)
    expect(blog).not.toMatch(/redirect\(/)
  })
})
