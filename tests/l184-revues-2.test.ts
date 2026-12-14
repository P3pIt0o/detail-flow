// L184 : corrections de la deuxième revue (avertissement, notes recalculées, écran, mineurs).
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  site: "rozan",
  saved: [] as { note: string }[],
  rows: [] as { cle: string; priceCents: number; priceKind: string; note: string }[],
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/tenant", () => ({ getCurrentTenant: async () => null }))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({ tenant: { id: 1, slug: "a", status: "ACTIVE", customSiteKey: state.site } }),
}))
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({ from: () => ({ where: async () => state.rows }) }),
    insert: () => ({
      values: (v: { note: string }) => ({ onConflictDoUpdate: async () => void state.saved.push(v) }),
    }),
  },
}))

import SitePricesPage from "@/app/admin/(dashboard)/prix-site/page"
import { saveSitePrice } from "@/app/admin/(dashboard)/prix-site/actions"
import { SitePricesEditor } from "@/components/admin/site-prices-editor"
import { defaultPrices, shownNote, type SitePrice } from "@/lib/custom-sites/prices"
import { CLZ_PRICE_LINES, buildClzContent } from "@/components/custom-sites/cleanyzer/prices"
import { SPIRIT_PRICE_LINES } from "@/components/custom-sites/spirit-acs/prices"
import * as flow from "@/components/custom-sites/spirit-acs/configurator/flow-data"

const spirit = (changes: Record<string, Partial<SitePrice>> = {}) => {
  const prices = defaultPrices(SPIRIT_PRICE_LINES)
  for (const [id, c] of Object.entries(changes)) prices[`spirit-acs:${id}`] = { ...prices[`spirit-acs:${id}`], ...c }
  return prices
}
const line = (id: string) => SPIRIT_PRICE_LINES.find((l) => l.key === `spirit-acs:${id}`)!

beforeEach(() => {
  state.saved = []
  state.rows = []
})

describe("L184 — revues, deuxième passe", () => {
  it.each(["cleanyzer", "rozan"])("%s : l'écran avertit que la réservation calcule à part", async (site) => {
    state.site = site
    const html = renderToStaticMarkup(await SitePricesPage())
    expect(html).toContain("Mes prestations")
    expect(html).not.toContain("partout")
  })

  it("spirit-acs : pas de renvoi vers « Mes prestations », absente de son menu", async () => {
    state.site = "spirit-acs"
    expect(renderToStaticMarkup(await SitePricesPage())).not.toContain("Mes prestations")
  })

  it.each(["Ma note", ""])("une note enregistrée (%j) survit à un changement de prix", async (note) => {
    state.site = "spirit-acs"
    state.rows = [{ cle: "spirit-acs:chaises-5", priceCents: 1500, priceKind: "a_partir_de", note }]
    const res = await saveSitePrice({ cle: "spirit-acs:chaises-5", priceKind: "a_partir_de", amount: "18", note })
    expect(res.ok).toBe(true)
    expect(state.saved[0].note).toBe(note)
  })

  it("la note montrée à l'écran suit les prix saisis", () => {
    const prices = spirit({
      "etriers-sticker": { priceCents: 30000 },
      "chaises-5": { priceCents: 1800 },
      "moto-visiere": { priceCents: 2500 },
      moteur: { priceCents: 4000, priceKind: "exact" },
    })
    expect(shownNote(line("etriers"), prices)).toBe("300 € avec sticker/logo.")
    expect(shownNote(line("chaises-5"), prices)).toBe("18 € par chaise.")
    expect(shownNote(line("moto-nettoyage"), prices)).toContain("visière casque (~1 an) 25 €")
    expect(shownNote(line("moteur"), prices)).toBe("")
    expect(shownNote(line("etriers"), spirit({ etriers: { note: "Ma note" } }))).toBe("Ma note")
  })

  it("enregistrer sans toucher la note ne la fige pas", async () => {
    state.site = "spirit-acs"
    const res = await saveSitePrice({ cle: "spirit-acs:chaises-5", priceKind: "a_partir_de", amount: "18", note: "15 € par chaise." })
    expect(res.ok).toBe(true)
    expect(state.saved[0].note).toBe(line("chaises-5").def.note)
  })

  it("écran : en-têtes de colonnes comme la maquette", () => {
    const html = renderToStaticMarkup(createElement(SitePricesEditor, { lines: SPIRIT_PRICE_LINES, prices: spirit() }))
    for (const title of ["Ligne", "Montant (€)", "Type", "Note"]) expect(html).toContain(`<span>${title}</span>`)
  })

  it("mineurs : kilomètre exact, fourchette inversée, « à partir de » gardé au polissage", () => {
    expect(CLZ_PRICE_LINES.find((l) => l.key === "cleanyzer:supplement-km" || l.noQuote)!.kinds).toEqual(["exact"])
    const prices = defaultPrices(CLZ_PRICE_LINES)
    const min = "cleanyzer:option-revernissage-min"
    prices[min] = { ...prices[min], priceCents: 900000 }
    expect(JSON.stringify(buildClzContent(prices))).toContain("à partir de 9000 €")
    const families = JSON.stringify(flow.buildFamilies(spirit({ "polissage-1-citadine": { priceKind: "a_partir_de" } })))
    expect(families).toContain("Citadine à partir de 299 €")
  })
})
