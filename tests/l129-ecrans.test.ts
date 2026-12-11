import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * L129 — contrôles de source : aucun nom de fournisseur à l'écran, aucun mot
 * métier dans la logique de Flow (pack seulement), rôles et droits côté serveur,
 * variables documentées, migration additive.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
const files = (dir: string) => readdirSync(join(process.cwd(), dir)).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}/${f}`)

const SCREENS = [
  "components/flow/daily-brief.tsx",
  "components/flow/daily-activate.tsx",
  "components/flow/memory-view.tsx",
  "components/flow/practices-view.tsx",
  "components/flow/debrief-card.tsx",
  "lib/flow/packs/detailing/daily.ts",
]
const LOGIC = [...files("lib/flow/memory"), ...files("lib/flow/daily"), ...files("lib/flow/ai"), ...files("lib/flow/debrief")]

describe("L129 — écrans", () => {
  it("aucune mention d'un fournisseur d'IA ou d'un modèle dans ce que voit le pro", () => {
    for (const f of SCREENS) expect(read(f), f).not.toMatch(/anthropic|claude|openai|chatgpt|gpt-|haiku/i)
  })

  it("aucun mot du métier dans la logique de Flow (tout est dans le pack)", () => {
    for (const f of LOGIC) expect(read(f), f).not.toMatch(/voiture|véhicule|vehicule|detailing|detailer|jantes|lavage|DetailFlow/i)
    for (const f of SCREENS.slice(0, 5)) expect(read(f), f).not.toMatch(/voiture|véhicule|detailing|detailers?\b|jantes|lavage/i)
  })

  it("nouveaux écrans réservés OWNER / ADMIN, droit `flow` vérifié côté serveur", () => {
    for (const f of ["app/admin/(dashboard)/flow/memoire/page.tsx", "app/admin/(dashboard)/flow/bonnes-pratiques/page.tsx", "app/admin/(dashboard)/flow/point-actions.ts"]) {
      const src = read(f)
      expect(src, f).toContain('requireCompanyMember(["OWNER", "ADMIN"])')
      expect(src, f).toContain('canUseFeature(')
    }
    const debrief = read("app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions.ts")
    expect(debrief).toMatch(/saveDebriefAction[\s\S]*visitOf\(/)
    expect(debrief).toMatch(/saveDebriefAction[\s\S]*canUseFeature\(companyId, "flow"\)/)
  })

  it("le point du jour n'est jamais créé pour un super-admin en assistance", () => {
    expect(read("app/admin/(dashboard)/page.tsx")).toContain("canFlow && !isSuperAdmin")
    expect(read("app/admin/(dashboard)/flow/page.tsx")).toContain("!ctx.isSuperAdmin")
  })

  it("le cron lance la passe isolée, derrière la même garde", () => {
    const src = read("app/api/cron/notifications/route.ts")
    expect(src).toContain("runFlowDailyPass(now)")
    expect(read("lib/flow/daily/service.ts")).toMatch(/runFlowDailyPass[\s\S]*notificationsRuntimeEnabled\(\)/)
  })

  it("variables documentées, clé jamais côté navigateur", () => {
    const env = read(".env.example")
    for (const k of ["ANTHROPIC_API_KEY=", "FLOW_MODEL=", 'FLOW_MAX_DAILY_TURNS="10"']) expect(env).toContain(k)
    expect(env).not.toContain("NEXT_PUBLIC_ANTHROPIC")
    for (const f of SCREENS) expect(read(f)).not.toContain("ANTHROPIC_API_KEY")
  })

  it("migration additive et idempotente", () => {
    const sql = read("scripts/flow-memoire-migration.sql").replace(/--.*$/gm, "")
    expect(sql).not.toMatch(/\bDROP\b|\bRENAME\b|ALTER COLUMN/i)
    expect(sql.match(/CREATE TABLE IF NOT EXISTS/g)?.length).toBe(3)
    expect(sql.match(/CREATE UNIQUE INDEX IF NOT EXISTS/g)?.length).toBe(3)
  })
})
