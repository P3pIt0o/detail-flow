import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { renderToStaticMarkup } from "react-dom/server"

const h = vi.hoisted(() => ({
  search: "tenant=atelier-a",
  merged: [] as unknown[],
  lapsed: [] as unknown[],
  invoices: [] as unknown[],
}))

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(h.search),
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/db", () => ({ db: {} }))
vi.mock("@/app/admin/(dashboard)/prestations/actions", () => ({
  saveService: async () => ({ ok: true }),
  deleteService: async () => ({ ok: true }),
  reorderServices: async () => ({ ok: true }),
  saveOption: async () => ({ ok: true }),
  reorderOptions: async () => ({ ok: true }),
  deleteOption: async () => ({ ok: true }),
  saveVehicleType: async () => ({ ok: true }),
  deleteVehicleType: async () => ({ ok: true }),
  setServicePrice: async () => ({ ok: true }),
}))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({ tenant: { id: 1, timezone: "Europe/Paris" } }),
  requireAdmin: async () => ({}),
}))
vi.mock("@/lib/admin/queries", () => ({ getMergedClients: async () => h.merged }))
vi.mock("@/lib/admin/today-query", () => ({ loadLapsedClients: async () => h.lapsed }))
vi.mock("@/lib/invoice/queries", () => ({ getInvoiceList: async () => h.invoices }))

import { ServicesManager } from "@/components/admin/services-manager"
import { OptionsManager } from "@/components/admin/options-manager"
import { VehicleTypesManager } from "@/components/admin/vehicle-types-manager"
import { PriceMatrixEditor } from "@/components/admin/price-matrix-editor"
import { ClientsTable } from "@/components/admin/clients-table"
import ClientsPage from "@/app/admin/(dashboard)/clients/page"
import InvoicesPage from "@/app/admin/(dashboard)/factures/page"

const render = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el)
// Textes trop petits interdits à l'écran (< 14 px).
const TOO_SMALL = /\btext-xs\b|text-\[1[0-3]px\]|text-\[0\.\d+rem\]/
const tagWith = (markup: string, tag: string, needle: string) =>
  markup.match(new RegExp(`<${tag}[^>]*${needle}[^>]*>`))?.[0] ?? ""
