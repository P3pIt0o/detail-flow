import { describe, it, expect } from "vitest"
import {
  billingSetupInputFromSettings,
  invoiceLegalExtras,
  issuanceBlockedMessage,
  LATE_PAYMENT_PENALTIES_MENTION,
  missingMandatoryBillingItems,
  OPERATION_CATEGORY_LABEL,
  printedLegalForm,
} from "@/lib/invoice/legal-mentions"

// Réglages FR complets (micro-entreprise en franchise de TVA).
const completeFR = {
  billingProfileConfirmedAt: new Date("2026-11-01"),
  legalForm: "Micro-entreprise",
  legalRegistrationNumber: "12345678900012",
  vatNumber: null,
  vatStatus: "exempt",
  vatEnabled: false,
  vatExemptNote: "TVA non applicable, art. 293 B du CGI",
  defaultCurrency: "EUR",
  invoiceCompanyAddress: "12 rue des Lilas, 44000 Nantes",
  invoiceIban: null,
  invoiceDueDays: 30,
  invoicePrefix: "FAC",
  frBusinessCategory: "pme",
}

describe("L107 — forme juridique imprimée", () => {
  it("micro-entreprise et EI (France) → « Entrepreneur individuel (EI) »", () => {
    expect(printedLegalForm("Micro-entreprise", "FR")).toBe("Entrepreneur individuel (EI)")
    expect(printedLegalForm("Entreprise individuelle (EI)", "fr")).toBe("Entrepreneur individuel (EI)")
    expect(printedLegalForm(" micro-entreprise ", null)).toBe("Entrepreneur individuel (EI)")
  })
  it("société ou Suisse : texte saisi tel quel", () => {
    expect(printedLegalForm("SASU", "FR")).toBe("SASU")
    expect(printedLegalForm("Raison individuelle", "CH")).toBe("Raison individuelle")
    expect(printedLegalForm("Micro-entreprise", "CH")).toBe("Micro-entreprise")
  })
  it("vide ou inconnu → rien", () => {
    expect(printedLegalForm("", "FR")).toBeNull()
    expect(printedLegalForm(null, "FR")).toBeNull()
    expect(printedLegalForm("unknown", "FR")).toBeNull()
    expect(printedLegalForm("__unknown__", "FR")).toBeNull()
  })
})

describe("L107 — mentions ajoutées au PDF", () => {
  const base = { issuerLegalForm: "Entrepreneur individuel (EI)", issuerCountry: "FR", customerType: "business", documentType: "invoice" }

  it("client pro, vendeur en France : forme + catégorie + pénalités", () => {
    const x = invoiceLegalExtras(base)
    expect(x.legalForm).toBe("Entrepreneur individuel (EI)")
    expect(x.category).toBe(OPERATION_CATEGORY_LABEL)
    expect(x.latePenalties).toBe(LATE_PAYMENT_PENALTIES_MENTION)
    expect(x.latePenalties).toMatch(/40 €/)
    expect(x.latePenalties).toMatch(/L441-10/)
  })
  it("client particulier ou type inconnu : pas de pénalités", () => {
    expect(invoiceLegalExtras({ ...base, customerType: "individual" }).latePenalties).toBeNull()
    expect(invoiceLegalExtras({ ...base, customerType: null }).latePenalties).toBeNull()
    expect(invoiceLegalExtras({ ...base, customerType: "individual" }).category).toBe(OPERATION_CATEGORY_LABEL)
  })
  it("vendeur en Suisse ou avoir : pas de pénalités", () => {
    expect(invoiceLegalExtras({ ...base, issuerCountry: "CH" }).latePenalties).toBeNull()
    expect(invoiceLegalExtras({ ...base, documentType: "credit_note" }).latePenalties).toBeNull()
  })
  it("facture émise avant L107 (issuerLegalForm nul) : rendu inchangé", () => {
    expect(invoiceLegalExtras({ ...base, issuerLegalForm: null })).toEqual({ legalForm: null, category: null, latePenalties: null })
    expect(invoiceLegalExtras({ ...base, issuerLegalForm: "  " })).toEqual({ legalForm: null, category: null, latePenalties: null })
  })
})

