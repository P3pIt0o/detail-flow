import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { ALL_IN_PLAN, LEGACY_COMMERCIAL_PLANS } from "@/lib/pricing/plans"
import { FEATURE_REGISTRY, PLAN_MATRIX } from "@/lib/licensing/registry"
import { getLandingFaq } from "@/components/marketing/v4/faq-data"

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8")
const LABEL = FEATURE_REGISTRY.automations.label

describe("L91 — droit et offres", () => {
  it("le droit existant `automations` n'est ni dupliqué ni modifié : BUSINESS, ENTERPRISE et PRO (offre unique)", () => {
    expect(PLAN_MATRIX.BUSINESS.features.automations).toBe(true)
    expect(PLAN_MATRIX.ENTERPRISE.features.automations).toBe(true)
    expect(PLAN_MATRIX.PRO.features.automations).toBe(true)
    expect(PLAN_MATRIX.FREE.features.automations).toBe(false)
    expect(Object.keys(FEATURE_REGISTRY)).not.toContain("advanced_automations")
  })

  it("« Automatisations avancées » est incluse pour Performance et absente de « Prochainement »", () => {
    const perf = LEGACY_COMMERCIAL_PLANS.find((p) => p.id === "ultime")!
    expect(perf.includedFeatures).toContain("automations")
    expect(LABEL).toBe("Automatisations avancées")
    expect(perf.upcomingFeatures).not.toContain(LABEL)
    expect(perf.upcomingFeatures).toEqual(["Domaine personnalisé"])
  })

  it("offre unique : ligne ajoutée aux points forts, inclus ; campagnes pub livrées (L100)", () => {
    expect(ALL_IN_PLAN.highlights).toContain("Automatisations avancées : rappels, relances et remerciements")
    expect(ALL_IN_PLAN.includedFeatures).toContain("automations")
    expect(ALL_IN_PLAN.highlights).toContain("Campagnes pub")
    expect(ALL_IN_PLAN.upcomingFeatures).not.toContain("Campagnes pub")
    expect(ALL_IN_PLAN.upcomingFeatures).not.toContain(LABEL)
  })

  it("aucun prix, quota ni commission modifié", () => {
    const perf = LEGACY_COMMERCIAL_PLANS.find((p) => p.id === "ultime")!
    expect(perf.monthlyPriceCents).toBe(3490)
    expect(ALL_IN_PLAN.monthlyPriceCents).toBeGreaterThan(0)
  })

  it("FAQ : cohérente, plus « aucune offre » pour les automatisations avancées", () => {
    // Le texte d'avant L112 (retour en arrière) n'est affiché que hors offre unique : on lit sa source.
    const faq = read("components/marketing/v4/faq-data.ts")
    expect(faq).toContain("automatisations avancées (rappels d'entretien, relances de devis et de clients, remerciements) et les campagnes pub sont incluses dans l'offre ${performance.name}")
    expect(faq).not.toMatch(/Automatisations avancées, Marketing avancé/)
    expect(faq).toContain("Le domaine personnalisé est en préparation")
    // Offre unique (affichée) : la FAQ ne promet rien de faux sur les automatisations.
    const live = getLandingFaq(new Date("2026-12-01T12:00:00Z")).map((f) => f.a).join(" ")
    expect(live).not.toMatch(/Automatisations avancées[^.]*ne sont incluses dans aucune/)
  })
})

describe("L91 — pas de doublon avec Flow, cron existant", () => {
  const flow = read("lib/flow/automation/run.ts")
  it("quand l'interrupteur L91 (entretien / inactif) est actif, Flow ne prépare plus la relance du même type", () => {
    expect(flow).toContain("replacedByAdvanced(c.id, \"maintenance\")")
    expect(flow).toContain("replacedByAdvanced(c.id, \"inactive\")")
    expect(flow).toMatch(/skipMaintenance \? \[\]/)
    // Le droit est revérifié : un plan rétrogradé rend la main à Flow.
    expect(flow).toMatch(/canUseFeature\(companyId, AUTOMATIONS_FEATURE\)/)
  })

  it("la passe L91 est branchée sur le cron existant, isolée, sans nouveau cron ni nouvelle variable", () => {
    const cron = read("app/api/cron/notifications/route.ts")
    expect(cron).toContain("runAdvancedAutomations(now, realAutomationDeps())")
    expect(cron).toContain("export const maxDuration = 300") // L90 a porté la durée à 300 s (passe des campagnes)
    const vercel = JSON.parse(read("vercel.json")) as { crons: Array<{ path: string }> }
    expect(vercel.crons.filter((c) => c.path.includes("automation"))).toHaveLength(0)
  })

  it("l'interrupteur global NOTIFICATIONS_ENABLED est respecté et le schéma absent = rien", () => {
    const store = read("lib/automations/store.ts")
    expect(store).toContain("notificationsRuntimeEnabled()")
    const run = read("lib/automations/run.ts")
    expect(run.indexOf("deps.enabled()")).toBeLessThan(run.indexOf("deps.schemaReady()"))
  })
})

describe("L91 — migration additive et idempotente", () => {
  const sql = read("scripts/l91-automatisations-migration.sql").replace(/^--.*$/gm, "")
  it("IF NOT EXISTS partout, aucun DROP / RENAME / ALTER de type", () => {
    expect(sql).not.toMatch(/\bDROP\b|\bRENAME\b|ALTER\s+COLUMN|\bTYPE\b\s+\w+\s+USING/i)
    const creates = sql.match(/CREATE (UNIQUE )?(TABLE|INDEX)/g) ?? []
    const safe = sql.match(/CREATE (UNIQUE )?(TABLE|INDEX) IF NOT EXISTS/g) ?? []
    expect(creates.length).toBe(safe.length)
    expect(sql).toContain('"automation_rules_company_type_idx"')
    expect(sql).toContain('"automation_sends_company_event_idx"')
  })
})
