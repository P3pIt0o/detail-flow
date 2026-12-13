import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { companies, invoiceItems, invoices, settings as settingsTable } from "@/lib/db/schema"

/**
 * L107 — émission bloquée tant qu'une mention obligatoire manque (BDD simulée,
 * aucune connexion réelle) + forme juridique figée + suppression d'entreprise
 * refusée quand des factures sont émises.
 */

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@vercel/blob", () => ({ del: vi.fn(async () => {}) }))
vi.mock("@/lib/auth", () => ({ auth: {} }))
vi.mock("@/lib/admin", () => ({ ALL_ROLES: ["OWNER", "ADMIN", "EMPLOYEE"], requireCompanyMember:async () => ({ tenant: { id: 1 } }) }))
// Chaque entreprise a son atelier : seul celui du tenant courant (1) doit compter.
vi.mock("@/lib/booking/location", () => ({
  getBookingLocationType: async () => null,
  getLocationConfig: async (companyId: number) => ({
    workshopAddress: companyId === 1 ? "5 rue de l'Atelier" : "4 avenue Foch",
    workshopPostalCode: companyId === 1 ? "69000" : "69006",
    workshopCity: "Lyon",
  }),
}))

type Row = Record<string, unknown>
const state = {
  invoices: [] as Row[],
  settings: [] as Row[],
  company: [] as Row[],
  numberedInvoices: 0,
  updates: [] as { table: unknown; values: Row }[],
  deletes: [] as unknown[],
  onTx: null as null | (() => void),
}

function rowsFor(table: unknown): Row[] {
  if (table === invoices) return state.invoices.map((r) => ({ ...r, n: state.numberedInvoices }))
  if (table === invoiceItems) return [{ n: 1, id: 1, kind: "service", quantity: 1, unitPriceCents: 1000, label: "Detailing" }]
  if (table === settingsTable) return state.settings
  if (table === companies) return state.company
  return []
}

// Faux client Drizzle : toute chaîne select().from(t)… se résout en lignes de `t`.
function query(): unknown {
  let table: unknown
  const p: unknown = new Proxy(() => {}, {
    get(_t, prop) {
      if (prop === "then") return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(rowsFor(table)).then(res, rej)
      if (prop === "from") return (t: unknown) => ((table = t), p)
      return () => p
    },
  })
  return p
}
vi.mock("@/lib/db", () => {
  const db: Record<string, unknown> = {
    select: () => query(),
    update: (table: unknown) => ({ set: (values: Row) => (state.updates.push({ table, values }), query()) }),
    insert: () => ({ values: () => query() }),
    delete: (table: unknown) => (state.deletes.push(table), query()),
    // onTx : simule un autre onglet qui modifie les réglages juste avant le verrou.
    transaction: async (fn: (tx: unknown) => unknown) => (state.onTx?.(), fn(db)),
  }
  return { db, pool: { query: async () => ({ rows: [] }) } }
})

let actions: typeof import("@/lib/invoice/actions")
let provision: typeof import("@/lib/company/provision")
beforeAll(async () => {
  actions = await import("@/lib/invoice/actions")
  provision = await import("@/lib/company/provision")
})
const issueInvoice = (id: number) => actions.issueInvoice(id)
const issueCreditNote = (id: number) => actions.issueCreditNote(id)
const getInvoiceIssueReadiness = (id: number) => actions.getInvoiceIssueReadiness(id)
const deleteCompanyCompletely = (id: number) => provision.deleteCompanyCompletely(id)
const ISSUED_INVOICES_DELETE_REFUSED =
  "Suppression impossible : cette entreprise a des factures émises, à conserver 10 ans."

const completeSettings = {
  id: 1,
  companyId: 1,
  businessName: "Les Ciseaux de Léa",
  billingProfileConfirmedAt: new Date("2026-11-01"),
  legalForm: "Micro-entreprise",
  legalRegistrationNumber: "12345678900012",
  vatStatus: "exempt",
  vatEnabled: false,
  vatExemptNote: "TVA non applicable, art. 293 B du CGI",
  defaultCurrency: "EUR",
  invoiceCompanyAddress: "12 rue des Lilas, 44000 Nantes",
  invoiceDueDays: 30,
  invoicePrefix: "FAC",
  invoiceCounter: 41,
  invoiceCounterYear: new Date().getFullYear(),
}
const draftInvoice = {
  id: 10, companyId: 1, status: "draft", documentType: "invoice", currencyCode: "EUR", vatEnabled: false, taxTreatment: null,
  customerName: "Garage Martin", customerAddress: "4 avenue Foch, 69006 Lyon", serviceDate: "2026-11-27",
}
const draftCredit = { ...draftInvoice, id: 11, documentType: "credit_note", originalInvoiceId: 10, totalCents: 10000, vatRate: "0", discountCents: 0 }

