import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

/** L156 — dernières corrections de relecture : ce que l'écran annonce est ce qui part. Sans base. */
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("@/app/admin/(dashboard)/flow/propositions-actions", () => ({ sendProposalAction: async () => ({ ok: true }), ignoreProposalAction: async () => ({ ok: true }) }))
vi.mock("@/app/admin/(dashboard)/flow/mise-en-route-actions", () => ({ finishSetupAction: async () => ({ ok: true }) }))

import { clientsSentence } from "@/components/flow/onboarding"
import { ProposalList, canSend, seasonPreview } from "@/components/flow/proposal-list"
import { presetSentence } from "@/lib/flow/lines"
import { detailingPack } from "@/lib/flow/packs/detailing"
import type { Proposal } from "@/lib/flow/proposals"

const source = (path: string) => readFileSync(path, "utf8")

const season = {
  services: [
    { id: 1, name: "Lavage complet", priceCents: 8000 },
    { id: 2, name: "Polissage", priceCents: 20000 },
  ],
  count: 3,
  smsCount: 0,
  label: "avant l'hiver",
  companyName: "Atelier Test",
  bookingUrl: "https://exemple.test/reserver",
}

const proposal = (over: Partial<Proposal>): Proposal => ({
  key: "flow:1",
  kind: "followup",
  title: "Rappel",
  why: "6 mois écoulés",
  example: "Bonjour",
  editable: null,
  season: null,
  ...over,
})

describe("aide de Flow", () => {
  const faq = JSON.stringify(detailingPack.help)

  it("dit que « Tout seul » envoie sans validation", () => {
    expect(faq).not.toContain("Non. Il les prépare, c'est vous qui les envoyez.")
    expect(faq).toContain("réglées sur « Tout seul »")
  })

  it("renvoie vers « Réglages » pour les réponses au questionnaire", () => {
    expect(source("lib/flow/packs/detailing/index.ts")).not.toContain("En bas de la page, « Mes réponses")
    expect(faq).toContain("« Réglages », puis « Autres réglages »")
  })
})

describe("mode Équilibré", () => {
  it("ne promet pas Instagram tant qu'il est « Bientôt »", () => {
    expect(presetSentence("balanced", true)).not.toContain("Instagram")
    expect(presetSentence("balanced", true)).toContain("Seul pour les rappels")
    expect(presetSentence("balanced", false)).toContain("Instagram")
    expect(source("components/flow/settings-view.tsx")).toContain("presetSentence(p, ")
  })
})

describe("question « écrire à vos clients »", () => {
  it("annonce les messages aux clients pas revenus", () => {
    expect(clientsSentence()).toContain("messages aux clients pas revenus")
    expect(clientsSentence(["reviews", "quote", "thanks"])).toContain("messages aux clients pas revenus")
  })
})

describe("offre de saison", () => {
  it("montre le message avec la prestation et la remise choisies", () => {
    const first = seasonPreview(season, 1, "")!
    expect(first).toContain("Lavage complet à partir de")
    expect(first).toContain("Atelier Test")
    expect(first).not.toContain("remise")
    const chosen = seasonPreview(season, 2, "15")!
    expect(chosen).toContain("Polissage à partir de")
    expect(chosen).toContain("de remise")
  })

  it("remise invalide ou prestation inconnue : aucun exemple trompeur", () => {
    expect(seasonPreview(season, 1, "500")).toBeNull()
    expect(seasonPreview(season, 99, "")).toBeNull()
  })

  it("la carte l'affiche", () => {
    const html = renderToStaticMarkup(createElement(ProposalList, { proposals: [proposal({ kind: "season", example: null, season })] }))
    expect(html).toContain("Lavage complet à partir de")
  })
})

describe("« Tout valider »", () => {
  it("reste proposé avec une seule proposition, jamais pour la seule offre de saison", () => {
    const render = (p: Proposal) => renderToStaticMarkup(createElement(ProposalList, { proposals: [p] }))
    expect(render(proposal({}))).toContain("Tout valider")
    expect(render(proposal({ kind: "season", season }))).not.toContain("Tout valider")
  })
})

describe("message vidé par le pro", () => {
  it("ne peut pas partir avec le texte d'origine", () => {
    expect(canSend("text", "  ")).toBe(false)
    expect(canSend("text", "Mon texte")).toBe(true)
    expect(canSend("note", "")).toBe(true)
    expect(canSend(null, "")).toBe(true)
  })
})
