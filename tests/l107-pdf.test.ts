import { describe, expect, it, vi } from "vitest"
import { Fragment, isValidElement, type ReactNode } from "react"
import type { InvoiceRow, InvoiceItemRow } from "@/lib/invoice/queries"

/** L107 — PDF : nouvelles mentions et QR-facture (arbre du document, `@react-pdf/renderer` simulé). */
type Noeud = { type: string; props: Record<string, unknown>; enfants: (Noeud | string)[] }

function deplier(n: ReactNode): (Noeud | string)[] {
  if (n == null || typeof n === "boolean") return []
  if (typeof n === "string" || typeof n === "number") return [String(n)]
  if (Array.isArray(n)) return n.flatMap(deplier)
  if (!isValidElement(n)) return []
  const props = n.props as { children?: ReactNode } & Record<string, unknown>
  if (n.type === Fragment) return deplier(props.children)
  if (typeof n.type === "function") return deplier((n.type as (p: unknown) => ReactNode)(props))
  return [{ type: String(n.type), props, enfants: deplier(props.children) }]
}

vi.mock("@react-pdf/renderer", () => ({
  Document: "Document",
  Page: "Page",
  Text: "Text",
  View: "View",
  Image: "Image",
  StyleSheet: { create: <T,>(x: T) => x },
  renderToBuffer: async (el: ReactNode) => deplier(el),
}))

const avoirs = vi.hoisted(() => ({ totalCents: 0 }))
vi.mock("@/lib/invoice/queries", () => ({ getIssuedCreditTotalCents: async () => avoirs.totalCents }))

function tous(arbre: (Noeud | string)[], type: string): Noeud[] {
  const out: Noeud[] = []
  const visiter = (n: Noeud | string) => {
    if (typeof n === "string") return
    if (n.type === type) out.push(n)
    n.enfants.forEach(visiter)
  }
  arbre.forEach(visiter)
  return out
}
const textes = (a: (Noeud | string)[]) => tous(a, "Text").map((n) => n.enfants.filter((e) => typeof e === "string").join(""))

const facture = {
  id: 72, companyId: 1, number: "FAC-2026-0042", status: "issued", documentType: "invoice", originalInvoiceId: null,
  currencyCode: "EUR", customerName: "Pension Canine du Lac", customerAddress: "3 chemin du Lac, 44300 Nantes",
  customerType: "business", customerCountry: "FR", serviceDate: "2026-11-26", issueDate: "2026-11-27", dueDate: "2026-12-27",
  itemsTotalCents: 6300, discountCents: 0, netCents: 6300, vatEnabled: false, vatRate: "0", vatCents: 0, totalCents: 6300,
  depositCents: 0, paidCents: 0, balanceCents: 6300, issuerName: "Les Ciseaux de Léa", issuerAddress: "12 rue des Lilas, 44000 Nantes",
  issuerCountry: "FR", issuerLegalRegistrationNumber: "91234567800012", issuerLegalRegistrationScheme: "FR_SIRET",
  issuerLegalForm: "Entrepreneur individuel (EI)", issuerIban: null, taxTreatment: "EXEMPT",
  taxLegalMention: "TVA non applicable, art. 293 B du CGI",
} as unknown as InvoiceRow
const lignes = [{ id: 1, label: "Detailing complet", description: null, quantity: 1, unitPriceCents: 6300 }] as unknown as InvoiceItemRow[]

const suisse = {
  ...facture,
  currencyCode: "CHF", issuerCountry: "CH", issuerName: "Detailing Léman", issuerAddress: "Rue du Rhône 12, 1204 Genève",
  issuerIban: "CH44 3199 9123 0008 8901 2", issuerLegalForm: "Raison individuelle", customerType: "individual", balanceCents: 8500,
} as unknown as InvoiceRow

describe("L107 — PDF de facture", async () => {
  const { renderInvoicePdf } = await import("@/lib/invoice/pdf")
  const rendu = async (invoice: InvoiceRow) => (await renderInvoicePdf({ invoice, items: lignes })) as unknown as (Noeud | string)[]

  it("France, client pro : EI, catégorie, pénalités ; une seule page", async () => {
    const a = await rendu(facture)
    const t = textes(a)
    expect(t).toContain("Entrepreneur individuel (EI)")
    expect(t).toContain("Catégorie : prestation de services")
    expect(t.some((x) => x.includes("indemnité forfaitaire pour frais de recouvrement de 40 €"))).toBe(true)
    expect(tous(a, "Page").length).toBe(1)
  })

  it("facture émise avant L107 : aucune nouvelle mention", async () => {
    const t = textes(await rendu({ ...facture, issuerLegalForm: null }))
    expect(t).not.toContain("Entrepreneur individuel (EI)")
    expect(t).not.toContain("Catégorie : prestation de services")
    expect(t.some((x) => x.includes("40 €"))).toBe(false)
  })

  it("Suisse : 2ᵉ page QR-facture (image QR, référence, montant, CHF)", async () => {
    const a = await rendu(suisse)
    expect(tous(a, "Page").length).toBe(2)
    const t = textes(a)
    expect(t).toContain("Récépissé")
    expect(t).toContain("Section paiement")
    expect(t).toContain("85.00")
    expect(t).toContain("CHF")
    expect(t).toContain("CH44 3199 9123 0008 8901 2")
    expect(t).toContain("Facture FAC-2026-0042")
    const qr = tous(a, "Image").find((n) => String(n.props.src).startsWith("data:image/png;base64,"))
    expect(qr).toBeTruthy()
    // Particulier en Suisse : pas de pénalités françaises.
    expect(t.some((x) => x.includes("40 €"))).toBe(false)
  })

  it("Suisse : pas de QR-facture sur un avoir ni une facture soldée", async () => {
    expect(tous(await rendu({ ...suisse, documentType: "credit_note" } as InvoiceRow), "Page").length).toBe(1)
    expect(tous(await rendu({ ...suisse, balanceCents: 0 } as InvoiceRow), "Page").length).toBe(1)
    expect(tous(await rendu({ ...suisse, status: "cancelled" } as InvoiceRow), "Page").length).toBe(1)
  })

  it("Suisse : plus de QR-facture dès qu'un avoir est émis, même partiel", async () => {
    avoirs.totalCents = 1000
    expect(tous(await rendu(suisse), "Page").length).toBe(1)
    avoirs.totalCents = 0
  })

  it("Suisse, facture émise avant L107 : rendu inchangé, pas de 2ᵉ page", async () => {
    expect(tous(await rendu({ ...suisse, issuerLegalForm: null } as InvoiceRow), "Page").length).toBe(1)
  })
})
