import { describe, expect, it, vi } from "vitest"
import type { InvoiceRow, InvoiceItemRow } from "@/lib/invoice/queries"
import { renderInvoicePdf } from "@/lib/invoice/pdf"

vi.mock("@/lib/invoice/queries", () => ({ getIssuedCreditTotalCents: async () => 0 }))

/** L107 — vrai rendu @react-pdf : la facture suisse avec QR-facture produit un PDF de 2 pages. */
const suisse = {
  id: 72, companyId: 1, number: "FAC-2026-0007", status: "issued", documentType: "invoice", currencyCode: "CHF",
  customerName: "Mme Rochat", customerType: "individual", issueDate: "2026-11-27", dueDate: "2026-12-27",
  itemsTotalCents: 8500, discountCents: 0, netCents: 8500, vatEnabled: false, vatRate: "0", vatCents: 0, totalCents: 8500,
  depositCents: 0, paidCents: 0, balanceCents: 8500, issuerName: "Detailing Léman", issuerAddress: "Rue du Rhône 12, 1204 Genève",
  issuerCountry: "CH", issuerIban: "CH44 3199 9123 0008 8901 2", issuerLegalForm: "Raison individuelle", taxTreatment: null,
} as unknown as InvoiceRow
const lignes = [{ id: 1, label: "Detailing complet", description: null, quantity: 1, unitPriceCents: 8500 }] as unknown as InvoiceItemRow[]

describe("L107 — rendu PDF réel", () => {
  it("facture suisse : PDF valide de 2 pages", async () => {
    const buf = await renderInvoicePdf({ invoice: suisse, items: lignes })
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-")
    expect(buf.toString("latin1")).toMatch(/\/Count 2\b/)
  }, 30_000)

  it("facture suisse en Factur-X : 2 pages, aucune police non incorporée (PDF/A-3)", async () => {
    const buf = await renderInvoicePdf({ invoice: suisse, items: lignes, embeddedFonts: true })
    expect(buf.toString("latin1")).toMatch(/\/Count 2\b/)
    expect(buf.toString("latin1")).not.toContain("Helvetica")
  }, 30_000)
})
