import { beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

const auth = vi.hoisted(() => ({ allowed: true }))
const reads = vi.hoisted(() => ({
  loadRelanceData: vi.fn(async () => ({ available: true, sends: [], accounts: [] })),
  loadSnapshots: vi.fn(async () => []),
  setRelancePaused: vi.fn(async () => {}),
  listCompanies: vi.fn(async () => [] as unknown[]),
  relanceStore: { isSendingEnabled: vi.fn(async () => true) },
}))

const config = vi.hoisted(() => ({ ready: true }))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/newsletter/send", () => ({ newsletterConfig: () => config }))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("404")
  },
}))
vi.mock("@/lib/admin", () => ({
  requireSuperAdmin: async () => {
    if (!auth.allowed) throw new Error("refusé")
  },
}))
vi.mock("@/lib/relances/store", () => reads)
vi.mock("@/lib/super-admin/queries", () => ({
  listCompanies: reads.listCompanies,
  getCompanyDetail: async () => ({ company: { paymentsEnabled: false, stripeChargesEnabled: false } }),
}))
vi.mock("@/components/super-admin/relance-switch", () => ({ RelanceSwitch: () => null }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => false }))
vi.mock("@/components/super-admin/company-card", () => ({ CompanyCard: () => null }))

import FicheClient from "@/app/super-admin/clients/[id]/page"
import { setRelancePausedAction } from "@/app/super-admin/clients/actions"
import { ClientsList, type ClientRow } from "@/components/super-admin/companies-list"

const row = (over: Partial<ClientRow> = {}): ClientRow => ({
  id: 1,
  name: "WaxLab",
  slug: "waxlab",
  ownerEmail: "pro@garage.fr",
  city: "Lyon",
  contact: "Julien",
  createdAt: new Date("2026-12-02T10:00:00Z"),
  billingMode: "free",
  subscriptionStatus: null,
  status: "BETA",
  blockerLabel: "Aucune prestation",
  state: "relance 1/3 hier",
  fillRequested: false,
  ...over,
})

beforeEach(() => {
  auth.allowed = true
  vi.clearAllMocks()
})

describe("L168 accès super-admin seul", () => {
  it("non super-admin : ni fiche, ni historique, ni bascule de pause", async () => {
    auth.allowed = false
    await expect(FicheClient({ params: Promise.resolve({ id: "1" }) })).rejects.toThrow("refusé")
    await expect(setRelancePausedAction(1, true)).rejects.toThrow("refusé")
    for (const fn of [reads.loadRelanceData, reads.loadSnapshots, reads.setRelancePaused, reads.listCompanies]) expect(fn).not.toHaveBeenCalled()
  })
  it("identifiant invalide ou inconnu : 404", async () => {
    await expect(FicheClient({ params: Promise.resolve({ id: "abc" }) })).rejects.toThrow("404")
    await expect(FicheClient({ params: Promise.resolve({ id: "99" }) })).rejects.toThrow("404")
    expect(await setRelancePausedAction(1.5, true)).toMatchObject({ ok: false })
    expect(reads.setRelancePaused).not.toHaveBeenCalled()
  })
})

