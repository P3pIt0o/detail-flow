import { beforeEach, describe, expect, it, vi } from "vitest"
import { getCustomSiteAdminProfile } from "@/lib/admin/custom-site-admin-profile"
import { buildAdminNav, buildMainNav, buildPlusGroups } from "@/lib/admin/nav"
import { findCategoryByTab } from "@/lib/admin/settings-nav"

const { redirectMock, memberMock } = vi.hoisted(() => ({
  redirectMock: vi.fn((_url: string) => {
    throw new Error("NEXT_REDIRECT")
  }),
  memberMock: vi.fn(),
}))
vi.mock("next/navigation", () => ({
  redirect: redirectMock,
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND")
  },
}))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: memberMock,
  requireAdminCompanyId: vi.fn(async () => 1),
  requireAdmin: memberMock,
}))
vi.mock("server-only", () => ({}))

const HIDDEN = ["/admin/page-publique", "/admin/ma-reservation", "/admin/site-personnalise"]
const INTENTS = ["booking_only", "public_page", null] as const
const MODES = [null, "link", "widget"] as const

const hrefs = (customSiteKey: string | null, intent: (typeof INTENTS)[number] = null, mode: (typeof MODES)[number] = null) => {
  const opts = { intent, customSiteKey, bookingDistributionMode: mode }
  return [
    ...buildMainNav().map((i) => i.href),
    ...buildAdminNav(opts).map((i) => i.href),
    ...buildPlusGroups(opts).flatMap((g) => g.items.map((i) => i.href)),
  ]
}

const pages = [
  ["ma-reservation", () => import("@/app/admin/(dashboard)/ma-reservation/page")],
  ["site-personnalise", () => import("@/app/admin/(dashboard)/site-personnalise/page")],
  ["page-publique", () => import("@/app/admin/page-publique/page")],
] as const

/** Redirections de la page pour le tenant CONNECTÉ ; `param` = valeur venue de l'adresse. */
async function redirects(load: () => Promise<{ default: unknown }>, customSiteKey: string | null, param: string) {
  const tenant = { id: 1, slug: "demo", customSiteKey, status: "ACTIVE", onboardingIntent: null }
  memberMock.mockResolvedValue({ tenant, company: tenant, companyId: 1, role: "OWNER", isSuperAdmin: false })
  const Page = (await load()).default as (p: unknown) => Promise<unknown>
  await Page({ searchParams: Promise.resolve({ tenant: param }) }).catch(() => {})
  return redirectMock.mock.calls.map(([url]) => String(url)).filter((u) => u.startsWith("/admin/parametres"))
}

beforeEach(() => {
  redirectMock.mockClear()
  memberMock.mockReset()
})

// Le premier import d'une page est lent sur un PC chargé : une redirection tardive fausserait le test suivant.
describe("L161 — admin Spirit allégé", { timeout: 120_000 }, () => {
  it("C1 : éléments masqués absents du menu et de « Plus »", () => {
    for (const intent of INTENTS) {
      for (const mode of MODES) {
        for (const route of HIDDEN) expect(hrefs("spirit-acs", intent, mode)).not.toContain(route)
      }
    }
    for (const item of getCustomSiteAdminProfile("spirit-acs").hiddenRoutes) expect(item.reason.length).toBeGreaterThan(10)
  })

  it.each(pages)("C1 : %s, adresse directe renvoyée aux paramètres", async (_name, load) => {
    expect(await redirects(load, "spirit-acs", "demo")).toEqual(["/admin/parametres?tenant=demo"])
  })

  it("C2 : entrées et onglets conservés toujours accessibles", () => {
    for (const route of [
      "/admin",
      "/admin/calendrier",
      "/admin/mon-agenda",
      "/admin/clients",
      "/admin/factures",
      "/admin/export",
      "/admin/analyse",
      "/admin/demandes",
      "/admin/leads",
      "/admin/parametres",
      "/admin/abonnement",
      "/admin/blog",
      "/admin/prix-site",
      "/admin/referencement",
    ]) {
      expect(hrefs("spirit-acs")).toContain(route)
    }
    for (const tab of ["business", "site", "gallery", "reviews", "invoicing", "digital-card", "security", "data", "support"]) {
      expect(findCategoryByTab(tab, "spirit-acs"), tab).not.toBeNull()
    }
    // Seule la « Page publique » quitte le menu : tout le reste est celui d'un tenant à site sur mesure inconnu.
    const profile = getCustomSiteAdminProfile("spirit-acs")
    expect(profile.hiddenRoutes.map((h) => h.route)).toEqual(HIDDEN)
    expect(profile.menuOnlyHiddenRoutes).toEqual([])
    expect(profile.hiddenSettingsTabs).toEqual([])
    expect(profile.hiddenOnboardingSteps).toEqual([])
    expect(profile.hideShareActions).toBe(false)
    expect(profile.hideStandardSiteContent).toBe(false)
  })

  it("C3 : tenant B sans site sur mesure et Cleanyzer inchangés", () => {
    expect(getCustomSiteAdminProfile(null).hiddenRoutes).toEqual([])
    expect(hrefs(null)).toContain("/admin/page-publique")
    expect(getCustomSiteAdminProfile("cleanyzer").hiddenRoutes.map((h) => h.route)).toEqual(HIDDEN)
    expect(getCustomSiteAdminProfile("cleanyzer").hideShareActions).toBe(true)
  })

  it.each(pages)("C3/C4 : %s, la clé vient du tenant connecté, jamais de l'adresse", async (_name, load) => {
    expect(await redirects(load, null, "spirit-acs")).toEqual([])
    expect(memberMock).toHaveBeenCalled()
  })
})
