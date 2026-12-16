import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
// Vitrine en ligne (hors écran de maintenance), seul cas où le balisage est émis.
vi.mock("@/lib/marketing/maintenance", () => ({ MARKETING_MAINTENANCE_ENABLED: false }))

import { GET } from "@/app/llms.txt/route"
import MarketingPage from "@/app/marketing/page"
import { getCommercialPlansAt, LAUNCH_PRICE_COPY, LAUNCH_PRICE_ENDS_AT }from "@/lib/pricing/plans"
import { INSTAGRAM_URL } from "@/lib/brand"
import { siteConfig } from "@/config/site"

const get = async (host: string) => {
  const res = await GET(new Request("https://x.test/llms.txt", { headers: { host } }))
  return { res, text: await res.text() }
}

describe("L190 llms.txt", () => {
  it("texte brut avec le prix de plans.ts, les liens et le contact", async () => {
    const { res, text } = await get("www.detailflow.fr")
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("text/plain")
    for (const plan of getCommercialPlansAt(new Date())) expect(text).toContain(plan.price)
    for (const p of ["/formation", "/nouveautes", "/partenaires"]) expect(text).toContain(`${siteConfig.seo.url}${p}`)
    expect(text).toContain(siteConfig.support.email)
    expect(text).not.toMatch(/\bIA\b|Claude/)
  })

  it("le prix suit la date (lancement puis normal)", async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date(LAUNCH_PRICE_ENDS_AT.getTime() + 1000))
      expect((await get("detailflow.fr")).text).toContain("49 €")
      vi.setSystemTime(new Date(LAUNCH_PRICE_ENDS_AT.getTime() - 1000))
      expect((await get("detailflow.fr")).text).toContain("39 €")
    } finally {
      vi.useRealTimers()
    }
  })

  it("pendant le lancement seulement : date limite et prix suivant annoncés", async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date(LAUNCH_PRICE_ENDS_AT.getTime() - 1000))
      const during = (await get("detailflow.fr")).text
      expect(during).toContain(LAUNCH_PRICE_COPY.guarantee)
      expect(during).toContain(LAUNCH_PRICE_COPY.next)
      vi.setSystemTime(new Date(LAUNCH_PRICE_ENDS_AT.getTime() + 1000))
      expect((await get("detailflow.fr")).text).not.toContain(LAUNCH_PRICE_COPY.guarantee)
    } finally {
      vi.useRealTimers()
    }
  })

  it("404 sur le domaine d'un pro", async () => {
    for (const host of ["www.spiritacs.com", "garage-a.detailflow.fr"]) {
      expect((await get(host)).res.status, host).toBe(404)
    }
  })
})

describe("L190 balisage de l'accueil", () => {
  it("offres aux prix de plans.ts, Instagram, ni note ni avis", () => {
    // Premier enfant du fragment : le <script> JSON-LD (aucun composant de la page n'est rendu).
    const children = (MarketingPage() as { props: { children: any[] } }).props.children
    const graph = JSON.parse(children[0].props.dangerouslySetInnerHTML.__html)["@graph"] as Array<Record<string, unknown>>
    const org = graph.find((n) => n["@type"] === "Organization")!
    const app = graph.find((n) => n["@type"] === "SoftwareApplication")!
    expect(org.sameAs).toEqual([INSTAGRAM_URL])
    expect(INSTAGRAM_URL).toBe("https://www.instagram.com/detailfl0w/")
    const offers = app.offers as Array<{ price: string; priceCurrency: string }>
    expect(offers.map((o) => o.price)).toEqual(
      getCommercialPlansAt(new Date()).map((p) => (p.monthlyPriceCents / 100).toFixed(2)),
    )
    expect(offers.every((o) => o.priceCurrency === "EUR")).toBe(true)
    // Prix mensuel hors taxes : jamais lisible comme un paiement unique TTC.
    for (const o of app.offers as Array<{ price: string; priceSpecification: unknown }>) {
      expect(o.priceSpecification).toEqual({
        "@type": "UnitPriceSpecification",
        price: o.price,
        priceCurrency: "EUR",
        unitCode: "MON",
        valueAddedTaxIncluded: false,
      })
    }
    expect(JSON.stringify(graph)).not.toMatch(/aggregateRating|"review"/)
  })
})
