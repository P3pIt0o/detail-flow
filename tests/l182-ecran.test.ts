import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

/** L182 — écran Réseaux conforme à l'aperçu validé. */

vi.mock("@/app/super-admin/reseaux/actions", () => ({}))
vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }))

import { SocialPlanner } from "@/components/super-admin/social-planner"

const html = renderToStaticMarkup(
  createElement(SocialPlanner, {
    data: {
      available: true,
      configured: true,
      error: null,
      pick: null,
      accounts: [
        { slot: "detailflow", username: "detailfl0w" },
        { slot: "groomflow", username: null },
      ],
      week: { label: "Semaine du 14 au 20 décembre", previous: "2026-12-07", next: "2026-12-21", days: [] },
      posts: [],
      defaultDate: "2026-12-14",
    },
  }),
)

describe("L182 — écran Réseaux", () => {
  it("le choix « Compte » affiche le @ du compte visé", () => {
    expect(html).toContain("DetailFlow (@detailfl0w)")
  })

  it("la liste porte le titre « Publications »", () => {
    expect(html).toMatch(/>Publications<\//)
  })

  it("sur téléphone, un lien mène au formulaire dès le haut de l'écran", () => {
    expect(html).toMatch(/<a href="#programmer"[^>]*>Programmer une publication<\/a>/)
    expect(html).toContain('id="programmer"')
  })

  it("la liste vide dit quoi faire", () => {
    expect(html).toContain("Aucune publication à venir. Programmez-en une avec le formulaire « Programmer ».")
  })
})
