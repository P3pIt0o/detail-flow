import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { HideOnTab } from "@/components/admin/settings/hide-on-tab"
import { getCustomSiteAdminProfile, isSettingsTabHidden } from "@/lib/admin/custom-site-admin-profile"
import { findCategoryByTab, getBusinessLinks } from "@/lib/admin/settings-nav"
import { searchSettings } from "@/lib/admin/settings-search"
import { tenantPublicPathUrl } from "@/lib/tenant-shared"

/** L124 — carte digitale pour les sites sur mesure, un seul lien et un seul QR code. */

const h = vi.hoisted(() => ({ search: "" }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(h.search) }))

const HREF = "/admin/parametres?tab=digital-card"
const SITES = ["cleanyzer", "spirit-acs"]

describe("onglet et recherche sur un site sur mesure", () => {
  it.each(SITES)("%s : onglet présent, adresse directe acceptée", (key) => {
    expect(findCategoryByTab("digital-card", key)).toMatchObject({ id: "site" })
    expect(isSettingsTabHidden(key, "digital-card")).toBe(false)
  })

  it.each(SITES.flatMap((k) => ["carte digitale", "qr code", "vcard"].map((q) => [k, q])))(
    "%s : « %s » mène à la carte",
    (key, q) => {
      expect(searchSettings(q, key).some((r) => r.href.startsWith(HREF))).toBe(true)
    },
  )

  it("L102 respectée : partage et widget toujours masqués pour Cleanyzer", () => {
    expect(getCustomSiteAdminProfile("cleanyzer").hideShareActions).toBe(true)
    expect(searchSettings("qr code", "cleanyzer").map((r) => r.label)).not.toContain("Lien et QR code")
  })

  it("Spirit ACS : « Lien et QR code » et « Logo de votre site » restent absents", () => {
    expect(searchSettings("qr code", "spirit-acs").map((r) => r.label)).not.toContain("Lien et QR code")
    expect(searchSettings("logo", "spirit-acs").map((r) => r.label)).not.toContain("Logo de votre site")
    expect(getBusinessLinks("spirit-acs").map((l) => l.label)).not.toContain("Logo de votre site")
  })
})

describe("adresse de la carte", () => {
  it.each([
    ["cleanyzer", "https://www.cleanyzer.fr/carte"],
    ["spirit-acs", "https://www.spiritacs.com/carte"],
  ])("%s : domaine du site sur mesure", (slug, url) => {
    expect(tenantPublicPathUrl("/carte", slug, "detailflow.fr")).toBe(url)
  })

  it("tenant B : son propre lien, rien du tenant A", () => {
    const b = tenantPublicPathUrl("/carte", "bravo", "detailflow.fr")
    expect(b).toContain("bravo")
    expect(b).not.toMatch(/cleanyzer|spiritacs/)
  })

  it("la page construit la carte avec le seul tenant authentifié", () => {
    const src = readFileSync(join(process.cwd(), "app/admin/(dashboard)/parametres/page.tsx"), "utf8")
    expect(src).toContain('cardUrl={tenantPublicPathUrl("/carte", tenant.slug, rootDomain)}')
  })
})

describe("un seul lien et un seul QR code", () => {
  const html = (search: string, defaultTab = "site") => {
    h.search = search
    return renderToStaticMarkup(
      createElement(HideOnTab, {
        tab: "digital-card",
        defaultTab,
        children: createElement("p", null, "Votre lien de réservation"),
      }),
    )
  }

  it("masqué sur l'onglet carte (adresse ou onglet par défaut)", () => {
    expect(html("tab=digital-card")).toBe("")
    expect(html("", "digital-card")).toBe("")
  })

  it("visible sur les autres onglets, même après changement de pastille", () => {
    expect(html("tab=site")).toContain("Votre lien de réservation")
    expect(html("tab=reviews", "digital-card")).toContain("Votre lien de réservation")
  })

  it("le bloc « Votre lien de réservation » de la page est enveloppé", () => {
    const src = readFileSync(join(process.cwd(), "app/admin/(dashboard)/parametres/page.tsx"), "utf8")
    expect(src).toMatch(/<HideOnTab tab="digital-card" defaultTab=\{activeTab\}>\s*<section id="reglage-lien"/)
  })
})
