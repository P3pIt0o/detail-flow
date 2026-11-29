import { describe, expect, it } from "vitest"
import { isSettingsTabHidden } from "@/lib/admin/custom-site-admin-profile"
import { findCategoryByTab, getVisibleSettingsCategories } from "@/lib/admin/settings-nav"
import { searchSettings } from "@/lib/admin/settings-search"

const HREF = "/admin/parametres?tab=digital-card"
const hrefs = (q: string, site?: string) => searchSettings(q, site).map((r) => r.href)

describe("L118 — carte digitale dans les Paramètres de L97", () => {
  it("rangée dans « Ma page de réservation »", () => {
    expect(findCategoryByTab("digital-card")).toMatchObject({ id: "site", label: "Ma page de réservation" })
  })

  it("booking_only : demandes spéciales et carte digitale", () => {
    const site = getVisibleSettingsCategories(null, "booking_only").find((c) => c.id === "site")
    expect(site?.subTabs.map((t) => t.value)).toEqual(["custom-requests", "digital-card"])
  })

  it("tenant standard : la recherche mène à la carte", () => {
    expect(hrefs("carte digitale").some((h) => h.startsWith(HREF))).toBe(true)
  })

  // L124 : la carte est aussi pour les sites sur mesure (remplace le masquage L118).
  it.each(["carte digitale", "qr code", "vcard"])("Spirit ACS : « %s » propose la carte", (q) => {
    expect(hrefs(q, "spirit-acs").some((h) => h.startsWith(HREF))).toBe(true)
  })

  it("Cleanyzer : onglet et adresse directe", () => {
    const tabs = getVisibleSettingsCategories("cleanyzer").flatMap((c) => c.subTabs.map((t) => t.value))
    expect(tabs).toContain("digital-card")
    expect(findCategoryByTab("digital-card", "cleanyzer")).not.toBeNull()
    expect(isSettingsTabHidden("cleanyzer", "digital-card")).toBe(false)
  })

  it.each(["carte digitale", "qr code", "vcard"])("Cleanyzer : « %s » propose la carte", (q) => {
    expect(hrefs(q, "cleanyzer").some((h) => h.startsWith(HREF))).toBe(true)
  })

  it.each([null, "rozan", "justclean"])("autre tenant (%s) : la carte reste accessible", (key) => {
    expect(findCategoryByTab("digital-card", key)).not.toBeNull()
    expect(isSettingsTabHidden(key, "digital-card")).toBe(false)
  })
})
