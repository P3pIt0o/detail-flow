// L184 : corrections des revues (zone Spirit, tournures, champs sans effet, notes d'origine).
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { MAX_NOTE, defaultPrices, validatePrice, type PriceLine, type SitePrice, type SitePrices } from "@/lib/custom-sites/prices"
import { CLZ_PRICE_LINES, buildClzContent } from "@/components/custom-sites/cleanyzer/prices"
import { buildClzFaq } from "@/components/custom-sites/cleanyzer/faq-content"
import { SPIRIT_PRICE_LINES } from "@/components/custom-sites/spirit-acs/prices"
import * as seo from "@/components/custom-sites/spirit-acs/seo-content"
import * as flow from "@/components/custom-sites/spirit-acs/configurator/flow-data"
import { SpiritZone } from "@/components/custom-sites/spirit-acs/spirit-zone"

const set = (lines: PriceLine[], changes: Record<string, Partial<SitePrice>>): SitePrices => {
  const prices = defaultPrices(lines)
  for (const [key, change] of Object.entries(changes)) {
    expect(prices[key], key).toBeDefined()
    prices[key] = { ...prices[key], ...change }
  }
  return prices
}
const spirit = (changes: Record<string, Partial<SitePrice>>) =>
  set(SPIRIT_PRICE_LINES, Object.fromEntries(Object.entries(changes).map(([id, c]) => [`spirit-acs:${id}`, c])))
const spiritText = (prices: SitePrices) =>
  JSON.stringify([seo.buildSpiritServices(prices), seo.buildSpiritFaq(prices), flow.buildFamilies(prices)])
const clzText = (prices: SitePrices) => {
  const c = buildClzContent(prices)
  return JSON.stringify([c.interieur, c.exterieur, c.interieurOptions, c.exterieurOptions, c.textile, c.supplements, c.km])
}
const from = { priceKind: "a_partir_de" as const }

describe("L184 — revues", () => {
  it("S1 : la zone de l'accueil Spirit affiche le tarif au km saisi", () => {
    const html = renderToStaticMarkup(createElement(SpiritZone, { cities: [], prices: spirit({ km: { priceCents: 90 } }) }))
    expect(html).toContain("0,90 €/km")
    expect(html).not.toContain("0,70")
  })

  it("S2 : « à partir de » ne se double jamais", () => {
    const ids = ["fauteuil", "chaise", "etriers", "canape-2", "canape-5", "combo-citadine", "combo-monospace7"]
    const text = spiritText(spirit(Object.fromEntries(ids.map((id) => [id, from]))))
    expect(text).not.toMatch(/(\bà|\bde|dès) à partir de/)
    expect(text).not.toContain("tarif ferme")
    expect(text).toContain("Un fauteuil est à partir de 50 €")

    const clz = set(CLZ_PRICE_LINES, {
      "cleanyzer:textile-canape-2-3": { priceKind: "a_partir_de" },
      "cleanyzer:textile-canape-5": { priceKind: "exact" },
    })
    const faq = JSON.stringify(buildClzFaq(clz))
    expect(faq).not.toMatch(/(\bà|\bde) à partir de/)
    expect(faq).toContain("5 places et plus à 150 €")
  })

  it.each([
    ["Spirit", SPIRIT_PRICE_LINES, spiritText],
    ["Cleanyzer", CLZ_PRICE_LINES, clzText],
  ])("M1 %s : une note n'est proposée que si le site l'affiche", (_site, lines, published) => {
    const wrong = lines.filter((l) => {
      const marker = `[${l.key}]`
      return published(set(lines, { [l.key]: { note: marker } })).includes(marker) === Boolean(l.noNote)
    })
    expect(wrong.map((l) => l.key)).toEqual([])
  })

  it("M1 : types de prix sans effet refusés", () => {
    const line = (key: string) => CLZ_PRICE_LINES.find((l) => l.key === `cleanyzer:${key}`)!
    const save = (key: string, priceKind: SitePrice["priceKind"]) =>
      validatePrice(line(key), { priceCents: 100, priceKind, note: "" }).ok
    for (const key of ["option-revernissage-max", "option-duo-ozone-vapeur-barre"]) {
      expect([save(key, "exact"), save(key, "a_partir_de"), save(key, "sur_devis")]).toEqual([true, false, false])
    }
    expect([save("option-revernissage-min", "a_partir_de"), save("option-revernissage-min", "sur_devis")]).toEqual([false, true])
  })

  it("M2 : la note d'un entretien s'ajoute après les montants", () => {
    const note = seo
      .getSpiritService("nettoyage-automobile", spirit({ "mensuel-citadine": { note: "Sur rendez-vous." } }))!
      .formules!.find((f) => f.label.startsWith("Entretien régulier"))!.note
    expect(note).toBe("Mensuel 90 € · Bimestriel 110 €. Sur rendez-vous.")
  })

  it("M3 : la note d'origine est préremplie, suit les prix et peut être vidée", () => {
    const published = spiritText(defaultPrices(SPIRIT_PRICE_LINES))
    for (const l of [...SPIRIT_PRICE_LINES, ...CLZ_PRICE_LINES]) {
      expect(l.def.note.length, l.key).toBeLessThanOrEqual(MAX_NOTE)
      if (l.key.startsWith("spirit-acs:") && l.def.note) expect(published, l.key).toContain(JSON.stringify(l.def.note).slice(1, -1))
    }
    const def = (id: string) => SPIRIT_PRICE_LINES.find((l) => l.key === `spirit-acs:${id}`)!.def.note
    expect(def("etriers")).toBe("270 € avec sticker/logo.")
    expect(def("chaises-5")).toBe("15 € par chaise.")
    // Note préremplie laissée telle quelle : le montant cité suit l'autre ligne.
    expect(spiritText(spirit({ "etriers-sticker": { priceCents: 28000 } }))).toContain("280 € avec sticker/logo.")
    expect(spiritText(spirit({ etriers: { note: "" } }))).not.toContain("270 € avec sticker/logo.")
  })

  it("« sur devis » : les phrases suivent le prix saisi", () => {
    const ids = ["moteur", "echappement", "depose-covering", "textile-hydratation-cuir", "ppf", "passages-roues", "destickage"]
    const text = spiritText(spirit(Object.fromEntries(ids.map((id) => [id, { priceCents: 4000, priceKind: "exact" as const }]))))
    expect(text).not.toContain("réalisés sur devis")
    expect(text).not.toContain("établies sur devis après analyse")
    expect(text).not.toContain("Hydratation du cuir en complément : sur devis")
    expect(text).not.toContain("personnalisation sont établies sur devis")
    expect(text).not.toContain("établie sur devis après analyse de l'état du covering")
  })

  it("prix barré masqué s'il n'est pas supérieur au prix", () => {
    const prices = set(CLZ_PRICE_LINES, { "cleanyzer:option-duo-ozone-vapeur": { priceCents: 9500 } })
    const duo = buildClzContent(prices).interieurOptions.find((o) => o.key === "duo-ozone-vapeur")!
    expect(duo.priceLabel).toBe("95 €")
  })
})
