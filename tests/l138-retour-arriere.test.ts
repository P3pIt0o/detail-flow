import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

// Retour arrière : le seul réglage passe à faux.
vi.mock("@/lib/pricing/offer-mode", () => ({ OFFRE_UNIQUE: false }))

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }))

import { Pricing } from "@/components/marketing/v4/pricing"
import { COMPARE_COLUMNS, COMPARE_CATEGORIES } from "@/components/marketing/v4/pricing-data"
import { getLandingFaq } from "@/components/marketing/v4/faq-data"
import { FlowSection } from "@/components/marketing/v4/flow-section"
import { Website } from "@/components/marketing/v4/website"
import { ConditionsContent } from "@/components/legal/conditions-content"
import { DomainSettings } from "@/components/admin/settings/domain-settings"
import { generateMetadata } from "@/app/marketing/layout"

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/&#x27;/g, "'")

describe("L138 — OFFRE_UNIQUE à faux : les anciens textes reviennent", () => {
  it("tarifs : anciennes formules, anciens textes, ni minuteur ni offre unique", () => {
    const out = html(createElement(Pricing))
    for (const text of [
      "Une formule pour chaque étape de votre activité",
      "30 jours gratuits sur Indépendant",
      "19,90 €",
      "34,90 €",
      "59,90 €",
      "DetailFlow grandit avec votre activité.",
      "Offre Lifetime",
      "Indépendant, Performance et Équipe : 0 % de commission.",
      "Certaines fonctionnalités des offres payantes arrivent progressivement.",
    ])
      expect(out, text).toContain(text)
    expect(out).not.toMatch(/Une seule offre|39 €|390 €|role="timer"|arrive bientôt|Avec DetailFlow/)
  })

  it("comparateur : quatre colonnes", () => {
    expect(COMPARE_COLUMNS.map((c) => c.name)).toEqual(["Essentiel", "Indépendant", "Performance", "Équipe"])
    const crm = COMPARE_CATEGORIES.flatMap((c) => c.rows).find((r) => r.label === "Leads / CRM prospects")
    expect(crm?.values).toEqual({ starter: false, pro: false, ultime: true, entreprise: true })
  })

  it("FAQ, titre Google, conditions et domaine : anciens textes", () => {
    const faq = JSON.stringify(getLandingFaq(new Date()))
    expect(faq).toContain("Indépendant coûte 19,90 €/mois")
    expect(faq).toContain("La gestion autonome du domaine personnalisé depuis votre espace arrive bientôt.")
    expect(faq).not.toMatch(/39 €|tout compris|restez abonné/)
    // L100 — « Marketing avancé » est livré sous le nom « Campagnes pub ».
    expect(faq).not.toContain("Marketing avancé")
    const meta = JSON.stringify(generateMetadata())
    expect(meta).toContain("DetailFlow — Logiciel de gestion et de réservation pour le detailing automobile")
    expect(meta).not.toMatch(/tout compris|Gratuit pour commencer/)
    const terms = html(createElement(ConditionsContent))
    expect(terms).toContain("plusieurs formules")
    expect(terms).not.toMatch(/390 €|restez abonné/)
    expect(html(createElement(Website))).toContain("être relié avec notre accompagnement.")
    expect(html(createElement(DomainSettings, { view: { kind: "locked" }, canVerify: false } as never))).toContain(
      "Disponible avec la formule Performance",
    )
  })

  it("la section Flow reste", () => {
    const out = html(createElement(FlowSection))
    expect(out).toContain('id="flow-title"')
    expect(out).toContain("Flow s'occupe de tout")
  })
})
