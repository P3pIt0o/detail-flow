import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const read = (p: string) => readFileSync(p, "utf8")
const motion = read("components/formation/motion.css").replace(/\/\*[\s\S]*?\*\//g, "")
const globals = read("app/globals.css")

/** Retire les blocs `@media (prefers-reduced-motion: no-preference) { … }` (accolades équilibrées). */
function withoutMotionBlocks(css: string): string {
  let out = css
  const open = "@media (prefers-reduced-motion: no-preference) {"
  for (let at = out.indexOf(open); at >= 0; at = out.indexOf(open)) {
    let depth = 1
    let i = at + open.length
    for (; depth > 0; i++) depth += out[i] === "{" ? 1 : out[i] === "}" ? -1 : 0
    out = out.slice(0, at) + out.slice(i)
  }
  return out
}

describe("L179 — animations : un seul fichier, rien si mouvement réduit", () => {
  it("toute animation / transition est sous no-preference", () => {
    expect(motion).toMatch(/prefers-reduced-motion: no-preference/)
    expect(withoutMotionBlocks(motion)).not.toMatch(/(^|[\s;{])(animation|transition)(-[a-z]+)?\s*:/)
  })
  it("durées entre 150 et 400 ms", () => {
    const decls = [...motion.matchAll(/(?:^|[\s;{])(?:animation|transition)\s*:\s*([^;}]+)/g)].flatMap((m) => m[1].split(/,(?![^(]*\))/))
    expect(decls.length).toBeGreaterThan(5)
    for (const d of decls) {
      const ms = Number(d.match(/(\d+)ms/)?.[1])
      expect(ms, d).toBeGreaterThanOrEqual(150)
      expect(ms, d).toBeLessThanOrEqual(400)
    }
  })
  it("aucune animation dans les règles .fm de globals.css", () => {
    const rules = globals.split("\n").filter((l) => /\.fm\b|\.fm-|@keyframes fm-/.test(l))
    expect(rules.join("\n")).not.toMatch(/animation|transition|@keyframes/)
  })
  it("le montant ne défile pas si mouvement réduit, et le lecteur d'écran n'entend que le résultat", () => {
    const src = read("components/formation/count-up.tsx")
    expect(src).toMatch(/matchMedia\("\(prefers-reduced-motion: reduce\)"\)/)
    expect(src).toMatch(/sr-only/)
    expect(src).toMatch(/aria-hidden/)
  })
})

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const full = (h: string) => (h.length === 4 ? `#${[...h.slice(1)].map((c) => c + c).join("")}` : h)

describe("L179 — contraste ≥ 4,5:1 dans les deux thèmes", () => {
  const themes = [...globals.matchAll(/\.fm \{ (--fm-bg:[^}]+)\}/g)].map((m) =>
    Object.fromEntries([...m[1].matchAll(/--fm-([a-z]+): (#[0-9a-f]+)/g)].map((v) => [v[1], v[2]])),
  )
  it("couleurs .fm : texte, secondaire, bleu, vert, rouge sur le fond et sur les cartes", () => {
    expect(themes).toHaveLength(2)
    for (const t of themes) {
      for (const fg of ["ink", "muted", "blue", "ok", "danger"]) {
        for (const bg of ["bg", "card"]) expect(ratio(t[fg], t[bg]), `${t[fg]} sur ${t[bg]}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
  it("bouton principal", () => {
    const btn = globals.match(/\.fm-btn \{[^}]*background: (#[0-9a-f]+); color: (#[0-9a-f]+)/)!
    expect(ratio(full(btn[1]), full(btn[2]))).toBeGreaterThanOrEqual(4.5)
  })
})
