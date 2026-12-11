import { describe, it, expect, vi, beforeEach } from "vitest"

/**
 * L108 — « Réserver » de la carte digitale : les profils `hideShareActions`
 * (Cleanyzer) restent sur `<domaine>/reservation`, les autres vont sur `/r/<slug>`.
 * Le slug vient toujours du tenant résolu côté serveur.
 */

const h = vi.hoisted(() => ({
  tenant: { id: 1, slug: "alpha", customSiteKey: null as string | null },
  hide: false,
}))

// Force `hideShareActions` pour un profil autre que Cleanyzer (sinon profil réel).
vi.mock("@/lib/admin/custom-site-admin-profile", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/admin/custom-site-admin-profile")>()
  return {
    ...actual,
    getCustomSiteAdminProfile: (key: string | null) => {
      const profile = actual.getCustomSiteAdminProfile(key)
      return h.hide ? { ...profile, hideShareActions: true } : profile
    },
  }
})

vi.mock("@/lib/tenant", () => ({
  resolvePublicRequestTenant: async () => ({
    ...h.tenant,
    name: "Entreprise",
    status: "ACTIVE",
    bookingMode: "LIVE",
    onboardingIntent: "public_page",
    brandPrimary: null,
    logoUrl: null,
    siteContent: null,
  }),
  tenantAcceptsBookings: () => true,
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/public-contact", () => ({
  getPublicContact: async () => ({ name: "Entreprise", phone: null, email: null, website: null, city: "Lyon" }),
}))
vi.mock("@/lib/booking/location", () => ({
  getLocationConfig: async () => ({ mobileEnabled: true, workshopEnabled: false }),
}))
vi.mock("@/lib/notifications/review-resolver", () => ({ resolveTenantReviewLink: async () => null }))

import { loadPublicDigitalCard } from "@/lib/digital-card.server"

const bookHref = async () => {
  const action = (await loadPublicDigitalCard())!.actions.find((a) => a.key === "book")
  return action!.href
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.fr")
  h.tenant = { id: 1, slug: "alpha", customSiteKey: null }
  h.hide = false
})

describe("L108 « Réserver » de la carte", () => {
  it("Cleanyzer : page de réservation de son site, jamais /r", async () => {
    h.tenant = { id: 2, slug: "cleanyzer", customSiteKey: "cleanyzer" }
    expect(await bookHref()).toBe("https://www.cleanyzer.fr/reservation")
  })

  it("entreprise standard : lien de réservation /r/<slug>", async () => {
    expect(await bookHref()).toBe("https://www.detailflow.fr/r/alpha")
  })

  it("autre site sur mesure sans partage masqué : /r/<slug>", async () => {
    h.tenant = { id: 4, slug: "delta", customSiteKey: "autre-site" }
    expect(await bookHref()).toBe("https://www.detailflow.fr/r/delta")
  })

  it("tenant B : son propre slug, rien du tenant A", async () => {
    h.tenant = { id: 3, slug: "bravo", customSiteKey: null }
    const href = await bookHref()
    expect(href).toBe("https://www.detailflow.fr/r/bravo")
    expect(href).not.toMatch(/alpha|cleanyzer/)
  })
})

describe("L108 règle d'affichage selon le profil", () => {
  it("seul Cleanyzer masque le partage ; profil standard et site sur mesure sans masquage le gardent", async () => {
    const { getCustomSiteAdminProfile } = await import("@/lib/admin/custom-site-admin-profile")
    expect(getCustomSiteAdminProfile(null).hideShareActions).toBe(false)
    expect(getCustomSiteAdminProfile("autre-site").hideShareActions).toBe(false)
    expect(getCustomSiteAdminProfile("cleanyzer").hideShareActions).toBe(true)
  })

  it("profil standard : le bloc « Lien et QR code » reste trouvable ; Cleanyzer ne l'a plus", async () => {
    const { searchSettings } = await import("@/lib/admin/settings-search")
    const labels = (key: string | null) => searchSettings("qr code", key, "public_page").map((r) => r.label)
    expect(labels(null)).toContain("Lien et QR code")
    expect(labels("autre-site")).toContain("Lien et QR code")
    expect(labels("cleanyzer")).not.toContain("Lien et QR code")
  })

  it("site sur mesure qui ne masque pas le partage : « Réserver » reste sur /r/<slug>", async () => {
    h.tenant = { id: 5, slug: "echo", customSiteKey: "autre-site" }
    expect(await bookHref()).toBe("https://www.detailflow.fr/r/echo")
  })

  it("profil autre que Cleanyzer avec hideShareActions vrai : « Réserver » va sur /reservation", async () => {
    h.hide = true
    h.tenant = { id: 6, slug: "foxtrot", customSiteKey: "autre-site" }
    const href = await bookHref()
    expect(href).toMatch(/\/reservation(\?|$)/)
    expect(href).not.toContain("/r/")
    expect(href).toContain("foxtrot")
  })
})