// Tableau réservé à l'ordinateur (caché au téléphone).
const DESKTOP_ONLY = /class="hidden [^"]*\bmd:block\b[^"]*"><table/
// Le bouton « Modifier <nom> » affiche le mot « Modifier » (aperçu validé), pas une icône seule.
const editShowsWord = (markup: string, name: string) =>
  new RegExp(`<button[^>]*aria-label="Modifier ${name}"[^>]*>(?:(?!</button>).)*Modifier</button>`).test(markup)
const BOTTOM_BAR = "bottom-[calc(3.5rem+env(safe-area-inset-bottom))]"

const service = (id: number, name: string) => ({
  id,
  name,
  description: null,
  categoryId: null,
  image: null,
  basePriceCents: 4900,
  durationMin: 60,
  visible: false,
  highlightKind: null,
  highlightLabel: null,
})

describe("L114 — Prestations (4 onglets)", () => {
  it("prestations : bouton principal en bas au téléphone, 44 px, actions nommées, texte ≥ 14 px", () => {
    const m = render(createElement(ServicesManager, { services: [service(1, "Lavage complet")], companyId: 1, slug: "a" }))
    const add = tagWith(m, "button", "h-11")
    expect(m).toContain("Nouvelle prestation")
    expect(add).toBeTruthy()
    expect(m).toContain(BOTTOM_BAR)
    expect(m).toContain("lg:static")
    expect(tagWith(m, "button", 'aria-label="Modifier Lavage complet"')).toContain("h-11")
    expect(editShowsWord(m, "Lavage complet")).toBe(true)
    expect(tagWith(m, "button", 'aria-label="Supprimer Lavage complet"')).toContain("size-11")
    // L122 conservé
    expect(tagWith(m, "button", 'aria-label="Monter Lavage complet"')).toContain("size-11")
    expect(m).toContain("Masquée")
    expect(m).not.toMatch(TOO_SMALL)
  })

  it("prestations : état vide utile", () => {
    const m = render(createElement(ServicesManager, { services: [], companyId: 1, slug: "a" }))
    expect(m).toContain("Aucune prestation pour le moment.")
    expect(m).toContain("Nouvelle prestation")
  })

  it("options : 44 px, état vide, texte ≥ 14 px", () => {
    const opt = { id: 1, name: "Cire", description: null, priceCents: 1000, durationMin: 15, visible: false }
    const m = render(createElement(OptionsManager, { options: [opt] }))
    expect(tagWith(m, "button", "h-11 w-full")).toBeTruthy()
    expect(m).toContain("Nouvelle option")
    expect(m).toContain(BOTTOM_BAR)
    expect(tagWith(m, "button", 'aria-label="Modifier Cire"')).toContain("h-11")
    expect(editShowsWord(m, "Cire")).toBe(true)
    expect(tagWith(m, "button", 'aria-label="Supprimer Cire"')).toContain("size-11")
    expect(m).not.toMatch(TOO_SMALL)
    expect(render(createElement(OptionsManager, { options: [] }))).toContain("Aucune option pour le moment.")
  })

  it("types de véhicules : 44 px, état vide, texte ≥ 14 px", () => {
    const v = { id: 1, name: "SUV", description: "Grands véhicules", examples: null, active: false }
    const m = render(createElement(VehicleTypesManager, { vehicleTypes: [v] }))
    expect(m).toContain("Nouveau type")
    expect(m).toContain(BOTTOM_BAR)
    expect(tagWith(m, "button", 'aria-label="Modifier SUV"')).toContain("h-11")
    expect(editShowsWord(m, "SUV")).toBe(true)
    expect(tagWith(m, "button", 'aria-label="Supprimer SUV"')).toContain("size-11")
    expect(m).toContain("inactif")
    expect(m).not.toMatch(TOO_SMALL)
    expect(render(createElement(VehicleTypesManager, { vehicleTypes: [] }))).toContain(
      "Aucun type de véhicule pour le moment.",
    )
  })

  it("grille tarifaire : cellules de 44 px, texte ≥ 14 px", () => {
    const m = render(
      createElement(PriceMatrixEditor, {
        services: [{ id: 1, name: "Lavage", basePriceCents: 4900, baseDurationMin: 60 }],
        vehicleTypes: [{ id: 2, name: "SUV" }],
        prices: [{ serviceId: 1, vehicleTypeId: 2, priceCents: 5900, durationMin: null }],
      }),
    )
    expect(tagWith(m, "button", 'type="button"')).toContain("min-h-11")
    expect(m).not.toMatch(TOO_SMALL)
  })

  it("exemples dans les champs texte, message d'erreur d'image utile, aucun montant d'exemple", () => {
    const src = readFileSync(join(__dirname, "../components/admin/services-manager.tsx"), "utf8")
    expect(src).toContain('placeholder="Ex : Lavage complet intérieur"')
    expect(src).toContain("L'image n'a pas été envoyée. Vérifiez votre connexion puis réessayez.")
    for (const f of ["services-manager", "options-manager", "price-matrix-editor"]) {
      const s = readFileSync(join(__dirname, `../components/admin/${f}.tsx`), "utf8")
      expect(s, f).not.toMatch(/placeholder="[^"]*\d+[,.]?\d*\s*€/)
    }
  })
})

const client = (over: Record<string, unknown> = {}) => ({
  key: "c1",
  clientId: 7,
  anchorBookingId: null,
  name: "Client Exemple",
  email: "client@exemple.fr",
  phone: "0600000000",
  bookingsCount: 2,
  reservedCents: 12000,
  lastDate: null,
  source: "manual" as const,
  ...over,
})

