import { describe, expect, it } from "vitest"
import { keepColorsInDarkMode, renderNewsletter } from "@/lib/newsletter/template"

process.env.BETTER_AUTH_SECRET = "test-secret-for-newsletter-0123456789"

describe("Ticket lisible en mode sombre (Gmail, Apple Mail)", () => {
  const m = renderNewsletter({
    items: [{ title: "Vendez des cartes cadeaux", body: "Le montant est déduit au rendez-vous.", section: "Cartes cadeaux", where: "Plus › Cartes cadeaux", href: "/admin/cartes-cadeaux", cta: "Activer" }],
    unsubscribeUrl: "https://www.detailflow.fr/api/newsletter/unsubscribe?t=abc",
    baseUrl: "https://www.detailflow.fr",
    reportNumber: 1,
    date: new Date("2026-12-15T09:00:00Z"),
    companyName: "TM Detailing",
    kind: "account",
    source: null,
  })

  it("annonce la prise en charge du mode sombre", () => {
    expect(m.html).toContain('<meta name="color-scheme" content="light dark">')
  })

  it("chaque cellule de texte colorée porte sa couleur sur un span", () => {
    const leaf = /<td[^>]*style="[^"]*color:(#[0-9A-Fa-f]{3,6})[^"]*"[^>]*>((?:(?!<\/?td|<table)[\s\S])*?)<\/td>/g
    let n = 0
    for (const [, color, inner] of m.html.matchAll(leaf)) {
      n++
      expect(inner.startsWith(`<span style="color:${color}">`)).toBe(true)
    }
    expect(n).toBeGreaterThan(5)
    expect(m.html).toContain('<span style="color:#A9B7D0">Le montant est déduit au rendez-vous.</span>')
  })

  it("le fond du ticket est aussi posé en bgcolor", () => {
    expect(m.html).toMatch(/<table[^>]*bgcolor="#/)
  })

  it("ne touche pas une cellule qui contient un tableau", () => {
    const h = '<td style="color:#fff"><table><tr><td style="color:#000">x</td></tr></table></td>'
    expect(keepColorsInDarkMode(h)).toBe('<td style="color:#fff"><table><tr><td style="color:#000"><span style="color:#000">x</span></td></tr></table></td>')
  })
})
