import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L190 — L'adresse annoncée dans le sitemap d'un pro doit être la canonique de la page,
 * sinon Google l'écarte comme doublon (de l'accueil ou d'un autre pro).
 */
const h = vi.hoisted(() => ({ tenant: null as null | Record<string, unknown> }))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/tenant", () => ({ getCurrentTenant: async () => h.tenant, resolvePublicRequestTenant: async () => h.tenant }))
vi.mock("@/lib/public-contact", () => ({ getPublicHours: async () => [] }))
vi.mock("@/lib/reviews/public", () => ({ getTenantGoogleRating: async () => null }))
vi.mock("@/lib/licensing/server", () => ({ hasFeature: async () => true }))
vi.mock("@/lib/licensing/website-guard", () => ({ requireWebsiteFeature: async () => {} }))
vi.mock("@/lib/public-page/config", () => ({ getEffectivePublicPageForCurrentTenant: async () => null }))
vi.mock("@/lib/seo/settings.server", () => ({ getSeoSettings: async () => ({}) }))
vi.mock("@/lib/db", () => ({ db: {} }))
vi.mock("@/lib/catalog-queries", () => ({ getPublicServices: async () => [] }))
vi.mock("@/lib/booking/queries", () => ({ getCategories: async () => [], getVehicleTypes: async () => [], getOptions: async () => [] }))
vi.mock("@/lib/site-content", () => ({ getPublicCustomRequestsConfig: async () => ({}) }))
vi.mock("@/lib/customer-subscriptions/public-offer", () => ({ loadPublicOffer: async () => null }))
vi.mock("@/lib/payments/queries", () => ({ getCompanyPaymentConfig: async () => null }))
vi.mock("@/lib/gift-cards/queries", () => ({ getGiftCardSettings: async () => ({ enabled: false }) }))
vi.mock("@/components/layout/page-header", () => ({ PageHeader: () => null }))
vi.mock("@/components/service-card", () => ({ ServiceCard: () => null }))
vi.mock("@/components/sections/cta-section", () => ({ CtaSection: () => null }))
vi.mock("@/components/custom-request-card", () => ({ CustomRequestCard: () => null }))
vi.mock("@/components/subscriptions/public-plans", () => ({ PublicPlans: () => null }))
vi.mock("@/components/booking/embed-frame-sync", () => ({ EmbedFrameSync: () => null }))
vi.mock("@/components/gift-cards/purchase-form", () => ({ GiftCardPurchaseForm: () => null }))

import { generateMetadata as prestations } from "@/app/(site)/prestations/page"
import { generateMetadata as formules } from "@/app/(site)/formules/page"
import { generateMetadata as cartes } from "@/app/(site)/cartes-cadeaux/page"

const PAGES = [
  ["/prestations", prestations, "Prestations"],
  ["/formules", formules, "Formules d'entretien"],
  ["/cartes-cadeaux", cartes, "Offrir une carte cadeau"],
] as const
const tenant = (slug: string) => ({ id: 1, slug, name: slug, customSiteKey: null })

beforeEach(() => {
  delete process.env.TENANT_SUBDOMAIN_URLS
  delete process.env.CUSTOM_DOMAINS_ENABLED
})

describe("L190 canonique = adresse du sitemap", () => {
  it.each(PAGES)("%s : canonique propre à chaque pro, titre inchangé", async (path, meta, title) => {
    for (const slug of ["garage-a", "garage-b"]) {
      h.tenant = tenant(slug)
      const m = await meta()
      expect(m.alternates?.canonical).toBe(`https://www.detailflow.fr${path}?tenant=${slug}`)
      expect(m.title).toBe(title)
    }
  })
})
