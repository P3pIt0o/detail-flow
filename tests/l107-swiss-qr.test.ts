import { describe, it, expect } from "vitest"
import {
  buildSwissQrBill,
  isQrIban,
  isValidIban,
  mod10Recursive,
  parseSwissAddress,
  qrReferenceFromInvoiceId,
  swissQrUnavailableReason,
  type SwissQrInput,
} from "@/lib/invoice/swiss-qr"

// IBAN d'exemple publiés par SIX / les banques suisses.
const QR_IBAN = "CH44 3199 9123 0008 8901 2"
const IBAN = "CH93 0076 2011 6238 5295 7"

const base: SwissQrInput = {
  documentType: "invoice",
  number: "FAC-2026-0007",
  invoiceId: 72,
  issuerCountry: "CH",
  issuerName: "Detailing Léman",
  issuerAddress: "Rue du Rhône 12\n1204 Genève",
  issuerIban: IBAN,
  currencyCode: "CHF",
  balanceCents: 123450,
}

describe("L107 — QR-facture : outils", () => {
  it("IBAN : contrôle modulo 97", () => {
    expect(isValidIban(IBAN)).toBe(true)
    expect(isValidIban(QR_IBAN)).toBe(true)
    expect(isValidIban("CH93 0076 2011 6238 5295 8")).toBe(false)
    expect(isValidIban("pas un iban")).toBe(false)
  })
  it("QR-IBAN : IID 30000-31999", () => {
    expect(isQrIban(QR_IBAN)).toBe(true)
    expect(isQrIban(IBAN)).toBe(false)
    expect(isQrIban("FR7630006000011234567890189")).toBe(false)
  })
  it("modulo 10 récursif : exemple officiel SIX", () => {
    // Référence d'exemple SIX : 21 00000 00003 13947 14300 09017
    expect(mod10Recursive("21000000000313947143000901")).toBe(7)
  })
  it("référence QRR : 27 chiffres, dernier = contrôle", () => {
    const ref = qrReferenceFromInvoiceId(72)
    expect(ref).toMatch(/^\d{27}$/)
    expect(ref.slice(0, 26)).toBe("72".padStart(26, "0"))
    expect(Number(ref[26])).toBe(mod10Recursive(ref.slice(0, 26)))
  })
  it("adresse : « rue numéro » + « NPA localité »", () => {
    expect(parseSwissAddress("Rue du Rhône 12, 1204 Genève")).toEqual({
      street: "Rue du Rhône",
      buildingNumber: "12",
      postalCode: "1204",
      town: "Genève",
    })
    expect(parseSwissAddress("Chemin des Vignes 3b\nCH-1006 Lausanne\nSuisse")?.buildingNumber).toBe("3b")
    expect(parseSwissAddress("Place du Marché, 1800 Vevey")).toEqual({
      street: "Place du Marché",
      buildingNumber: "",
      postalCode: "1800",
      town: "Vevey",
    })
    expect(parseSwissAddress("Rue du Rhône 12 Genève")).toBeNull()
    expect(parseSwissAddress("1204 Genève")).toBeNull()
    expect(parseSwissAddress(null)).toBeNull()
  })
})

describe("L107 — QR-facture : contenu (Swiss Payments Code 0200)", () => {
  it("IBAN classique : structure complète, adresse S, montant, référence NON", () => {
    const bill = buildSwissQrBill(base)!
    expect(bill).not.toBeNull()
    const lines = bill.payload.split("\n")
    expect(lines.length).toBe(31)
    expect(lines.slice(0, 4)).toEqual(["SPC", "0200", "1", "CH9300762011623852957"])
    expect(lines.slice(4, 11)).toEqual(["S", "Detailing Léman", "Rue du Rhône", "12", "1204", "Genève", "CH"])
    expect(lines.slice(11, 18)).toEqual(["", "", "", "", "", "", ""])
    expect(lines[18]).toBe("1234.50")
    expect(lines[19]).toBe("CHF")
    expect(lines.slice(20, 27)).toEqual(["", "", "", "", "", "", ""])
    expect(lines[27]).toBe("NON")
    expect(lines[28]).toBe("")
    expect(lines[29]).toBe("Facture FAC-2026-0007")
    expect(lines[30]).toBe("EPD")
    expect(bill.payload.endsWith("\n")).toBe(false)
  })
  it("QR-IBAN : référence QRR à 27 chiffres", () => {
    const bill = buildSwissQrBill({ ...base, issuerIban: QR_IBAN })!
    const lines = bill.payload.split("\n")
    expect(lines[27]).toBe("QRR")
    expect(lines[28]).toBe(qrReferenceFromInvoiceId(72))
    expect(bill.referenceDisplay).toMatch(/^\d{2}( \d{5}){5}$/)
    expect(bill.referenceDisplay.replace(/ /g, "")).toBe(lines[28])
  })
  it("EUR accepté, autres devises refusées", () => {
    expect(buildSwissQrBill({ ...base, currencyCode: "EUR" })?.currency).toBe("EUR")
    expect(buildSwissQrBill({ ...base, currencyCode: "USD" })).toBeNull()
    expect(buildSwissQrBill({ ...base, currencyCode: null })).toBeNull()
  })
  it("montant : reste à régler, jamais nul ou négatif", () => {
    expect(buildSwissQrBill({ ...base, balanceCents: 8500 })?.amount).toBe("85.00")
    expect(buildSwissQrBill({ ...base, balanceCents: 1 })?.amount).toBe("0.01")
    expect(buildSwissQrBill({ ...base, balanceCents: 0 })).toBeNull()
    expect(buildSwissQrBill({ ...base, balanceCents: -100 })).toBeNull()
  })
  it("jamais sur un avoir, un brouillon, hors Suisse ou sans IBAN suisse valide", () => {
    expect(buildSwissQrBill({ ...base, documentType: "credit_note" })).toBeNull()
    expect(buildSwissQrBill({ ...base, number: null })).toBeNull()
    expect(buildSwissQrBill({ ...base, issuerCountry: "FR" })).toBeNull()
    expect(buildSwissQrBill({ ...base, issuerIban: null })).toBeNull()
    expect(buildSwissQrBill({ ...base, issuerIban: "FR7630006000011234567890189" })).toBeNull()
    expect(buildSwissQrBill({ ...base, issuerIban: "CH93 0076 2011 6238 5295 8" })).toBeNull()
  })
  it("adresse illisible → pas de QR-facture + avertissement", () => {
    expect(buildSwissQrBill({ ...base, issuerAddress: "Genève" })).toBeNull()
    expect(swissQrUnavailableReason({ issuerCountry: "CH", issuerIban: IBAN, issuerAddress: "Genève" })).toMatch(/NPA localité/)
  })
  it("avertissement : rien hors Suisse, sans IBAN ou quand tout est bon", () => {
    expect(swissQrUnavailableReason({ issuerCountry: "FR", issuerIban: IBAN, issuerAddress: "x" })).toBeNull()
    expect(swissQrUnavailableReason({ issuerCountry: "CH", issuerIban: null, issuerAddress: "x" })).toBeNull()
    expect(swissQrUnavailableReason({ issuerCountry: "CH", issuerIban: IBAN, issuerAddress: base.issuerAddress })).toBeNull()
    expect(swissQrUnavailableReason({ issuerCountry: "CH", issuerIban: "FR7630006000011234567890189", issuerAddress: base.issuerAddress })).toMatch(/IBAN/)
  })
})
