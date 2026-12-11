import { describe, it, expect, vi, beforeEach } from "vitest"
import { readFileSync } from "node:fs"

/** L67 — Cleanyzer : aucune balise « DetailFlow » sur les sous-pages ; les autres sites restent identiques. */

const h = vi.hoisted(() => ({ tenant: null as null | Record<string, unknown> }))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/tenant", () => ({ getCurrentTenant: async () => h.tenant }))
vi.mock("@/lib/public-contact", () => ({ getPublicHours: async () => [] }))
vi.mock("@/lib/reviews/public", () => ({ getTenantGoogleRating: async () => null }))
vi.mock("@/lib/licensing/server", () => ({ hasFeature: async () => true }))
vi.mock("@/lib/public-page/config", () => ({ getEffectivePublicPageForCurrentTenant: async () => null }))
vi.mock("@/lib/seo/settings.server", () => ({ getSeoSettings: async () => ({}) }))

import { buildCleanyzerPageMetadata } from "@/lib/seo/tenant-seo.server"

const tenant = (slug: string, name: string, customSiteKey: string | null) => ({ id: 1, slug, name, customSiteKey })
const legacy = { title: "Prestations", description: "ancien" }

const PAGES = [
  ["/reservation", "Réservation en ligne", "reservation"],
  ["/prestations", "Prestations", "prestations"],
  ["/formules", "Formules d'entretien", "formules"],
  ["/demande", "Demande personnalisée", "demande"],
  ["/cgv", "Conditions Générales de Vente", "cgv"],
  ["/conditions", "Conditions générales", "conditions"],
] as const

const run = (path: string, title: string, robots?: any) =>
  buildCleanyzerPageMetadata({ path, title, legacy, robots }) as Promise<Record<string, any>>

beforeEach(() => {
  h.tenant = tenant("cleanyzer", "Cleanyzer", "cleanyzer")
})

describe("L67 Cleanyzer", () => {
  it.each(PAGES)("%s : aucune mention DetailFlow, image Cleanyzer", async (path, title) => {
    const meta = await run(path, title)
    expect(JSON.stringify(meta)).not.toMatch(/detailflow/i)
    expect(meta.title.absolute).toBe(`${title} | Cleanyzer`)
    expect(meta.openGraph.siteName).toBe("Cleanyzer")
    expect(meta.openGraph.images[0].url).toMatch(/og-cleanyzer\.jpg$/)
    expect(meta.twitter.images[0]).toMatch(/og-cleanyzer\.jpg$/)
    expect(meta.appleWebApp.title).toBe("Cleanyzer")
    expect(meta.generator).toBeNull()
  })

  it("cgv reste noindex, follow", async () => {
    const meta = await run("/cgv", "CGV", { index: false, follow: true })
    expect(meta.robots).toEqual({ index: false, follow: true })
  })

  it("le layout (site) pose le gabarit « %s | nom » pour Cleanyzer", () => {
    expect(readFileSync("app/(site)/layout.tsx", "utf8")).toContain("template: `%s | ${name}`")
  })

  it("chaque page appelle le helper", () => {
    for (const [, , dir] of PAGES) {
      expect(readFileSync(`app/(site)/${dir}/page.tsx`, "utf8")).toContain("buildCleanyzerPageMetadata")
    }
  })
})

describe("L67 autres sites inchangés", () => {
  it.each([
    ["Spirit ACS", tenant("spirit-acs", "Spirit ACS", "spirit-acs")],
    ["standard", tenant("alpha", "Alpha", null)],
    ["hors tenant", null],
  ])("%s : renvoie exactement legacy", async (_n, t) => {
    h.tenant = t
    expect(await run("/prestations", "Prestations")).toBe(legacy)
  })

  it("tenant B ne reprend rien du tenant A", async () => {
    const a = JSON.stringify(await run("/prestations", "Prestations"))
    h.tenant = tenant("alpha", "Alpha Detailing", null)
    const b = await run("/prestations", "Prestations")
    expect(JSON.stringify(b)).not.toMatch(/cleanyzer/i)
    expect(a).not.toMatch(/alpha/i)
  })
})
