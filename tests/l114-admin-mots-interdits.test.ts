import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

const FORBIDDEN = /\b(slugs?|tenants?|leads?|checkout|webhooks?|feedbacks?|dashboard|onboarding)\b/i

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".tsx") || (p.startsWith("app/admin") && n === "actions.ts") ? [p] : []
  })
}

// Textes visibles : contenu JSX entre > et <, attributs textuels, chaînes d'un ternaire JSX.
// Pas les identifiants, noms de champs, URL ni commentaires.
function visibleTexts(src: string): string[] {
  const out: string[] = []
  const attr = /\b(?:label|placeholder|title|aria-label|description|alt)=(?:"([^"]*)"|\{"([^"]*)"\})/g
  for (const m of src.matchAll(attr)) out.push(m[1] ?? m[2])
  const jsx = />([^<>{}]*[A-Za-zÀ-ÿ][^<>{}]*)</g
  // Ignore les faux positifs de génériques TS (`useState<string | null>(null) // …`).
  for (const m of src.matchAll(jsx)) if (!/\/\/|=>|\)\s*\n|\bfunction\b/.test(m[1])) out.push(m[1])
  const expr = /\{[^{}]*?\?\s*"([^"]+)"\s*:\s*"([^"]+)"[^{}]*\}/g
  for (const m of src.matchAll(expr)) out.push(m[1], m[2])
  // Messages des server actions : 2e argument de toResult(...) et error: "...".
  for (const m of src.matchAll(/toResult\([^,()]+,\s*"([^"]+)"/g)) out.push(m[1])
  for (const m of src.matchAll(/\berror:\s*"([^"]+)"/g)) out.push(m[1])
  return out
}

describe("L114 — pas de mots techniques dans l'admin", () => {
  const files = [...walk("app/admin"), ...walk("components/admin")]
  it("parcourt des fichiers", () => expect(files.length).toBeGreaterThan(10))
  it("aucun mot interdit dans les textes visibles", () => {
    const bad: string[] = []
    for (const f of files) {
      for (const t of visibleTexts(readFileSync(f, "utf8"))) {
        if (FORBIDDEN.test(t)) bad.push(`${f}: ${t.trim()}`)
      }
    }
    expect(bad).toEqual([])
  })
})
