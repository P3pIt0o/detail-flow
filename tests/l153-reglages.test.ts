import type { ReactElement, ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

/** L153 — l'écran d'accord montre la réduction et le message de la relance au rythme AVANT l'envoi. */
const h = vi.hoisted(() => ({ discount: 0, price: 8900, gap: null as unknown }))

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ notFound: () => {}, useRouter: () => ({}) }))
vi.mock("next/link", () => ({ default: () => null }))
vi.mock("@/lib/admin", () => ({ requireCompanyMember: async () => ({ tenant: { id: 1 }, isSuperAdmin: false }) }))
vi.mock("@/lib/admin/nav", () => ({ showFlow: () => true }))
vi.mock("@/lib/automations/store", () => ({ AUTOMATIONS_FEATURE: "automations" }))
vi.mock("@/lib/flow/automation/store", () => ({
  flowSchemaReady: async () => true,
  getFlowCompany: async () => ({ name: "Atelier", timezone: "Europe/Paris", city: null }),
  listServiceFollowups: async () => [{ id: 3, name: "Lavage complet", months: null, priceCents: h.price }],
}))
vi.mock("@/lib/flow/agent/settings-store", () => ({ agentSchemaReady: async () => true, agentGate: async () => ({ chosen: {} }) }))
vi.mock("@/lib/flow/agent/outreach", () => ({ listOutreach: async () => [] }))
vi.mock("@/lib/flow/agent/examples", () => ({ automationExamples: () => ({ followups: { text: "Relance d'entretien" } }) }))
vi.mock("@/lib/flow/agent/pack", () => ({ getAgentPack: () => ({ rows: new Proxy({}, { get: () => ({ label: "", sentence: "", knobLabel: "", knobOption: String }) }) }) }))
vi.mock("@/lib/flow/agent/service", () => ({
  currentPlan: async () => null,
  recentFollowups: async () => [],
  loadSettings: async () => ({
    paused: false,
    rhythmAuto: false,
    modes: { prospecting: "off", followups: "auto", weather: "ask", reviews: "ask", instagram: "off", plan: "ask" },
    knobs: { perDay: 5, idleMonths: 3, slots: 2, postDay: 1, planHour: 8, rhythmPerWeek: 20 },
  }),
}))
vi.mock("@/lib/notifications/settings-store", () => ({ getLotDSettings: async () => ({ reviewRequestOffsetHours: 24 }) }))
vi.mock("@/components/flow/agent-settings", () => ({ AgentSettingsScreen: () => null }))
vi.mock("@/components/flow/daily-brief", () => ({ GapCard: () => null }))
vi.mock("@/components/flow/tips-setting", () => ({ TipsSetting: () => null }))
vi.mock("@/lib/flow/gaps/run", () => ({ getGapView: async () => h.gap }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async (_id: number, feature: string) => feature === "flow" && h.gap !== null }))
vi.mock("@/lib/flow/engine/store", () => ({ loadEngineJournal: async () => [] }))
vi.mock("@/lib/flow/engine/rhythm", () => ({ configuredRhythmCents: async () => h.discount }))
vi.mock("@/lib/flow/conso-store", () => ({ isConsoEnabled: async () => false }))
vi.mock("@/lib/flow/store", () => ({ PRODUCTS_FEATURE: "products" }))
vi.mock("@/lib/flow/tips/service", () => ({ tipsSetting: async () => ({ ready: false }) }))

import Page from "@/app/admin/(dashboard)/flow/reglages/page"

type Row = { key: string; limits?: string; example: { text: string } }
const followups = async () => {
  const root = (await Page()) as ReactElement<{ children: ReactNode[] }>
  const screen = root.props.children[1] as ReactElement<{ rows: Row[] }>
  const row = screen.props.rows.find((r) => r.key === "followups")!
  return { limits: row.limits, text: row.example.text.split("Relance au rythme du client :")[1] }
}

describe("L153 — réglages : la relance au rythme avant l'accord", () => {
  beforeEach(() => {
    h.discount = 0
    h.price = 8900
    h.gap = null
  })
  it("jours creux sans proposition : message et réduction visibles avant de choisir", async () => {
    h.gap = { settings: { mode: "off", maxCents: 1000, perWeek: 2 }, proposal: null }
    const root = (await Page()) as ReactElement<{ children: ReactNode[] }>
    const screen = root.props.children[1] as ReactElement<{ rows: Row[] }>
    const row = screen.props.rows.find((r) => r.key === "gaps")!
    expect(row.limits).toContain("réduction de 10 €")
    expect(row.example.text).toContain("79 € au lieu de 89 €")
  })
  it("réduction enregistrée : montant sur la ligne et prix dans le message", async () => {
    h.discount = 1000
    const { limits, text } = await followups()
    expect(limits).toContain("réduction de jours creux de 10 €")
    expect(text).toContain("79 € au lieu de 89 €")
  })
  it("sans réduction : message sans prix", async () => {
    const { limits, text } = await followups()
    expect(limits).not.toContain("réduction")
    expect(text).not.toContain("€")
  })
  it("réduction au moins égale au prix : rien à 0 €", async () => {
    h.discount = 1000
    h.price = 1000
    expect((await followups()).text).not.toContain("€")
  })
})
