import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L78 — Fiche, point 4 : aucune page vide n'est indexable. Un site standard ou un slug local inconnu
 * ne produit aucune page (404, donc rien à indexer) et aucune métadonnée.
 */
const h = vi.hoisted(() => ({ site: null as null | { key: string } }))

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND")
  },
}))
vi.mock("@/lib/licensing/website-guard", () => ({ requireWebsiteFeature: async () => undefined }))
vi.mock("@/lib/custom-sites/server", () => ({
  resolveCustomSite: async () => h.site,
  getCustomSitePublicData: async () => ({ getContact: async () => null }),
}))
vi.mock("@/lib/seo/tenant-seo.server", () => ({ buildTenantMetadata: async (m: unknown) => m }))
vi.mock("@/components/custom-sites/rozan/local-page", () => ({ RozanLocalPage: () => null }))
vi.mock("@/components/custom-sites/cleanyzer/service-page", () => ({ CleanyzerZonePage: () => null }))
vi.mock("@/components/custom-sites/spirit-acs/zone-page", () => ({ SpiritZonePage: () => null }))

import Page, { generateMetadata } from "@/app/(site)/[localSlug]/page"
import { rozanLocalSlugs } from "@/components/custom-sites/rozan/content"
import { SPIRIT_ZONE_SLUG } from "@/components/custom-sites/spirit-acs/seo-content"

const render = (localSlug: string) => Page({ params: Promise.resolve({ localSlug }) })
const meta = (localSlug: string) => generateMetadata({ params: Promise.resolve({ localSlug }) })

beforeEach(() => {
  h.site = null
})

describe("L78 — pages locales vides : 404, aucune métadonnée", () => {
  it("site standard : même un slug local existant ailleurs → 404", async () => {
    for (const slug of [rozanLocalSlugs()[0], SPIRIT_ZONE_SLUG, "nettoyage-voiture-annecy"]) {
      await expect(render(slug), slug).rejects.toThrow("NEXT_NOT_FOUND")
      expect(await meta(slug)).toEqual({})
    }
  })

  it("site sur mesure : slug local inconnu → 404", async () => {
    for (const key of ["rozan", "cleanyzer", "spirit-acs"]) {
      h.site = { key }
      await expect(render("page-inconnue"), key).rejects.toThrow("NEXT_NOT_FOUND")
      expect(await meta("page-inconnue")).toEqual({})
    }
  })

  it("contrôle : une vraie page locale est bien rendue", async () => {
    h.site = { key: "rozan" }
    await expect(render(rozanLocalSlugs()[0])).resolves.toBeTruthy()
  })
})
