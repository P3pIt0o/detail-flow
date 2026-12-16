import { describe, expect, it, vi } from "vitest"
import { createElement, Fragment, type ReactNode } from "react"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { renderToStaticMarkup } from "react-dom/server"

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams("tenant=atelier-a"),
}))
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
// Les fenêtres sont fermées au rendu serveur : on affiche leur contenu pour le contrôler.
vi.mock("@/components/ui/dialog", () => {
  const Pass = ({ children }: { children?: ReactNode }) => createElement(Fragment, null, children)
  const Content = ({ children, className }: { children?: ReactNode; className?: string }) =>
    createElement("div", { "data-fenetre": "", className }, children)
  return { Dialog: Pass, DialogContent: Content, DialogFooter: Pass, DialogHeader: Pass, DialogTitle: Pass }
})

import { ServicesManager, serviceErrorMessage } from "@/components/admin/services-manager"
import { OptionsManager, optionErrorMessage } from "@/components/admin/options-manager"
import { VehicleTypesManager, vehicleErrorMessage } from "@/components/admin/vehicle-types-manager"
import { PriceMatrixEditor, priceErrorMessage } from "@/components/admin/price-matrix-editor"
import { ClientsTable } from "@/components/admin/clients-table"

const render = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el)
const source = (path: string) => readFileSync(join(__dirname, "..", path), "utf8")
const inputWithId = (markup: string, id: string) =>
  markup.match(new RegExp(`<input[^>]*\\sid="${id}"[^>]*>`))?.[0] ?? ""

const option = { id: 1, name: "Cire", description: null, priceCents: 1000, durationMin: 15, visible: true }
const vehicle = { id: 1, name: "SUV", description: null, examples: null, active: true }

describe("L114 — champs des fenêtres à 44 px", () => {
  it("prestation : prix de base, durée et libellé personnalisé", () => {
    const m = render(createElement(ServicesManager, { services: [], companyId: 1, slug: "a" }))
    for (const id of ["name", "price", "duration"]) expect(inputWithId(m, id), id).toContain("h-11")
    // Le libellé personnalisé n'apparaît qu'après un choix : contrôlé sur le code.
    expect(source("components/admin/services-manager.tsx")).toMatch(
      /aria-label="Libellé personnalisé du badge"\s+className="h-11"/,
    )
  })

  it("option : prix et durée ajoutée", () => {
    const m = render(createElement(OptionsManager, { options: [] }))
    for (const id of ["o-name", "o-price", "o-duration"]) expect(inputWithId(m, id), id).toContain("h-11")
  })
})

describe("L114 — fenêtres plus hautes que l'écran du téléphone", () => {
  it.each([
    ["prestation", () => createElement(ServicesManager, { services: [], companyId: 1, slug: "a" })],
    ["option", () => createElement(OptionsManager, { options: [] })],
    ["type de véhicule", () => createElement(VehicleTypesManager, { vehicleTypes: [] })],
  ])("%s : la fenêtre est limitée à l'écran et défile", (_nom, element) => {
    const fenetre = render(element()).match(/<div data-fenetre=""[^>]*>/)?.[0] ?? ""
    expect(fenetre).toContain("max-h-[calc(100dvh-2rem)]")
    expect(fenetre).toContain("overflow-y-auto")
  })
})