describe("L114 — Clients", () => {
  it("liste : cartes au téléphone, tableau sur ordinateur, « Réservations », liens avec ?tenant=", () => {
    const m = render(createElement(ClientsTable, { clients: [client()], newHref: "/admin/clients/new?tenant=atelier-a" }))
    expect(m).toContain("md:hidden")
    expect(m).toMatch(DESKTOP_ONLY)
    expect(m).toContain("Réservations")
    expect(m).not.toContain("Résas")
    expect(m).toContain('href="/admin/clients/7?tenant=atelier-a"')
    expect(tagWith(m, "a", 'href="/admin/clients/7/modifier\\?tenant=atelier-a"')).toContain("min-h-11")
    expect(m).toContain("Fiche client")
    expect(m).not.toMatch(TOO_SMALL)
  })

  it("client issu d'une réservation : fiche virtuelle, toujours avec ?tenant=", () => {
    const m = render(
      createElement(ClientsTable, { clients: [client({ clientId: null, anchorBookingId: 42, source: "booking" })] }),
    )
    expect(m).toContain('href="/admin/clients/reservation/42?tenant=atelier-a"')
  })

  it("liste vide : message + bouton Ajouter un client ; recherche vide : message utile", () => {
    const m = render(createElement(ClientsTable, { clients: [], newHref: "/admin/clients/new?tenant=atelier-a" }))
    expect(m).toContain("Aucun client pour le moment.")
    expect(tagWith(m, "a", 'href="/admin/clients/new\\?tenant=atelier-a"')).toContain("h-11")
    const src = readFileSync(join(__dirname, "../components/admin/clients-table.tsx"), "utf8")
    expect(src).toContain("Aucun client ne correspond. Vérifiez l&apos;orthographe ou effacez la recherche.")
  })

  it("page : sous-titre simple, Ajouter un client fixé en bas au téléphone, lien avec ?tenant=", async () => {
    h.merged = [client()]
    const m = render(await ClientsPage({ searchParams: Promise.resolve({ tenant: "atelier-a" }) }))
    expect(m).toContain("Tous vos clients, sans doublon.")
    expect(m).toContain(BOTTOM_BAR)
    expect(tagWith(m, "a", 'href="/admin/clients/new\\?tenant=atelier-a"')).toContain("h-11")
    expect(m).toContain("Ajouter un client")
  })

  it("aucun client : un seul bouton « Ajouter un client » (dans la carte, pas de barre fixe en double)", async () => {
    h.merged = []
    const m = render(await ClientsPage({ searchParams: Promise.resolve({ tenant: "atelier-a" }) }))
    expect(m).toContain("Aucun client pour le moment.")
    expect(m.match(/Ajouter un client<\/a>/g)?.length).toBe(1)
    expect(m).not.toContain(BOTTOM_BAR)
  })

  it("vue « Clients à relancer » (L117) conservée, état vide dédié", async () => {
    h.lapsed = []
    const m = render(await ClientsPage({ searchParams: Promise.resolve({ tenant: "atelier-a", relance: "1" }) }))
    expect(m).toContain("Clients à relancer")
    expect(m).toContain("Sans visite depuis plus de")
    expect(m).toContain("Voir tous les clients")
    expect(m).toContain('href="/admin/clients?tenant=atelier-a"')
    expect(m).toContain("Aucun client à relancer pour le moment.")
    expect(m).not.toContain("Aucun client pour le moment.")
  })
})

describe("L114 — Factures", () => {
  const invoice = (over: Record<string, unknown> = {}) => ({
    id: 5,
    number: "F-2026-0001",
    documentType: "invoice",
    customerName: "Client Exemple",
    issueDate: "2026-11-02",
    createdAt: new Date("2026-11-02T10:00:00Z"),
    status: "issued",
    totalCents: 12000,
    balanceCents: 0,
    currencyCode: "EUR",
    ...over,
  })

  it("cartes au téléphone, tableau sur ordinateur, lien avec ?tenant=, texte ≥ 14 px", async () => {
    h.invoices = [invoice(), invoice({ id: 6, number: null, documentType: "credit_note" })]
    const m = render(await InvoicesPage({ searchParams: Promise.resolve({ tenant: "atelier-a" }) }))
    expect(m).toContain("md:hidden")
    expect(m).toMatch(DESKTOP_ONLY)
    expect(m).toContain('href="/admin/factures/5?tenant=atelier-a"')
    expect(m).toContain('href="/admin/factures/6?tenant=atelier-a"')
    expect(m).toContain("Client Exemple")
    expect(m).toContain("Brouillon")
    expect(m).toContain("Avoir")
    expect(m).not.toMatch(TOO_SMALL)
  })

  it("aucune facture : explication + bouton vers les réservations (avec ?tenant=)", async () => {
    h.invoices = []
    const m = render(await InvoicesPage({ searchParams: Promise.resolve({ tenant: "atelier-a" }) }))
    expect(m).toContain("Aucune facture pour le moment.")
    expect(m).toContain("Ouvrez une réservation terminée puis touchez « Générer la facture ».")
    expect(tagWith(m, "a", 'href="/admin/reservations\\?tenant=atelier-a"')).toContain("h-11")
    expect(m).toContain("Voir mes réservations")
  })
})

describe("L114 — autres libellés", () => {
  it("menu lu à voix haute et identifiant de page sans mot technique", () => {
    const side = readFileSync(join(__dirname, "../components/admin/admin-sidebar.tsx"), "utf8")
    expect(side).toContain('aria-label="Menu principal"')
    const form = readFileSync(join(__dirname, "../app/admin/creer-mon-espace/create-workspace-form.tsx"), "utf8")
    expect(form).toContain("Identifiant de votre page :")
    expect(form).not.toContain("/?tenant=")
  })
})
