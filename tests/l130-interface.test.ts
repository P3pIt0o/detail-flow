import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock("@/app/admin/(dashboard)/flow/automatisations/actions", () => ({
  answerFlowProposalAction: async () => ({ ok: true }),
  sendFlowSeasonOfferAction: async () => ({ ok: true }),
  saveFlowSettingAction: async () => ({ ok: true }),
  saveFlowServiceFollowupAction: async () => ({ ok: true }),
}))

import { AutomationBrief } from "@/components/flow/automation-brief"
import { AutomationSettings } from "@/components/flow/automation-settings"

describe("L130 — bloc Flow de l'écran Aujourd'hui", () => {
  it("proposition météo : question + Non / Oui ; offre de saison au prix du catalogue", () => {
    const html = renderToStaticMarkup(
      createElement(AutomationBrief, {
        brief: {
          proposal: { id: 1, kind: "weather", title: "Pluie forte prévue demain à 10:00", detail: "Sophie Martin, chez le client. Proposer un autre créneau au client ?" },
          season: { id: 2, label: "après l'hiver", count: 12, services: [{ id: 11, name: "Nettoyage complet", priceCents: 12900 }], smsCount: 3 },
          sending: 0,
        },
        settingsHref: "/admin/flow/automatisations",
      }),
    )
    expect(html).toContain("Pluie forte prévue demain à 10:00")
    expect(html).toContain(">Non<")
    expect(html).toContain("Oui")
    expect(html).toContain("Nettoyage complet — 129 €")
    expect(html).toContain("Envoyer à 12 clients")
    expect(html).toContain("Pas cette année")
    expect(html).toContain("jusqu&#x27;à 3 SMS offerts utilisés (jamais vos SMS achetés)")
    expect(html).toContain("Remise à appliquer vous-même à l&#x27;encaissement.")
    expect(html).toContain("Réglages de Flow")
  })

  it("aucune proposition : seulement le lien des réglages", () => {
    const html = renderToStaticMarkup(createElement(AutomationBrief, { brief: { proposal: null, season: null, sending: 0 }, settingsHref: "/x" }))
    expect(html).not.toContain("<section")
    expect(html).toContain("Réglages de Flow")
  })

  it("réglages : valeurs déjà remplies, « Jamais » possible par prestation", () => {
    const html = renderToStaticMarkup(
      createElement(AutomationSettings, {
        initial: { weatherEnabled: true, followupsEnabled: true, followupsAutoSend: false },
        services: [
          { id: 10, name: "Protection céramique", months: 6 },
          { id: 12, name: "Lavage extérieur", months: null },
        ],
        choices: [1, 3, 6],
      }),
    )
    expect(html).toContain("Alertes météo")
    expect(html).toContain("Envoyer les relances sans me demander")
    expect(html).toMatch(/<option value="6" selected="">6 mois<\/option>/)
    expect(html).toContain("Jamais")
  })
})
