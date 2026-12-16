import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

vi.mock("server-only", () => ({}))
const h = vi.hoisted(() => ({ host: "detailflow.fr" }))
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: h.host }) }))

import PartenairesPage, { metadata } from "@/app/marketing/partenaires/page"
import { SiteFooter } from "@/components/marketing/v4/site-footer"
import { sitemapEntriesForHost } from "@/lib/seo/host-sitemap"
import platformSitemap from "@/app/marketing/sitemap"
import robots from "@/app/robots"
import { PARTNERS } from "@/config/partners"

const html = renderToStaticMarkup(createElement(PartenairesPage))
const EMOJI = /\p{Extended_Pictographic}/u

describe("L170 — page Partenaires", () => {
  it("contient les liens Algopure, suivis, avec rel=noopener", () => {
    expect(html).toContain('href="https://algopure.fr/"')
    expect(html).toContain('href="https://algopure.fr/produits/pack-decouverte-interieur-nettoyage-de-lhabitacle/"')
    expect(html).toContain("Découvrir Algopure")
    expect(html).toContain("Le Pack Découverte")
    expect(html).not.toMatch(/nofollow|sponsored/)
    for (const a of html.match(/<a [^>]*algopure\.fr[^>]*>/g) ?? []) {
      expect(a).toContain('target="_blank"')
      expect(a).toContain('rel="noopener"')
    }
  })

  it("logo avec alt, textes de la fiche, aucun emoji", () => {
    expect(html).toContain('alt="Algopure"')
    expect(html).toContain("Nos partenaires")
    expect(html).toContain("Les marques que nous recommandons aux detailers qui utilisent DetailFlow.")
    expect(html).toContain("Aussillon (Tarn)")
    expect(html).toContain("nettoyant multi-surfaces MS-I")
    expect(html).not.toMatch(EMOJI)
    expect(html).not.toMatch(/\bIA\b/)
    expect(PARTNERS.length).toBeGreaterThan(0)
  })

  it("fond clair, dégagé sous l'en-tête fixe (l'en-tête reste lisible)", () => {
    expect(html).not.toContain("df-ink")
    expect(html).toContain("pt-28")
  })

  it("« Découvrir Algopure » est un bouton plein en pilule", () => {
    expect(html).toMatch(/<a [^>]*class="[^"]*rounded-full bg-foreground[^"]*"[^>]*>\s*Découvrir Algopure/)
  })

  it("le partage social garde l'image et le titre de la page", () => {
    expect(metadata.openGraph).toMatchObject({ siteName: "DetailFlow", images: [expect.any(String)] })
    expect(metadata.twitter).toMatchObject({ title: "Partenaires — DetailFlow", images: [expect.any(String)] })
  })

  it("métadonnées : titre absolu, description, Open Graph, indexable", () => {
    expect(metadata.title).toEqual({ absolute: "Partenaires — DetailFlow" })
    expect(metadata.description).toBeTruthy()
    expect(metadata.alternates?.canonical).toBe("/partenaires")
    expect(metadata.openGraph).toMatchObject({ url: "/partenaires" })
    expect(metadata.robots).toBeUndefined()
  })
})

describe("L170 — sitemap, pied de page, concours", () => {
  it("le sitemap de la plateforme contient /partenaires", () => {
    expect(platformSitemap().map((e) => e.url)).toContain("https://www.detailflow.fr/partenaires")
  })

  it("robots.txt le déclare sur la plateforme seulement, et les tenants ne le listent pas", async () => {
    const extra = "https://www.detailflow.fr/marketing/sitemap.xml"
    for (const host of ["detailflow.fr", "www.detailflow.fr"]) {
      h.host = host
      // L190 : /sitemap.xml est l'index, seule adresse déclarée.
      expect((await robots()).sitemap).toBe("https://www.detailflow.fr/sitemap.xml")
    }
    for (const host of ["www.spiritacs.com", "www.cleanyzer.fr", "rozancleaningservice.detailflow.fr"]) {
      h.host = host
      expect([(await robots()).sitemap].flat()).not.toContain(extra)
      expect(sitemapEntriesForHost(host).some((e) => e.url.includes("/partenaires"))).toBe(false)
    }
  })

  it("le pied de page lie /partenaires", () => {
    expect(renderToStaticMarkup(createElement(SiteFooter))).toContain('href="/partenaires"')
  })

  it("le concours lie le titre du pack vers algopure.fr", () => {
    const src = readFileSync("app/marketing/concours/page.tsx", "utf8")
    expect(src).toMatch(/href="https:\/\/algopure\.fr\/"[^>]*>\s*Le pack découverte Algopure/)
    expect(src).not.toMatch(/nofollow|sponsored/)
  })
})
