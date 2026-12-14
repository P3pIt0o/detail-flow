import { readFileSync } from "node:fs"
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

vi.mock("@/app/super-admin/boutique/actions", () =>
  Object.fromEntries(
    ["savePartner", "setPartnerActive", "saveProduct", "setProductActive", "grantPartnerAccess", "revokePartnerAccess"].map(
      (name) => [`${name}Action`, async () => null],
    ),
  ),
)
vi.mock("@vercel/blob/client", () => ({ upload: async () => ({}) }))

import PartnerPage from "@/app/partenaire/page"
import { PartnersSection } from "@/components/super-admin/shop-forms"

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
  it("vitrine : états des articles, demande de modification", async () => {
    const html = await render({})
    for (const text of ["Ma vitrine", "Visible", "Masqué", "Offre terminée", "Demander une modification"]) {
      expect(html).toContain(text)
    }
    expect(html).toMatch(/href="mailto:[^"]+subject=Modification/)
    expect(html).not.toMatch(/visibles? sur/)
  }, 60_000)

  it("résultats : tableau avec « moins de 3 »", async () => {
    const html = await render({ onglet: "resultats" })
    expect(html).toContain("moins de 3")
    expect(html).toContain("Tous vos articles")
    // Libellés de l'aperçu validé, sans ajout.
    for (const text of ["Clics vers votre site", "7 j", "Total", "Depuis le début"]) expect(html).toContain(text)
    for (const text of ["En tout", "Clics par article", "Les clics des detailers", "Vos propres visites"]) {
      expect(html).not.toContain(text)
    }
  }, 60_000)

  it("super-admin : les accès sont dans la carte de chaque partenaire", async () => {
    const element = createElement(PartnersSection, {
      partners: [
        { id: 1, name: "Marque A", active: true },
        { id: 2, name: "Marque B", active: true },
      ] as never,
      accesses: [{ partnerId: 1, userId: "u", name: "Camille", email: "camille@example.fr" }] as never,
    })
    const stream = await renderToReadableStream(element)
    await stream.allReady
    const cards = (await new Response(stream).text()).split("data-partner-card").slice(1)
    expect(cards).toHaveLength(2)
    expect(cards[0]).toContain("Marque A")
    expect(cards[0]).toContain("camille@example.fr")
    expect(cards[0]).toContain("Donner un accès")
    expect(cards[1]).not.toContain("camille@example.fr")
    // Textes et ordre de l'aperçu validé : titre « Accès », puis « e-mail · prénom ».
    expect(cards[0]).toContain(">Accès<")
    expect(cards[0]!.replaceAll("<!-- -->", "")).toContain("camille@example.fr · Camille")
  }, 60_000)

  it("connexion : le message après envoi est celui de l'aperçu, sans ajout", () => {
    // État « envoyé » purement client : on lit le composant.
    const source = readFileSync("components/partner/partner-login.tsx", "utf8").replace(/\s+/g, " ")
    expect(source).toContain("un lien de connexion vient de vous être envoyé. </p>")
  })

  it("sans session : seulement le formulaire de connexion, lien expiré signalé", async () => {
    state.signedIn = false
    const html = await render({ error: "INVALID_TOKEN" })
    expect(html).toContain("Recevoir mon lien")
    expect(html).toContain("expiré")
    expect(html).not.toContain("Marque exemple")
  }, 60_000)
})
