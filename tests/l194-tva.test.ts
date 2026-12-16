import { describe, expect, it } from "vitest"
import {
  exemptionPlaceholder,
  getExemptionMentions,
  resolveExemptionField,
} from "@/lib/billing/exemption-mentions"

const FR = "TVA non applicable, art. 293 B du CGI"
const BE = "Régime particulier de franchise des petites entreprises"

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

  it("assujetti : inchangé", () => {
    for (const country of ["BE", "CH"]) {
      expect(resolveExemptionField({ country, vatStatus: "subject", stored: FR })).toEqual({ saved: FR, shown: FR })
    }
  })
})
