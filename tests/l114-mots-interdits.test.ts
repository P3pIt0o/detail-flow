import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import ts from "typescript"

/**
 * L114 — aucun mot technique ni anglicisme dans les textes VISIBLES de l'admin
 * (texte JSX, chaînes affichées dans le JSX, attributs lus à l'écran ou à voix
 * haute). Les identifiants de code (`tenant`, `slug`…) ne sont pas concernés.
 */
const ROOT = join(__dirname, "..")
const DIRS = ["app/admin", "components/admin"]
const FORBIDDEN = /\b(slug|tenant|leads?|checkout|webhooks?|dashboard)\b/i
const VISIBLE_ATTRS = new Set(["placeholder", "aria-label", "title", "alt", "label"])
// Pages internes de test (décision du plan) : jamais montrées à un detailer.
const EXCLUDED = [
  "app/admin/(dashboard)/abonnement/test-subscriptions/",
  "app/admin/(dashboard)/abonnement/lifetime/test/",
]

function listTsx(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...listTsx(p))
    else if (p.endsWith(".tsx")) out.push(p)
  }
  return out
}

/** Textes visibles d'un fichier .tsx : [ligne, texte]. */
export function visibleTexts(source: string, fileName = "x.tsx"): Array<[number, string]> {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: Array<[number, string]> = []
  const push = (node: ts.Node, text: string) => {
    if (text.trim()) found.push([sf.getLineAndCharacterOfPosition(node.getStart()).line + 1, text.trim()])
  }
  const isStringish = (n: ts.Node): n is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral =>
    ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) push(node, node.text)
    if (ts.isJsxAttribute(node) && VISIBLE_ATTRS.has(node.name.getText(sf)) && node.initializer) {
      const init = node.initializer
      if (ts.isStringLiteral(init)) push(init, init.text)
      else if (ts.isJsxExpression(init) && init.expression && isStringish(init.expression))
        push(init.expression, init.expression.text)
      else if (ts.isJsxExpression(init) && init.expression && ts.isTemplateExpression(init.expression))
        push(init.expression, init.expression.getText(sf))
    }
    // {"texte"} ou {cond ? "a" : "b"} directement dans le JSX.
    if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent)) {
      const scan = (e: ts.Node) => {
        if (isStringish(e)) push(e, e.text)
        else if (ts.isTemplateExpression(e)) push(e, e.getText(sf))
        else if (ts.isConditionalExpression(e)) {
          scan(e.whenTrue)
          scan(e.whenFalse)
        } else if (ts.isBinaryExpression(e)) scan(e.right)
        else if (ts.isParenthesizedExpression(e)) scan(e.expression)
      }
      scan(node.expression)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

describe("L114 — extraction des textes visibles", () => {
  it("prend le texte JSX et les attributs lus, ignore le code", () => {
    const src = `const tenant = 1
export const A = () => <nav aria-label="Navigation dashboard" data-x={tenant}>Votre page : /?tenant={tenant}{ok ? "Lead" : "x"}</nav>`
    const words = visibleTexts(src).map(([, t]) => t)
    expect(words).toContain("Navigation dashboard")
    expect(words).toContain("Votre page : /?tenant=")
    expect(words).toContain("Lead")
    expect(words.join(" ")).not.toContain("data-x")
  })
})

describe("L114 — aucun mot technique visible dans l'admin", () => {
  it("app/admin/** et components/admin/** (hors pages internes de test)", () => {
    const hits: string[] = []
    for (const dir of DIRS) {
      for (const file of listTsx(join(ROOT, dir))) {
        const rel = relative(ROOT, file).split("\\").join("/")
        if (EXCLUDED.some((e) => rel.startsWith(e))) continue
        for (const [line, text] of visibleTexts(readFileSync(file, "utf8"), rel)) {
          if (FORBIDDEN.test(text)) hits.push(`${rel}:${line} « ${text} »`)
        }
      }
    }
    expect(hits).toEqual([])
  })

  it("messages d'erreur renvoyés par les actions de l'admin (error: / message:)", () => {
    const listActions = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) return listActions(p)
        return /actions\.ts$/.test(p) ? [p] : []
      })
    const hits: string[] = []
    for (const file of listActions(join(ROOT, "app/admin"))) {
      const rel = relative(ROOT, file).split("\\").join("/")
      if (EXCLUDED.some((e) => rel.startsWith(e))) continue
      const sf = ts.createSourceFile(rel, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true)
      const visit = (node: ts.Node) => {
        if (
          ts.isPropertyAssignment(node) &&
          /^(error|message)$/.test(node.name.getText(sf)) &&
          (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer)) &&
          FORBIDDEN.test(node.initializer.text)
        ) {
          hits.push(`${rel}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1} « ${node.initializer.text} »`)
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }
    expect(hits).toEqual([])
  })
})
