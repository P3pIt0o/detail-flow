import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

/** L147 — contrôle de source : chaque requête des missions et résultats est filtrée par entreprise. */
const read = (p: string) => readFileSync(p, "utf8")

describe("L147 — isolation des entreprises (source)", () => {
  const src = read("lib/flow/agent/results.ts")
  const statements = src.match(/db\s*\.?\s*execute\(sql`[\s\S]*?`\)/g) ?? []

  it("toutes les requêtes du chargeur filtrent par companyId", () => {
    expect(statements.length).toBeGreaterThanOrEqual(3)
    for (const s of statements) expect(s).toContain('"companyId" = ${companyId}')
    expect((src.match(/count\(sql`[\s\S]*?`\)/g) ?? []).every((s) => s.includes('"companyId" = ${companyId}'))).toBe(true)
  })

  it("les jointures de prospection sont aussi filtrées", () => {
    expect(src).toMatch(/LEFT JOIN flow_outreach o1 ON[^\n]*"companyId" = \$\{companyId\}/)
    expect(src).toMatch(/LEFT JOIN flow_outreach o2 ON[^\n]*"companyId" = \$\{companyId\}/)
  })

  it("l'action ne lit jamais l'entreprise dans le navigateur ; la mise à jour de la réponse est filtrée", () => {
    const action = read("app/admin/(dashboard)/flow/plan-actions.ts")
    const fn = action.slice(action.indexOf("export async function answerOutreachAction"), action.indexOf("export async function markOutcomeAction"))
    expect(fn).not.toContain("formData")
    expect(fn).toContain("managed(async (companyId)")
    const outreach = read("lib/flow/agent/outreach.ts")
    const mark = outreach.slice(outreach.indexOf("export async function markAnswer"), outreach.indexOf("/** Rendez-vous et clients notés"))
    for (const s of mark.match(/db\.execute\(sql`[\s\S]*?`\)/g) ?? []) expect(s).toContain('"companyId" = ${companyId}')
  })

  it("passProspect filtre par entreprise et ne touche que les prospects « Nouveau » de Flow", () => {
    const outreach = read("lib/flow/agent/outreach.ts")
    const fn = outreach.slice(outreach.indexOf("export async function passProspect"), outreach.indexOf("/** Rendez-vous et clients notés"))
    expect(fn).toContain('"companyId" = ${companyId}')
    expect(fn).toContain("status = 'NEW'")
    const action = read("app/admin/(dashboard)/flow/plan-actions.ts")
    expect(action.slice(action.indexOf("export async function passProspectAction"), action.indexOf("export async function markOutcomeAction"))).toContain("managed(async (companyId)")
  })

  it("la migration est additive et idempotente", () => {
    const m = read("scripts/flow-missions-migration.sql").replace(/^--.*$/gm, "")
    expect(m).toContain('ADD COLUMN IF NOT EXISTS "answer"')
    expect(m).not.toMatch(/\b(DROP|RENAME)\b/i)
  })
})
