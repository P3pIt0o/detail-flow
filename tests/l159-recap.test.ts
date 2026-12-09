import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { StepContact } from "@/components/booking-v2/step-contact"
import { StepVehicle } from "@/components/booking-v2/step-vehicle"
import { formatPriceCompact, placesUsed, serviceKind, washServices, withServiceKinds, type V2Vehicle } from "@/lib/booking/v2"

const svc = (id: number, categoryId: number, name: string, slug: string) => ({ id, categoryId, name, slug, description: null, image: null, basePriceCents: 5000, durationMin: 60 })
const services = [svc(1, 1, "Intérieur Éco", "interieur-eco"), svc(2, 1, "Intérieur Excellence", "interieur-excellence")]
const options = [{ id: 7, name: "Rénovation des phares", slug: "renovation-phares", description: null, priceCents: 6000, durationMin: 30 }]
const vehicleTypes = [
  { id: 10, name: "Citadine", slug: "citadine", description: null, examples: null },
  { id: 11, name: "SUV", slug: "suv", description: null, examples: null },
]
const priceMap = { "1-10": { priceCents: 5000, durationMin: 60 }, "2-11": { priceCents: 16500, durationMin: 180 } }
const veh = (uid: string, extra: Partial<V2Vehicle>): V2Vehicle => ({ uid, vehicleTypeId: 10, brand: "A", model: "B", optionIds: [], extraServiceIds: [], ...extra })
const vehicles = [veh("a", { vehicleTypeId: 11, serviceId: 2, optionIds: [7] }), veh("b", { extraServiceIds: [] })]
const noop = () => {}

function recap(extra: Record<string, unknown> = {}) {
  return renderToStaticMarkup(
    createElement(StepContact, {
      contact: { firstName: "", lastName: "", email: "", phone: "", notes: "" },
      onContact: noop,
      serviceId: 1,
      vehicles,
      services,
      vehicleTypes,
      options,
      priceMap,
      date: null,
      startTime: null,
      address: "",
      travelFeeCents: 0,
      durationMin: 240,
      subtotalCents: 26900,
      totalCents: 26900,
      paymentPlan: "on_site",
      depositType: "none",
      depositValue: 0,
      promo: { input: "", onInput: noop, applied: null, error: null, loading: false, onApply: noop, onClear: noop },
      remember: false,
      onRemember: noop,
      error: null,
      perVehicleService: true,
      headlightDiscount: true,
      ...extra,
    }),
  ).replace(/[  ]/g, " ")
}
const price = (cents: number) => formatPriceCompact(cents).replace(/[  ]/g, " ")

describe("L159 — récapitulatif avec une formule par véhicule", () => {
  it("nomme la formule de chaque véhicule et donne un prix par véhicule, remise phares comprise", () => {
    const html = recap()
    expect(html).toContain("Intérieur Excellence")
    expect(html).toContain("Intérieur Éco")
    expect(html).not.toContain(">Prestation</dt>")
    expect(html).toContain(price(16500 + 6000 - 600))
    expect(html).toContain(price(5000))
    expect(html).toContain("(−10 %)")
  })

  it("une prestation ajoutée égale à la formule commune reste affichée sur l'autre véhicule", () => {
    const html = recap({ vehicles: [veh("a", { serviceId: 2, extraServiceIds: [1] })] })
    expect(html).toMatch(/Prestations ajoutées<\/dt><dd[^>]*>Intérieur Éco/)
  })

  it("sans formule par véhicule : ligne « Prestation » inchangée", () => {
    const html = recap({ perVehicleService: false, headlightDiscount: false, vehicles: [veh("a", {})] })
    expect(html).toContain(">Prestation</dt>")
    expect(html).not.toContain(">Formule</dt>")
  })
})

describe("L159 — étape véhicule", () => {
  const step = (extra: Record<string, unknown>) =>
    renderToStaticMarkup(
      createElement(StepVehicle, { vehicles, vehicleTypes, options, services, priceMap, serviceId: 1, suggestions: [], onSuggestion: noop, maxVehicles: 5, onChange: noop, ...extra }),
    )

  it("véhicules côte à côte sur ordinateur, seulement en formule par véhicule", () => {
    expect(step({ perVehicleService: true })).toContain("lg:grid-cols-2")
    expect(step({})).not.toContain("lg:grid-cols-2")
  })

  it("formule affichée une seule fois : dans la liste « Formule », sans ligne répétée dessous", () => {
    const horsListes = (html: string) => html.replace(/<select[\s\S]*?<\/select>/g, "")
    const one = [veh("a", { vehicleTypeId: 11, serviceId: 2 })]
    expect(step({ vehicles: one, perVehicleService: true })).toContain("Intérieur Excellence")
    expect(horsListes(step({ vehicles: one, perVehicleService: true }))).not.toContain("Intérieur Excellence")
    // Sans formule par véhicule, la ligne de la prestation reste la seule trace : inchangée.
    expect(horsListes(step({ vehicles: [veh("a", {})] }))).toContain("Intérieur Éco")
  })

  it("incitation -10 % affichée aussi en widget (sans formule par véhicule)", () => {
    expect(step({ headlightDiscount: true })).toContain("avec une formule de lavage")
    expect(step({})).not.toContain("avec une formule de lavage")
  })

  it("les places sont comptées sur la formule propre au véhicule", () => {
    expect(placesUsed([veh("a", { serviceId: 2, extraServiceIds: [1] })], 1)).toBe(2)
  })
})

describe("L159 — Intérieur / Extérieur par catégorie", () => {
  const categories = [
    { id: 1, slug: "nettoyage-interieur", name: "Nettoyage intérieur" },
    { id: 2, slug: "nettoyage-exterieur", name: "Nettoyage extérieur" },
    { id: 3, slug: "nettoyage-textile", name: "Nettoyage textile" },
  ]

  it("une formule ajoutée par le pro est classée par sa catégorie ; le textile est exclu", () => {
    const list = [svc(1, 2, "Premium extérieur", "premium-2"), svc(2, 3, "Tapis", "interieur-tapis"), svc(3, 1, "Éco", "eco")]
    const kinded = withServiceKinds(list, categories)
    expect(kinded.map(serviceKind)).toEqual(["exterieur", null, "interieur"])
    expect(washServices(kinded).map((s) => s.id)).toEqual([1, 3])
  })

  it("catégorie absente ou sans rapport : repli sur le slug", () => {
    const list = [{ ...svc(1, 9, "Éco", "interieur-eco"), categoryId: null }, svc(2, 4, "Éco", "exterieur-eco")]
    expect(withServiceKinds(list, [{ id: 4, slug: "formules", name: "Formules" }]).map(serviceKind)).toEqual(["interieur", "exterieur"])
  })

  it("les pages publiques transmettent la même portée de remise que le serveur", () => {
    expect(readFileSync("app/r/[slug]/page.tsx", "utf8")).toContain("headlightDiscount={hasLineDiscounts(tenant.customSiteKey)}")
  })
})
