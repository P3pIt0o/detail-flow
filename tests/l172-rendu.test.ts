import { createElement } from "react"
import { renderToReadableStream } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

/** L172 — rendu des écrans de l'espace partenaire (vrais composants, données d'exemple). */
const state = vi.hoisted(() => ({ signedIn: true }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth-client", () => ({ authClient: {}, signOut: async () => {} }))
vi.mock("@/lib/shop/partner-guard", () => ({
  requirePartner: async () => (state.signedIn ? { partnerId: 1, partnerName: "Marque exemple", userId: "u" } : null),
}))
const offer = (id: number, name: string, status: string) => ({
  status,
  offer: {
    id,
    partnerId: 1,
    partnerName: "Marque exemple",
    category: "lavage",
    name,
    imagePathname: null,
    publicPriceCents: null,
    memberPriceCents: null,
    discountBps: null,
    promoCode: "EXEMPLE",
    url: "https://marque.example/article",
    endsOn: null,
  },
})
vi.mock("@/lib/shop/partner", () => ({
  listPartnerOffers: async () => [
    offer(1, "Shampoing", "Visible"),
    offer(2, "Nettoyant jantes", "Masqué"),
    offer(3, "Microfibre", "Offre terminée"),
  ],
  getPartnerResults: async () => ({
    detailers: 24,
    total: [12, 41, 58],
    products: [{ id: 2, name: "Nettoyant jantes", clicks: [null, 8, 11] }],
  }),
}))

import PartnerPage from "@/app/partenaire/page"

async function render(params: { onglet?: string; error?: string }) {
  const element = await PartnerPage({ searchParams: Promise.resolve(params) })
  const stream = await renderToReadableStream(createElement(() => element))
  await stream.allReady
  return new Response(stream).text()
}

beforeEach(() => {
  state.signedIn = true
})

describe("L172 — écrans", () => {
  it("vitrine : états des articles, compte des visibles, demande de modification", async () => {
    const html = await render({})
    for (const text of ["Ma vitrine", "Visible", "Masqué", "Offre terminée", "Demander une modification"]) {
      expect(html).toContain(text)
    }
    expect(html).toMatch(/href="mailto:[^"]+subject=Modification/)
  }, 60_000)

  it("résultats : tableau avec « moins de 3 »", async () => {
    const html = await render({ onglet: "resultats" })
    expect(html).toContain("moins de 3")
    expect(html).toContain("Tous vos articles")
  }, 60_000)

  it("sans session : seulement le formulaire de connexion, lien expiré signalé", async () => {
    state.signedIn = false
    const html = await render({ error: "INVALID_TOKEN" })
    expect(html).toContain("Recevoir mon lien")
    expect(html).toContain("expiré")
    expect(html).not.toContain("Marque exemple")
  }, 60_000)
})
