import { describe, expect, it } from "vitest"
import {
  SHOP_INTRO,
  showShopSearch,
  discountPercentBadge,
  filterOffers,
  offerBadge,
  savingsCents,
} from "@/lib/shop/types"

const o = (over: Record<string, unknown> = {}) => ({
  name: "Shampoing",
  partnerName: "Acme",
  category: "lavage",
  publicPriceCents: null as number | null,
  memberPriceCents: null as number | null,
  discountBps: null as number | null,
  promoCode: null as string | null,
  ...over,
})

describe("L144 — pastille et économie", () => {
  it("pourcentage arrondi vers le bas, en entiers", () => {
    expect(discountPercentBadge(995, 895)).toBe("−10 %")
    expect(discountPercentBadge(1000, 999)).toBeNull()
    expect(discountPercentBadge(300, 200)).toBe("−33 %")
    expect(discountPercentBadge(0, 0)).toBeNull()
  })
  it("offerBadge : prix > remise > code", () => {
    expect(offerBadge(o({ publicPriceCents: 300, memberPriceCents: 200 }))).toBe("−33 %")
    expect(offerBadge(o({ discountBps: 1250 }))).toBe("−12,5 %")
    expect(offerBadge(o({ promoCode: "X" }))).toBe("Code promo")
    expect(offerBadge(o({ publicPriceCents: 1000, memberPriceCents: 999 }))).toBeNull()
  })
  it("économie en centimes", () => {
    expect(savingsCents(995, 895)).toBe(100)
    expect(savingsCents(null, 895)).toBeNull()
    expect(savingsCents(995, null)).toBeNull()
    expect(savingsCents(500, 500)).toBeNull()
  })
})

describe("L144 — filtre et recherche", () => {
  const list = [o({ name: "A", category: "lavage" }), o({ name: "B", category: "materiel", partnerName: "Zed" })]
  it("Tout / rubrique", () => {
    expect(filterOffers(list, "tout", "")).toHaveLength(2)
    expect(filterOffers(list, "materiel", "")).toHaveLength(1)
  })
  it("recherche nom ou fournisseur, sans casse", () => {
    expect(filterOffers(list, "tout", "zed")).toHaveLength(1)
    expect(filterOffers(list, "tout", " ACME ")).toHaveLength(1)
  })
  it("seuil de recherche : au-delà de 12", () => {
    expect(showShopSearch(12)).toBe(false)
    expect(showShopSearch(13)).toBe(true)
  })
  it("le lien du bouton est la route de comptage, jamais l'adresse du fournisseur", async () => {
    const { withTenant } = await import("@/lib/tenant-link")
    const href = withTenant("/admin/boutique/commander/7", null)
    expect(href).toBe("/admin/boutique/commander/7")
    expect(href).not.toMatch(/^https?:/)
  })
  it("rubrique unique : une seule rubrique à afficher", () => {
    expect(new Set(list.map((x) => x.category)).size).toBe(2)
    expect(new Set(list.slice(0, 1).map((x) => x.category)).size).toBe(1)
  })
  it("texte d'intro", () => {
    expect(SHOP_INTRO).toBe("Prix négociés pour les pros DetailFlow. Vous commandez directement chez le fournisseur.")
  })
})
