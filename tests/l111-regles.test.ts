import { describe, expect, it } from "vitest"
import { buildPlusGroups } from "@/lib/admin/nav"
import { NAV_ICONS } from "@/components/admin/nav-icons"
import {
  SHOP_INTRO,
  bpsToInput,
  centsToInput,
  formatDiscount,
  formatEndsOn,
  groupOffersByCategory,
  isOfferVisible,
  isShopImagePath,
  parseEurosToCents,
  parsePercentToBps,
  shopToday,
  validateOfferInput,
  type ShopOfferInput,
} from "@/lib/shop/types"

/** L111 — règles pures de la boutique partenaires. */

const base: ShopOfferInput = {
  partnerId: 1,
  category: "lavage",
  name: "Produit",
  url: "https://partenaire.example/produit?ref=df",
  imagePathname: null,
  publicPriceCents: 2490,
  memberPriceCents: 1990,
  discountBps: null,
  promoCode: null,
  endsOn: null,
}

describe("L111 — visibilité d'une offre", () => {
  const on = { active: true, partnerActive: true }
  it("date de fin : visible la veille et le jour même, masquée le lendemain", () => {
    expect(isOfferVisible({ ...on, endsOn: "2026-12-31" }, "2026-12-30")).toBe(true)
    expect(isOfferVisible({ ...on, endsOn: "2026-12-31" }, "2026-12-31")).toBe(true)
    expect(isOfferVisible({ ...on, endsOn: "2026-12-31" }, "2027-01-01")).toBe(false)
    expect(isOfferVisible({ ...on, endsOn: null }, "2030-01-01")).toBe(true)
  })
  it("produit ou partenaire désactivé : masqué", () => {
    expect(isOfferVisible({ active: false, partnerActive: true, endsOn: null }, "2026-12-01")).toBe(false)
    expect(isOfferVisible({ active: true, partnerActive: false, endsOn: null }, "2026-12-01")).toBe(false)
  })
  it("jour de Paris, pas celui du serveur", () => {
    // 23h30 UTC le 31/12 = déjà le 1er janvier à Paris.
    expect(shopToday(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01")
    expect(shopToday(new Date("2026-12-31T22:30:00Z"))).toBe("2026-12-31")
  })
})

describe("L111 — saisie d'une offre", () => {
  it("offre complète acceptée, adresse conservée telle quelle", () => {
    const r = validateOfferInput(base)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.url).toBe(base.url)
  })
  it.each([
    ["lien http", { url: "http://partenaire.example" }],
    ["lien javascript", { url: "javascript:alert(1)" }],
    ["lien avec identifiants", { url: "https://a:b@partenaire.example" }],
    ["lien vide", { url: "" }],
    ["aucun avantage", { memberPriceCents: null, discountBps: null, promoCode: null }],
    ["code vide seul", { memberPriceCents: null, discountBps: null, promoCode: "   " }],
    ["prix et remise ensemble", { memberPriceCents: 1990, discountBps: 1500 }],
    ["prix DetailFlow égal au prix public", { memberPriceCents: 2490 }],
    ["prix DetailFlow supérieur au prix public", { memberPriceCents: 3000 }],
    ["montant non entier", { memberPriceCents: 19.9 }],
    ["prix public non entier", { publicPriceCents: 24.9 }],
    ["prix nul", { memberPriceCents: 0 }],
    ["remise non entière", { memberPriceCents: null, discountBps: 12.5 }],
    ["remise de 100 %", { memberPriceCents: null, discountBps: 10000 }],
    ["rubrique inconnue", { category: "drop" }],
    ["nom vide", { name: "  " }],
    ["sans partenaire", { partnerId: 0 }],
    ["date invalide", { endsOn: "2026-02-30" }],
    ["photo hors dossier", { imagePathname: "visit-photos/company-1/x.jpg" }],
  ])("refusée : %s", (_label, patch) => {
    expect(validateOfferInput({ ...base, ...(patch as Partial<ShopOfferInput>) }).ok).toBe(false)
  })
  it("acceptée avec seulement une remise, ou seulement un code", () => {
    expect(validateOfferInput({ ...base, memberPriceCents: null, discountBps: 1500 }).ok).toBe(true)
    expect(validateOfferInput({ ...base, memberPriceCents: null, publicPriceCents: null, promoCode: "DF10" }).ok).toBe(true)
  })
  it("prix DetailFlow sans prix public accepté", () => {
    expect(validateOfferInput({ ...base, publicPriceCents: null }).ok).toBe(true)
  })
})

describe("L111 — conversions sans virgule flottante", () => {
  it("euros → centimes", () => {
    expect(parseEurosToCents("19,90")).toBe(1990)
    expect(parseEurosToCents("19.9")).toBe(1990)
    expect(parseEurosToCents("0,29")).toBe(29)
    expect(parseEurosToCents("1 234,56")).toBe(123456)
    expect(parseEurosToCents("")).toBeNull()
    expect(parseEurosToCents("19,999")).toBe("invalid")
    expect(parseEurosToCents("-5")).toBe("invalid")
    expect(parseEurosToCents("abc")).toBe("invalid")
  })
  it("pourcentage → points de base", () => {
    expect(parsePercentToBps("15")).toBe(1500)
    expect(parsePercentToBps("12,5")).toBe(1250)
    expect(parsePercentToBps("12,5 %")).toBe(1250)
    expect(parsePercentToBps("")).toBeNull()
    expect(parsePercentToBps("1,234")).toBe("invalid")
  })
  it("affichage et retour vers le formulaire", () => {
    expect(centsToInput(1990)).toBe("19,90")
    expect(centsToInput(5)).toBe("0,05")
    expect(bpsToInput(1500)).toBe("15")
    expect(bpsToInput(1250)).toBe("12,5")
    expect(bpsToInput(1205)).toBe("12,05")
    expect(formatDiscount(1250)).toBe("−12,5 %")
    expect(formatEndsOn("2026-12-31")).toBe("31/12/2026")
  })
})

describe("L111 — rubriques et photos", () => {
  it("ordre fixe, rubrique vide omise", () => {
    const g = groupOffersByCategory([
      { id: 1, category: "polissage" },
      { id: 2, category: "lavage" },
      { id: 3, category: "polissage" },
    ])
    expect(g.map((x) => [x.label, x.offers.map((o) => o.id)])).toEqual([
      ["Lavage", [2]],
      ["Polissage", [1, 3]],
    ])
  })
  it("chemins de photo", () => {
    expect(isShopImagePath("shop/products/photo-AbC123.jpg")).toBe(true)
    expect(isShopImagePath("shop/products/../secret.jpg")).toBe(false)
    expect(isShopImagePath("shop/products/a/b.jpg")).toBe(false)
    expect(isShopImagePath("invoice-logo/a.png")).toBe(false)
    expect(isShopImagePath(null)).toBe(false)
  })
  it("texte d'écran validé", () => {
    expect(SHOP_INTRO).toBe(
      "Offres de nos fournisseurs partenaires. La commande, le paiement et la livraison se font chez le partenaire.",
    )
  })
})

describe("L111 — menu « Plus »", () => {
  const tenants = [
    { intent: null, customSiteKey: null },
    { intent: null, customSiteKey: "spirit-acs" },
    { intent: null, customSiteKey: "cleanyzer", bookingDistributionMode: "widget" },
  ]
  const hrefs = (o: Parameters<typeof buildPlusGroups>[0]) => buildPlusGroups(o).flatMap((g) => g.items.map((i) => i.href))

  it.each(tenants)("sans offre (défaut) : aucune entrée Boutique ($customSiteKey)", (t) => {
    expect(hrefs(t)).not.toContain("/admin/boutique")
    expect(hrefs({ ...t, shop: false })).not.toContain("/admin/boutique")
  })
  it.each(tenants)("avec offre : Boutique dans « Mon activité », toutes formules ($customSiteKey)", (t) => {
    const g = buildPlusGroups({ ...t, shop: true }).find((x) => x.id === "activite")!
    const item = g.items.find((i) => i.href === "/admin/boutique")
    expect(item).toMatchObject({ label: "Boutique", icon: "shop" })
    expect(NAV_ICONS.shop).toBeTruthy()
  })
  it("placée juste après « Produits »", () => {
    const items = buildPlusGroups({ intent: null, customSiteKey: null, shop: true }).find((x) => x.id === "activite")!.items
    const i = items.findIndex((x) => x.href === "/admin/boutique")
    expect(items[i - 1].href).toBe("/admin/produits")
  })
})
