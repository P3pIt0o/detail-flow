import { describe, expect, it } from "vitest"
import {
  exemptionNoteToSave,
  exemptionPlaceholder,
  followExemptionContext,
  getExemptionMentions,
  resolveExemptionField,
} from "@/lib/billing/exemption-mentions"
import type { computeBillingSetup } from "@/lib/billing/setup-checklist"
import { missingMandatoryBillingItems } from "@/lib/invoice/legal-mentions"

const FR = "TVA non applicable, art. 293 B du CGI"
const BE = "Régime particulier de franchise des petites entreprises"

const profile: Parameters<typeof computeBillingSetup>[0] = {
  country: "CH",
  confirmed: true,
  legalForm: "micro",
  legalRegistrationNumber: "CHE-123.456.788",
  vatNumber: null,
  vatStatus: "exempt",
  vatEnabled: false,
  vatExemptNote: null,
  defaultCurrency: "CHF",
  invoiceCompanyAddress: "1 rue du Lac, Genève",
  invoiceIban: null,
  invoiceDueDays: 30,
  invoicePrefix: "FAC",
  frBusinessCategory: null,
}

describe("L194 — mention d'exonération selon le pays", () => {
  it("FR : inchangé", () => {
    expect(resolveExemptionField({ country: "FR", vatStatus: "exempt", stored: FR })).toEqual({ saved: FR, shown: FR })
    expect(resolveExemptionField({ country: "FR", vatStatus: "exempt", stored: null })).toEqual({ saved: FR, shown: FR })
    expect(exemptionPlaceholder("FR")).toBe(FR)
  })

  it("BE : le défaut français enregistré laisse place à la mention belge proposée", () => {
    for (const vatStatus of ["exempt", "unknown"]) {
      expect(resolveExemptionField({ country: "BE", vatStatus, stored: FR })).toEqual({ saved: FR, shown: BE })
    }
    expect(resolveExemptionField({ country: "be", vatStatus: "exempt", stored: null })).toEqual({ saved: "", shown: BE })
    expect(getExemptionMentions({ country: "BE", vatStatus: "exempt" }).proposals[0].mention).toBe(BE)
    expect(exemptionPlaceholder("BE")).toBe(BE)
  })

  it("CH : aucun défaut, champ vide", () => {
    expect(resolveExemptionField({ country: "CH", vatStatus: "exempt", stored: FR })).toEqual({ saved: FR, shown: "" })
    // Après enregistrement du champ vide (NULL en base), rien ne reste à enregistrer.
    expect(resolveExemptionField({ country: "CH", vatStatus: "exempt", stored: null })).toEqual({ saved: "", shown: "" })
    expect(exemptionPlaceholder("CH")).toBe("")
  })

  it("mention personnalisée conservée", () => {
    for (const country of ["FR", "BE", "CH"]) {
      const r = resolveExemptionField({ country, vatStatus: "exempt", stored: "Ma mention" })
      expect(r).toEqual({ saved: "Ma mention", shown: "Ma mention" })
    }
  })

  it("CH : enregistrer un autre champ ne vide pas la mention", () => {
    const { saved, shown } = resolveExemptionField({ country: "CH", vatStatus: "exempt", stored: FR })
    const sent = exemptionNoteToSave({ vatEnabled: false, value: shown, proposed: shown, saved })
    expect(sent).toBe(FR)
    expect(missingMandatoryBillingItems({ ...profile, vatExemptNote: sent })).not.toContain("Mention d'exonération")
    // Contre-épreuve : un champ vide envoyé tel quel bloquerait la facture.
    expect(missingMandatoryBillingItems({ ...profile, vatExemptNote: "" })).toContain("Mention d'exonération")
    // Une saisie explicite est bien envoyée.
    expect(exemptionNoteToSave({ vatEnabled: false, value: "Ma mention", proposed: shown, saved })).toBe("Ma mention")
  })

  it("TVA cochée : la proposition masquée n'est pas envoyée", () => {
    expect(exemptionNoteToSave({ vatEnabled: true, value: BE, proposed: BE, saved: FR })).toBe(FR)
    expect(exemptionNoteToSave({ vatEnabled: false, value: BE, proposed: BE, saved: FR })).toBe(BE)
  })

  it("changement de pays sur le même écran : le champ non modifié suit", () => {
    const base = { vatStatus: "exempt", saved: FR }
    expect(followExemptionContext({ ...base, country: "BE", value: FR, proposed: FR }).value).toBe(BE)
    expect(followExemptionContext({ ...base, country: "FR", value: BE, proposed: BE }).value).toBe(FR)
    expect(followExemptionContext({ ...base, country: "BE", value: "Ma mention", proposed: FR }).value).toBe(
      "Ma mention",
    )
  })

  it("assujetti : inchangé", () => {
    for (const country of ["BE", "CH"]) {
      expect(resolveExemptionField({ country, vatStatus: "subject", stored: FR })).toEqual({ saved: FR, shown: FR })
    }
  })
})