describe("L107 — éléments bloquants avant émission", () => {
  it("profil complet → aucun manque", () => {
    expect(missingMandatoryBillingItems(billingSetupInputFromSettings(completeFR, "FR"))).toEqual([])
  })

  const cases: [string, Partial<typeof completeFR>, string][] = [
    ["forme juridique", { legalForm: "" }, "Identité légale"],
    ["adresse", { invoiceCompanyAddress: "" }, "Adresse de facturation"],
    ["profil non confirmé", { billingProfileConfirmedAt: null as unknown as Date }, "Confirmation du profil"],
    ["SIREN", { legalRegistrationNumber: null as unknown as string }, "SIREN"],
    ["situation TVA", { vatStatus: "unknown" }, "Situation TVA"],
    ["mention d'exonération", { vatExemptNote: "" }, "Mention d'exonération"],
    ["devise", { defaultCurrency: "" }, "Devise"],
  ]
  for (const [name, patch, label] of cases) {
    it(`${name} manquant → « ${label} » bloque`, () => {
      const missing = missingMandatoryBillingItems(billingSetupInputFromSettings({ ...completeFR, ...patch }, "FR"))
      expect(missing.some((m) => m.includes(label))).toBe(true)
    })
  }

  it("redevable de la TVA sans numéro de TVA → bloque", () => {
    const missing = missingMandatoryBillingItems(
      billingSetupInputFromSettings({ ...completeFR, vatStatus: "subject", vatEnabled: true, vatNumber: null }, "FR"),
    )
    expect(missing.length).toBe(1)
  })

  it("SIRET historique repris pour la France (comme la page Réglages)", () => {
    const s = { ...completeFR, legalRegistrationNumber: null, invoiceSiret: "12345678900012" }
    expect(missingMandatoryBillingItems(billingSetupInputFromSettings(s, "FR"))).toEqual([])
    expect(billingSetupInputFromSettings(s, "CH").legalRegistrationNumber).toBe("")
  })

  it("aucun réglage → tout l'indispensable est listé", () => {
    expect(missingMandatoryBillingItems(billingSetupInputFromSettings(null, null)).length).toBeGreaterThanOrEqual(6)
  })

  it("message en une phrase : quoi + où", () => {
    expect(issuanceBlockedMessage(["Identité légale", "SIREN"])).toBe(
      "Impossible d'émettre la facture : renseignez Identité légale, SIREN dans vos paramètres de facturation (Réglages › Paiements et factures › Facturation).",
    )
    expect(issuanceBlockedMessage(["SIREN"], "avoir")).toMatch(/^Impossible d'émettre l'avoir : /)
  })

  it("fin de visite : le message est reconnu (bouton « Ouvrir les paramètres de facturation »)", () => {
    // Même test que visit-actions.ts (settingsLink) et même préfixe retiré.
    const msg = issuanceBlockedMessage(["SIREN"])
    expect(/paramètres de facturation/.test(msg)).toBe(true)
    expect(msg.replace(/^Impossible d'émettre la facture : /, "")).toMatch(/^renseignez SIREN/)
  })

  it("forme « je ne sais pas » (__unknown__) → indispensable manquant", () => {
    const items = missingMandatoryBillingItems(
      billingSetupInputFromSettings(
        {
          billingProfileConfirmedAt: new Date(),
          legalForm: "__unknown__",
          legalRegistrationNumber: "732 829 320",
          vatStatus: "exempt",
          vatExemptNote: "TVA non applicable, art. 293 B du CGI",
          defaultCurrency: "EUR",
          invoiceCompanyAddress: "1 rue A, 75001 Paris",
        },
        "FR",
      ),
    )
    expect(items).toContain("Identité légale")
  })
})