describe("L168 fiche", () => {
  const fiche = async (snapshot: Record<string, unknown>) => {
    reads.listCompanies.mockResolvedValue([
      { id: 1, name: "WaxLab", slug: "waxlab", ownerEmail: "pro@garage.fr", phone: null, createdAt: new Date("2026-12-02"), billingMode: "free", subscriptionStatus: null, status: "BETA" },
    ])
    reads.loadRelanceData.mockResolvedValue({ available: true, sends: [], accounts: [{ companyId: 1, fillRequestedAt: new Date("2026-12-10") }] } as never)
    reads.loadSnapshots.mockResolvedValue([
      { companyId: 1, status: "BETA", ownerEmail: "pro@garage.fr", ownerName: "Julien", ownerVerified: true, activated: true, visitKnown: true, serviceCount: 0, createdAt: new Date("2026-12-02"), lastSeenAt: new Date("2026-12-03"), sends: [], ...snapshot },
    ] as never)
    return renderToStaticMarkup(await FicheClient({ params: Promise.resolve({ id: "1" }) }))
  }

  it("contact au-dessus des boutons ; bandeau de demande tant que les prestations manquent", async () => {
    const out = await fiche({})
    expect(out.indexOf("mailto:pro@garage.fr")).toBeLessThan(out.indexOf("Ouvrir son admin"))
    expect(out).toContain("remplir ses prestations")
    // Maquette : le bandeau est juste sous le nom, avant le contact.
    expect(out.indexOf("remplir ses prestations")).toBeLessThan(out.indexOf("mailto:pro@garage.fr"))
    expect(await fiche({ serviceCount: 2 })).not.toContain("remplir ses prestations")
    // Maquette : le bandeau n'a pas de date.
    expect(out).toContain("Demande : remplir ses prestations</p>")
  })
  it("des réservations cochent les horaires ; envoi non configuré = suspendu", async () => {
    expect(await fiche({ hoursDone: false, bookingCount: 2 })).toContain("Horaires d&#x27;ouverture<span class=\"sr-only\"> : fait")
    config.ready = false
    expect(await fiche({})).toContain("Envoi suspendu")
    config.ready = true
  })
  it("réservations reçues : étape « Prestations » cochée ; « Gestion » dans la colonne des relances", async () => {
    const out = await fiche({ bookingCount: 2 })
    expect(out).toContain('Prestations<span class="sr-only"> : fait')
    // Maquette : « Gestion » est dans la seconde colonne, donc avant la fermeture de la grille.
    expect(out.slice(out.indexOf("Relances automatiques"), out.indexOf("Gestion</h2>"))).not.toContain("</section></div>")
  })
  it("désinscrit ou envoi suspendu : pas de « Prochaine relance »", async () => {
    const off = await fiche({ unsubscribed: true })
    expect(off).toContain("Adresse désinscrite")
    expect(off).not.toContain("Prochaine relance")
    reads.relanceStore.isSendingEnabled.mockResolvedValueOnce(false)
    expect(await fiche({})).toContain("Envoi suspendu")
  })
})

describe("L168 liste compacte", () => {
  const html = (rows: ClientRow[]) =>
    renderToStaticMarkup(createElement(ClientsList, { rows, requests: createElement("p", null, "DEMANDE WaxLab") }))

  it("une ligne par entreprise (cas WaxLab) : la demande acceptée reste dans « Demandes »", () => {
    const out = html([row()])
    expect(out.match(/href="\/super-admin\/clients\/1"/g)).toHaveLength(1)
    expect(out).toMatch(/<div hidden=""><p>DEMANDE WaxLab/)
  })
  it("onglets, pastille, contact, état de la relance ; « À relancer » par défaut", () => {
    const out = html([row(), row({ id: 2, name: "Sans blocage", blockerLabel: null, state: null })])
    for (const label of ["À relancer", "Tous", "Payants", "Demandes", "Aucune prestation", "Julien · Lyon", "relance 1/3 hier"]) {
      expect(out).toContain(label)
    }
    expect(out).not.toContain("Sans blocage")
    // Maquette : onglets sans compteurs.
    expect(out).toContain(">À relancer</button>")
  })
  it("demande « remplir » : la ligne reste dans « À relancer », sans pastille hors maquette", () => {
    const out = html([row({ fillRequested: true, blockerLabel: null })])
    expect(out).toContain('href="/super-admin/clients/1"')
    expect(out).not.toContain("À remplir")
  })
  it("rien à relancer : un message qui dit quoi faire", () => {
    expect(html([])).toContain("Aucune entreprise pour le moment")
    expect(html([row({ blockerLabel: null })])).toContain("Personne à relancer")
  })
})