const invoiceUpdates = () => state.updates.filter((u) => u.table === invoices)

beforeEach(() => {
  state.invoices = [draftInvoice]
  state.settings = [completeSettings]
  state.company = [{ id: 1, slug: "lea", name: "Léa", country: "FR" }]
  state.numberedInvoices = 0
  state.updates = []
  state.deletes = []
  state.onTx = null
})

describe("L107 — issueInvoice", () => {
  it("SIREN manquant : refus clair, brouillon intact (aucune écriture)", async () => {
    state.settings = [{ ...completeSettings, legalRegistrationNumber: null }]
    const res = await issueInvoice(10)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error).toMatch(/^Impossible d'émettre la facture : renseignez .*SIREN/)
      expect(res.error).toMatch(/paramètres de facturation \(Réglages › Paiements et factures › Facturation\)\.$/)
    }
    expect(state.updates).toEqual([])
  })

  it("forme juridique, nom et confirmation manquants : tout est listé", async () => {
    state.settings = [{ ...completeSettings, legalForm: "", businessName: "", billingProfileConfirmedAt: null }]
    const res = await issueInvoice(10)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error).toMatch(/le nom de l'entreprise/)
      expect(res.error).toMatch(/Identité légale/)
      expect(res.error).toMatch(/Confirmation du profil/)
    }
    expect(state.updates).toEqual([])
  })

  it("aucun réglage : refus", async () => {
    state.settings = []
    expect((await issueInvoice(10)).ok).toBe(false)
    expect(state.updates).toEqual([])
  })

  it("profil complet : émise, numéro suivant, forme « EI » figée", async () => {
    const res = await issueInvoice(10)
    expect(res).toEqual({ ok: true, data: { number: `FAC-${new Date().getFullYear()}-0042` } })
    const [u] = invoiceUpdates()
    expect(u.values.status).toBe("issued")
    expect(u.values.issuerLegalForm).toBe("Entrepreneur individuel (EI)")
  })

  it("société : forme imprimée telle quelle", async () => {
    state.settings = [{ ...completeSettings, legalForm: "SASU" }]
    await issueInvoice(10)
    expect(invoiceUpdates()[0].values.issuerLegalForm).toBe("SASU")
  })

  it("SIREN vidé par un autre onglet avant le verrou : refus, aucun numéro consommé", async () => {
    state.onTx = () => (state.settings = [{ ...completeSettings, legalRegistrationNumber: null }])
    const res = await issueInvoice(10)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/^Impossible d'émettre la facture : renseignez .*SIREN/)
    expect(state.updates).toEqual([])
  })

  it("forme « je ne sais pas » : refus, jamais « __unknown__ » imprimé", async () => {
    state.settings = [{ ...completeSettings, legalForm: "__unknown__" }]
    const res = await issueInvoice(10)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/Identité légale/)
    expect(state.updates).toEqual([])
  })

  it.each([
    ["nom du client", { customerName: " " }, /le nom du client/],
    ["adresse du client", { customerAddress: null }, /l'adresse du client/],
    ["date de prestation", { serviceDate: null }, /la date de la prestation/],
    ["mention sans TVA", { taxTreatment: "EXEMPT", taxLegalMention: null }, /absence de TVA/],
  ])("%s manquant sur le brouillon : refus, aucun numéro consommé", async (_label, patch, expected) => {
    state.invoices = [{ ...draftInvoice, ...patch }]
    const res = await issueInvoice(10)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(expected)
    expect(state.updates).toEqual([])
  })

  it("ancien brouillon portant l'adresse de l'atelier : refus, aucun numéro consommé", async () => {
    state.invoices = [{ ...draftInvoice, customerAddress: "5 rue de l'Atelier, 69000 Lyon" }]
    const res = await issueInvoice(10)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/l'adresse du client/)
    expect((await getInvoiceIssueReadiness(10)).blockedMessage).toMatch(/l'adresse du client/)
    expect(state.updates).toEqual([])
  })

  it("brouillon émis par un autre onglet avant le verrou : aucun second numéro", async () => {
    state.onTx = () => (state.invoices = [{ ...draftInvoice, status: "issued", number: "FAC-1" }])
    expect(await issueInvoice(10)).toEqual({ ok: false, error: "Cette facture est déjà émise." })
    expect(state.updates).toEqual([])
  })

  it("émise avant le verrou : ni annulable ni supprimable", async () => {
    state.onTx = () => (state.invoices = [{ ...draftInvoice, status: "issued", number: "FAC-1" }])
    expect((await actions.cancelInvoice(10)).ok).toBe(false)
    expect(await actions.deleteDraftInvoice(10)).toEqual({ ok: false, error: "Seul un brouillon peut être supprimé." })
    expect(state.updates).toEqual([])
    expect(state.deletes).toEqual([])
  })

  it("facture d'un autre tenant : introuvable, aucune écriture", async () => {
    state.invoices = []
    expect(await issueInvoice(10)).toEqual({ ok: false, error: "Facture introuvable." })
    expect(state.updates).toEqual([])
  })
})

