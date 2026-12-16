import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/app/super-admin/nouveautes/actions", () => ({
  importNewsletterContactsAction: vi.fn(),
  setNewsletterPausedAction: vi.fn(),
  createCampaignAction: vi.fn(),
  cancelCampaignAction: vi.fn(),
}))

import NouveautesPage from "@/app/marketing/nouveautes/page"
import { NewsletterPanel, type NewsletterPanelData } from "@/components/super-admin/newsletter-panel"

const data = (other = 0): NewsletterPanelData => ({
  migrationApplied: true,
  configReady: true,
  missing: [],
  problems: [],
  paused: true,
  pausedReason: null,
  nextSend: "mardi, 10 h",
  freshCount: 4,
  dailyCap: 20,
  stats: {
    accounts: 38,
    prospects: 112,
    swissWithoutConsent: 9,
    otherWithoutConsent: other,
    unknownCountry: 17,
    unverified: 2,
    unsubscribed: 3,
    inError: 1,
  },
  journal: [
    { id: 1, sendDate: "2026-12-13", newsIds: ["L82", "L123", "L115", "L75"], status: "sending", sent: 20, failed: 0, opened: 0, unsubscribed: 0, pending: 130 },
  ],
})

const panel = (d: NewsletterPanelData) => renderToStaticMarkup(createElement(NewsletterPanel, { data: d }))

describe("L109 — écrans conformes à l'aperçu", () => {
  it("/nouveautes garde le thème clair de la vitrine, même en maintenance (sans en-tête ni pied)", () => {
    const html = renderToStaticMarkup(createElement(NouveautesPage))
    expect(html).toMatch(/^<div class="[^"]*\bdf-mkt\b[^"]*\bbg-background\b/)
  })

  it("destinataires : tableau horizontal sur ordinateur, liste verticale sur téléphone", () => {
    const html = panel(data())
    const wide = html.match(/<table[^>]*data-view="stats-desktop"[\s\S]*?<\/table>/)?.[0] ?? ""
    expect(wide.match(/<tr/g)).toHaveLength(2)
    for (const label of ["Comptes", "Prospects", "Suisse sans accord", "Pays inconnu", "Non vérifiés", "Désinscrits", "En erreur"]) {
      expect(wide).toContain(`>${label}</th>`)
    }
    expect(html).toMatch(/<table[^>]*data-view="stats-mobile"/)
  })

  it("« Autre pays sans accord » : absent à zéro (comme l'aperçu), affiché sinon", () => {
    expect(panel(data(0))).not.toContain("Autre pays")
    expect(panel(data(4))).toContain("Autre pays sans accord")
  })

  it("journal : résumé compact sur téléphone, tableau à partir de la taille ordinateur", () => {
    const html = panel(data())
    const compact = html.match(/<ul[^>]*data-view="journal-mobile"[\s\S]*?<\/ul>/)?.[0] ?? ""
    expect(compact).toContain("md:hidden")
    expect(compact).toContain("Dim. 13/12 · 4 nouveautés")
    expect(compact).toContain("20 envoyés · ouverts — · 0 désinscription")
    expect(html).toMatch(/<table[^>]*class="hidden [^"]*md:table[^"]*"[^>]*data-view="journal-desktop"/)
    expect(html).toContain("L82, L123, L115, L75")
  })
})