describe("L114 — messages d'erreur : ce qui s'est passé + quoi faire", () => {
  const nomVide = "Le nom est vide : saisissez un nom puis enregistrez."
  it.each([
    ["prestation sans nom", serviceErrorMessage, "Le nom est requis.", nomVide],
    ["prestation disparue", serviceErrorMessage, "Prestation introuvable.", "Cette prestation n'existe plus : rechargez la page."],
    ["option sans nom", optionErrorMessage, "Le nom est requis.", nomVide],
    ["type sans nom", vehicleErrorMessage, "Le nom est requis.", nomVide],
    [
      "tarif sur un élément disparu",
      priceErrorMessage,
      "Prestation ou type de véhicule introuvable.",
      "Cette prestation ou ce type de véhicule n'existe plus : rechargez la page.",
    ],
  ])("%s", (_nom, message, refus, attendu) => {
    // Le texte du refus est bien celui que renvoie encore le serveur.
    expect(source("app/admin/(dashboard)/prestations/actions.ts")).toContain(`"${refus}"`)
    expect(message(refus)).toBe(attendu)
  })

  it("un refus déjà clair est gardé tel quel ; sans message, le repli s'affiche", () => {
    const clair = "La mise en avant sera disponible plus tard. Enregistrez sans badge pour le moment."
    for (const message of [serviceErrorMessage, optionErrorMessage, vehicleErrorMessage, priceErrorMessage]) {
      expect(message(clair)).toBe(clair)
      expect(message(undefined)).toContain("puis réessayez.")
    }
  })

  it.each([
    ["components/admin/services-manager.tsx", "serviceErrorMessage"],
    ["components/admin/options-manager.tsx", "optionErrorMessage"],
    ["components/admin/vehicle-types-manager.tsx", "vehicleErrorMessage"],
    ["components/admin/price-matrix-editor.tsx", "priceErrorMessage"],
  ])("%s affiche le message réécrit", (path, nom) => {
    expect(source(path)).toContain(`setError(${nom}(res.error))`)
  })
})

describe("L114 — le « + » de la barre d'onglets ne recouvre pas le bouton principal", () => {
  // La barre commence à 56 px du bas ; le « + » monte à environ 76 px : 24 px de marge basse (pb-6).
  it.each([
    "components/admin/services-manager.tsx",
    "components/admin/options-manager.tsx",
    "components/admin/vehicle-types-manager.tsx",
    "app/admin/(dashboard)/clients/page.tsx",
  ])("%s", (path) => {
    const s = source(path)
    const bar = s.match(/className="fixed inset-x-0 bottom-\[[^"]*"/)?.[0] ?? ""
    // Classes entières : « pb-6backdrop-blur » annulerait la marge et le flou.
    expect(bar).toContain("pt-3 pb-6 backdrop-blur ")
    expect(bar).not.toContain("py-3")
    expect(bar).toContain("lg:p-0")
    // La liste garde assez de place sous la barre, plus haute.
    expect(s).toContain("pb-24 lg:pb-0")
  })
})

describe("L114 — finitions de revue", () => {
  it("options et types de véhicules : la ligne s'empile au téléphone", () => {
    for (const m of [
      render(createElement(OptionsManager, { options: [option] })),
      render(createElement(VehicleTypesManager, { vehicleTypes: [vehicle] })),
    ]) {
      expect(m).toMatch(/class="flex flex-col gap-2 rounded-lg [^"]*sm:flex-row/)
    }
  })

  it("grille tarifaire : montants au format français, erreurs prises en charge", () => {
    const m = render(
      createElement(PriceMatrixEditor, {
        services: [{ id: 1, name: "Lavage", basePriceCents: 4900, baseDurationMin: 60 }],
        vehicleTypes: [{ id: 2, name: "SUV" }],
        prices: [{ serviceId: 1, vehicleTypeId: 2, priceCents: 5900, durationMin: null }],
      }),
    )
    expect(m).toMatch(/49,00\s€/)
    expect(m).toMatch(/59,00\s€/)
    expect(m).not.toContain("49.00")
    expect(m.replaceAll("<!-- -->", "")).toMatch(/49,00\s€ · /)
    const s = source("components/admin/price-matrix-editor.tsx")
    // Réseau coupé : message en ligne ; ouvrir une autre case efface l'ancien message.
    expect(s).toContain("Vérifiez votre connexion puis réessayez.")
    expect(s).toMatch(/function startEdit[\s\S]*?setError\(null\)[\s\S]*?function save/)
  })

  it("clients : le tableau défile au lieu de couper la dernière colonne", () => {
    const client = {
      key: "c1",
      clientId: 7,
      anchorBookingId: null,
      name: "Client Exemple",
      email: "client@exemple.fr",
      phone: null,
      bookingsCount: 0,
      reservedCents: 0,
      lastDate: null,
      source: "manual" as const,
    }
    const m = render(createElement(ClientsTable, { clients: [client] }))
    expect(m).toMatch(/class="hidden overflow-x-auto [^"]*md:block"><table/)
  })
})
