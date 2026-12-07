import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { CoachCard } from "@/components/admin/today/coach-card"
import type { CoachCardView } from "@/lib/coach/types"

vi.mock("@/app/admin/(dashboard)/coach-actions", () => ({ coachAnswerAction: vi.fn(), coachFeedbackAction: vi.fn() }))

const html = (askLevel: boolean) => {
  const view: CoachCardView = {
    historyId: 1,
    tip: { id: "t", title:"Titre", lines: ["Une ligne."], themeLabel: "Produits", href: "/admin/prestations", actionLabel: "Voir" },
    answered: false,
    askLevel,
    canWrite: true,
    settingsHref: "/admin/parametres?tab=conseils",
  }
  return renderToStaticMarkup(createElement(CoachCard, { view }))
}

describe("L110 — carte du conseil", () => {
  it("premier affichage : le titre et la question seuls", () => {
    expect(html(true)).toContain("Quel est votre niveau ?")
    expect(html(true)).not.toContain("Produits")
    expect(html(true)).not.toContain("Régler le coach")
  })

  it("ensuite : thème et lien vers les réglages", () => {
    expect(html(false)).toContain("Conseil du jour · Produits")
    expect(html(false)).toContain("Régler le coach")
  })
})
