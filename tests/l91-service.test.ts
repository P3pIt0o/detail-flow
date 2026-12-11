import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const m = vi.hoisted(() => ({
  allowed: new Set<number>(),
  ready: true,
  saved: [] as Array<{ companyId: number; type: string; value: unknown }>,
  rules: [] as Array<{ type: string; enabled: boolean; delay: number | null; body: string | null }>,
  followups: [] as Array<[number, number, number | null]>,
  services: new Map<number, number>(), // serviceId → companyId
  member: vi.fn(),
}))

vi.mock("@/lib/licensing/enforce", () => ({
  canUseFeature: async (id: number, key: string) => key === "automations" && m.allowed.has(id),
  FEATURE_LOCKED_MESSAGE: "Cette fonctionnalité n'est pas incluse dans votre formule.",
}))
vi.mock("@/lib/automations/store", () => ({
  AUTOMATIONS_FEATURE: "automations",
  automationSchemaReady: async () => m.ready,
  getRules: async () => m.rules,
  saveRule: async (companyId: number, type: string, value: unknown) => void m.saved.push({ companyId, type, value }),
}))
vi.mock("@/lib/flow/automation/store", () => ({
  isValidFollowupMonths: (v: unknown) => v === null || [1, 2, 3, 4, 6, 9, 12].includes(v as number),
  saveServiceFollowup: async (companyId: number, serviceId: number, months: number | null) => {
    if (m.services.get(serviceId) !== companyId) return { ok: false }
    m.followups.push([companyId, serviceId, months])
    return { ok: true }
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/admin", () => ({ requireCompanyMember: m.member }))

import { resetAutomationBody, saveAutomationRule, saveMaintenanceDelay } from "@/lib/automations/service"
import { resetAutomationBodyAction, saveAutomationRuleAction, saveMaintenanceDelayAction } from "@/app/admin/(dashboard)/flow/relances/actions"

beforeEach(() => {
  m.allowed = new Set([1])
  m.ready = true
  m.saved.length = 0
  m.rules = []
  m.followups.length = 0
  m.services = new Map([[10, 1], [20, 2]])
  m.member.mockReset()
  m.member.mockResolvedValue({ tenant: { id: 1 } })
})

describe("L91 — droit contrôlé côté serveur", () => {
  it("refusé sans le droit `automations` (FREE / ESSENTIAL) : rien n'est écrit", async () => {
    m.allowed.clear()
    expect(await saveAutomationRule(1, { type: "quote", enabled: true })).toMatchObject({ ok: false })
    expect(await resetAutomationBody(1, "quote")).toMatchObject({ ok: false })
    expect(await saveMaintenanceDelay(1, 10, 6)).toMatchObject({ ok: false })
    expect(m.saved).toHaveLength(0)
    expect(m.followups).toHaveLength(0)
  })

  it("accordé avec le droit ; migration absente : « Bientôt disponible », rien d'écrit", async () => {
    expect(await saveAutomationRule(1, { type: "quote", enabled: true, delay: 5, body: "Bonjour {prenom}" })).toEqual({ ok: true })
    expect(m.saved).toEqual([{ companyId: 1, type: "quote", value: { enabled: true, delay: 5, body: "Bonjour {prenom}" } }])
    m.ready = false
    expect(await saveAutomationRule(1, { type: "quote", enabled: true })).toEqual({ ok: false, error: "Bientôt disponible." })
  })

  it("plan rétrogradé : peut COUPER une règle, jamais l'activer", async () => {
    m.allowed.clear()
    expect(await saveAutomationRule(1, { type: "quote", enabled: false })).toEqual({ ok: true })
    expect(m.saved).toHaveLength(1)
    expect((await saveAutomationRule(1, { type: "quote", enabled: true })).ok).toBe(false)
    expect(m.saved).toHaveLength(1)
  })

  it("valeurs invalides refusées : type, interrupteur, délai, texte trop long", async () => {
    for (const bad of [
      { type: "autre", enabled: true },
      { type: "quote", enabled: "oui" },
      { type: "quote", enabled: true, delay: 4 },
      { type: "thanks", enabled: true, delay: 3 },
      { type: "quote", enabled: true, body: "x".repeat(501) },
      { type: "quote", enabled: true, body: { html: "<b>" } },
    ]) {
      expect((await saveAutomationRule(1, bad)).ok).toBe(false)
    }
    expect(m.saved).toHaveLength(0)
  })

  it("« Rétablir le texte d'origine » efface le texte et garde l'interrupteur et le délai", async () => {
    m.rules = [{ type: "quote", enabled: true, delay: 7, body: "Mon texte" }]
    expect(await resetAutomationBody(1, "quote")).toEqual({ ok: true })
    expect(m.saved[0].value).toEqual({ enabled: true, delay: 7, body: null })
  })
})

describe("L91 — entretien : prestation d'une autre entreprise refusée", () => {
  it("la prestation 20 appartient à l'entreprise 2 : refusée pour l'entreprise 1", async () => {
    expect((await saveMaintenanceDelay(1, 20, 6)).ok).toBe(false)
    expect(m.followups).toHaveLength(0)
    expect(await saveMaintenanceDelay(1, 10, 6)).toEqual({ ok: true })
    expect(m.followups).toEqual([[1, 10, 6]])
  })

  it("délai hors choix (5 mois) ou identifiant non numérique : refusé", async () => {
    expect((await saveMaintenanceDelay(1, 10, 5)).ok).toBe(false)
    expect((await saveMaintenanceDelay(1, "10", 6)).ok).toBe(false)
    expect((await saveMaintenanceDelay(1, -1, 6)).ok).toBe(false)
  })
})

describe("L91 — actions : entreprise de la session uniquement", () => {
  it("l'entreprise vient de requireCompanyMember (gérants seulement), jamais de l'entrée", async () => {
    await saveAutomationRuleAction({ type: "quote", enabled: true, companyId: 2 } as never)
    expect(m.member).toHaveBeenCalledWith(["OWNER", "ADMIN"])
    expect(m.saved.map((s) => s.companyId)).toEqual([1])
    await resetAutomationBodyAction("quote")
    await saveMaintenanceDelayAction(10, 6)
    expect(m.saved.every((s) => s.companyId === 1)).toBe(true)
  })

  it("un employé (rôle non gérant) est refusé : rien n'est écrit", async () => {
    m.member.mockRejectedValue(new Error("NEXT_NOT_FOUND"))
    await expect(saveAutomationRuleAction({ type: "quote", enabled: true })).rejects.toThrow()
    await expect(resetAutomationBodyAction("quote")).rejects.toThrow()
    await expect(saveMaintenanceDelayAction(10, 6)).rejects.toThrow()
    expect(m.saved).toHaveLength(0)
  })

  it("aucun paramètre companyId dans les actions ni dans la page (source)", () => {
    const src = readFileSync(join(process.cwd(), "app/admin/(dashboard)/flow/relances/actions.ts"), "utf8")
    expect(src).toContain("requireCompanyMember(MANAGERS)")
    expect(src).not.toMatch(/formData|searchParams|request\.json|cookies\(/)
    // L156 : l'ancienne adresse redirige ; l'écran des réglages garde les mêmes contrôles.
    const page = readFileSync(join(process.cwd(), "app/admin/(dashboard)/flow/relances/page.tsx"), "utf8")
    expect(page).toContain("requireCompanyMember(MANAGERS)")
    expect(page).toContain("/admin/flow/reglages")
    const settings = readFileSync(join(process.cwd(), "app/admin/(dashboard)/flow/reglages/page.tsx"), "utf8")
    expect(settings).toContain("requireCompanyMember(MANAGERS)")
    expect(settings).toContain('canUseFeature(companyId, "flow")')
    const store = readFileSync(join(process.cwd(), "lib/flow/lines-store.ts"), "utf8")
    expect(store).toContain("canUseFeature(companyId, AUTOMATIONS_FEATURE)")
  })
})

describe("L91 — journal par client et passe : filtre companyId (source)", () => {
  const store = readFileSync(join(process.cwd(), "lib/automations/store.ts"), "utf8")
  it("toute requête du journal et des envois est filtrée par companyId", () => {
    const queries = store.split("db.execute(sql`").slice(1)
    expect(queries.length).toBeGreaterThan(10)
    for (const q of queries) {
      const body = q.split("`)")[0]
      // Seules exceptions : lecture du schéma, nettoyage global des envois coupés, liste des entreprises (jointure sur c.id).
      if (/information_schema|status = 'sending' AND updated_at <|FROM companies c/.test(body)) continue
      expect(body, body.slice(0, 80)).toMatch(/("companyId" = \$\{(companyId|row\.companyId)\}|VALUES \(\$\{companyId\})/)
    }
  })

  it("la fiche client appelle le journal avec l'entreprise de la session", () => {
    const page = readFileSync(join(process.cwd(), "app/admin/(dashboard)/clients/[id]/page.tsx"), "utf8")
    expect(page).toContain("companyId={tenant.id}")
  })
})
