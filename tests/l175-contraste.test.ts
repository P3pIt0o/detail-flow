import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

/** Contraste WCAG entre deux couleurs #rrggbb. */
function contraste(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [clair, sombre] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (clair + 0.05) / (sombre + 0.05)
}

const css = readFileSync("app/globals.css", "utf8")
// Première règle `.fm { … }` = thème clair, seconde = thème sombre.
const themes = [...css.matchAll(/\.fm \{([^}]*)\}/g)].map((m) =>
  Object.fromEntries([...m[1].matchAll(/--fm-([a-z]+): (#[0-9a-f]{6})/gi)].map((v) => [v[1], v[2]])),
)

describe("L175 — texte bleu lisible (4,5:1 au minimum)", () => {
  it("les deux thèmes sont trouvés", () => {
    expect(themes).toHaveLength(2)
  })
  it.each([0, 1])("thème %i : bleu sur le fond et sur les cartes", (i) => {
    const { blue, bg, card } = themes[i]
    expect(contraste(blue, bg)).toBeGreaterThanOrEqual(4.5)
    expect(contraste(blue, card)).toBeGreaterThanOrEqual(4.5)
  })
})