describe("L107 — issueCreditNote", () => {
  it("profil incomplet : avoir refusé avec le même message", async () => {
    state.invoices = [draftCredit]
    state.settings = [{ ...completeSettings, vatStatus: "unknown" }]
    const res = await issueCreditNote(11)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/^Impossible d'émettre l'avoir : renseignez Situation TVA/)
    expect(state.updates).toEqual([])
  })

  it("profil vidé par un autre onglet avant le verrou : avoir refusé, aucun numéro consommé", async () => {
    state.invoices = [draftCredit]
    state.onTx = () => (state.settings = [{ ...completeSettings, legalRegistrationNumber: null }])
    const res = await issueCreditNote(11)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/^Impossible d'émettre l'avoir : renseignez .*SIREN/)
    expect(state.updates).toEqual([])
  })

  it("profil complet : avoir émis", async () => {
    state.invoices = [draftCredit]
    const res = await issueCreditNote(11)
    expect(res.ok).toBe(true)
  })

  it("avoir sur une facture d'avant L107 : forme juridique actuelle figée à l'émission", async () => {
    state.invoices = [{ ...draftCredit, issuerLegalForm: null }]
    await issueCreditNote(11)
    expect(invoiceUpdates()[0].values.issuerLegalForm).toBe("Entrepreneur individuel (EI)")
  })

  it("forme déjà figée par la facture d'origine : non réécrite", async () => {
    state.invoices = [{ ...draftCredit, issuerLegalForm: "SASU" }]
    await issueCreditNote(11)
    expect(invoiceUpdates()[0].values).not.toHaveProperty("issuerLegalForm")
  })
})

describe("L107 — getInvoiceIssueReadiness (éditeur)", () => {
  it("annonce le blocage dès l'ouverture du brouillon", async () => {
    state.settings = [{ ...completeSettings, legalRegistrationNumber: null }]
    const r = await getInvoiceIssueReadiness(10)
    expect(r.blockedMessage).toMatch(/SIREN/)
    expect(r.qrWarning).toBeNull()
  })
  it("Suisse, adresse sans « NPA localité » : avertissement QR non bloquant", async () => {
    state.company = [{ id: 1, country: "CH" }]
    state.settings = [{ ...completeSettings, invoiceIban: "CH93 0076 2011 6238 5295 7", invoiceCompanyAddress: "Genève" }]
    const r = await getInvoiceIssueReadiness(10)
    expect(r.qrWarning).toMatch(/NPA localité/)
  })
  it("facture déjà émise ou d'un autre tenant : rien", async () => {
    state.invoices = []
    expect(await getInvoiceIssueReadiness(10)).toEqual({ blockedMessage: null, qrWarning: null })
  })
})

describe("L107 — suppression complète d'une entreprise", () => {
  it("refusée s'il existe une facture émise (conservation 10 ans), rien supprimé", async () => {
    state.numberedInvoices = 1
    await expect(deleteCompanyCompletely(1)).rejects.toThrow(ISSUED_INVOICES_DELETE_REFUSED)
    expect(state.deletes).toEqual([])
  })
  it("autorisée sans facture émise", async () => {
    state.invoices = [{ id: 10, issuerLogoPathname: null, pdfPathname: null }]
    state.numberedInvoices = 0
    await expect(deleteCompanyCompletely(1)).resolves.toMatchObject({ companyId: 1 })
    expect(state.deletes).toContain(invoices)
  })
})
