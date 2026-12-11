import type { ReactElement, ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

/** L153 — l'écran d'accord montre la réduction et le message de la relance au rythme AVANT l'envoi. */
const h = vi.hoisted(() => ({ discount: 0, price: 8900, gap: null as unknown, mode: "auto", auto: false, cents: 0, rule: false }))

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ notFound: () => {}, useRouter: () => ({}) }))
vi.mock("next/link", () => ({ default: () => null }))
vi.mock("@/lib/admin", () => ({ requireCompanyMember: async () => ({ tenant: { id: 1 }, isSuperAdmin: false, role: "ADMIN" }) }))
vi.mock("@/lib/admin/nav", () => ({ showFlow: () => true }))
vi.mock("@/lib/automations/store", () => ({
  automationSchemaReady: async () => true,
  getRules: async () => (h.rule ? [{ type: "maintenance", enabled: true, delay: null, body: null }] : []),
}))
vi.mock("@/lib/flow/automation/store", () => ({
  flowSchemaReady: async () => true,
  getFlowCompany: async () => ({ name: "Atelier", timezone: "Europe/Paris", city: null }),
  getFlowSettings: async () => ({}),
  getFollowupOverrides: async () => new Map(),
  getOfferedSmsLeft: async () => 0,
  listServiceFollowups: async () => [{ id: 3, name: "Lavage complet", months: null, priceCents: h.price }],
}))
vi.mock("@/lib/flow/automation/previews", () => ({ buildClientPreviews: () => null, buildCheckinPreview: () => null }))
vi.mock("@/lib/flow/agent/settings-store", () => ({ agentSchemaReady: async () => true }))
vi.mock("@/lib/flow/agent/outreach", () => ({ listOutreach: async () => [] }))
vi.mock("@/lib/flow/agent/examples", () => ({ automationExamples: () => ({ followups: { text: "Relance d'entretien" } }) }))
vi.mock("@/lib/flow/agent/pack", () => ({ getAgentPack: () => ({ rows: new Proxy({}, { get: () => ({ label: "", sentence: "", knobLabel: "", knobOption: String }) }) }) }))
vi.mock("@/lib/flow/agent/service", () => ({
  currentPlan: async () => null,
  recentFollowups: async () => [],
  loadSettings: async () => ({
    paused: false,
    rhythmAuto: h.auto,
    rhythmCents: h.cents,
    modes: { prospecting: "off", followups: h.mode, weather: "ask", reviews: "ask", instagram: "off", plan: "ask" },
    knobs: { perDay: 5, idleMonths: 3, slots: 2, postDay: 1, planHour: 8, rhythmPerWeek: 20 },
  }),
}))
vi.mock("@/lib/notifications/settings-store", () => ({ getLotDSettings: async () => ({ reviewRequestOffsetHours: 24 }) }))
vi.mock("@/components/admin/automations/automations-screen", () => ({ AutomationsScreen: () => null }))
vi.mock("@/components/flow/automation-settings", () => ({ AutomationSettings: () => null }))
vi.mock("@/components/flow/call-settings", () => ({ FlowCallSettings: () => null }))
vi.mock("@/components/flow/daily-brief", () => ({ GapCard: () => null, DailySettingsRow: () => null }))
vi.mock("@/components/flow/flow-page-view", () => ({ FlowPageView: () => null }))
vi.mock("@/components/flow/flow-tabs", () => ({ FlowTabs: () => null }))
vi.mock("@/components/flow/tips-setting", () => ({ TipsSetting: () => null }))
vi.mock("@/components/flow/settings-view", () => ({ SettingsLines: function SettingsLines() { return null }, SentLists: () => null, ServiceDelays: () => null, SettingsLink: () => null, WeeklyGoalSetting: () => null }))
vi.mock("@/lib/flow/gaps/run", () => ({ getGapView: async () => h.gap }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async (_id: number, feature: string) => feature === "flow" || feature === "automations" }))
vi.mock("@/lib/flow/engine/rhythm", () => ({ configuredRhythmCents: async () => h.discount }))
vi.mock("@/lib/flow/store", () => ({ PRODUCTS_FEATURE: "products" }))
vi.mock("@/lib/flow/lines-store", async () => {
  const { lineStates } = await import("@/lib/flow/lines")
  return {
    loadLines: async () => ({
      lines: lineStates({
        flow: { weatherEnabled: true, followupsEnabled: true, followupsAutoSend: h.mode === "auto" },
        rules: { maintenance: h.rule },
        automationsAllowed: true,
        stored: {},
        review: { setting: false, autoAnswer: false, dailyPermission: false },
        stockOn: false,
        prospectingAllowed: false,
        prospectingSoon: true,
      }),
      preset: null,
      custom: [],
      paused: false,
    }),
  }
})
vi.mock("@/lib/flow/calls-store", () => ({ flowSchemaReady: async () => false }))
vi.mock("@/lib/flow/voice", () => ({ getVoiceProvider: () => null }))
vi.mock("@/lib/flow/server", () => ({ getFlowProfile: async () => null }))
vi.mock("@/lib/flow/daily/service", () => ({ loadDailyView: async () => null }))
vi.mock("@/lib/flow/tips/service", () => ({ tipsSetting: async () => ({ ready: false }) }))

import Page from "@/app/admin/(dashboard)/flow/reglages/page"

type Extra = { limits?: string; confirm?: string | null; example?: { text: string }; below?: { limits: string; knob: { value: number } } }

const extras = async () => {
  const root = (await Page({ searchParams: Promise.resolve({}) })) as ReactElement<{ children: ReactNode[] }>
  const screen = (root.props.children as ReactElement<{ extras?: Record<string, Extra> }>[]).find((c) => c?.props?.extras)!
  return screen.props.extras!
}
const followups = async () => {
  const row = (await extras()).followups
  return { ...row, text: row.example!.text.split("Relance au rythme du client :")[1] }
}

describe("L153 — réglages : la relance au rythme avant l'accord", () => {
  beforeEach(() => {
    Object.assign(h, { discount: 0, price: 8900, gap: null, mode: "auto", auto: false, cents: 0, rule: false })
  })
  it("jours creux sans proposition : message et réduction visibles avant de choisir", async () => {
    h.gap = { settings: { mode: "off", maxCents: 1000, perWeek: 2 }, proposal: null }
    const row = (await extras()).gaps
    expect(row.limits).toContain("réduction de 10 €")
    expect(row.example!.text).toContain("79 € au lieu de 89 €")
  })
  it("réduction enregistrée : montant sur la ligne et prix dans le message", async () => {
    h.discount = 1000
    const { below, confirm, text } = await followups()
    expect(below!.limits).toContain("réduction de jours creux de 10 €")
    expect(confirm).toContain("10 €")
    expect(text).toContain("79 € au lieu de 89 €")
  })
  it("sans réduction : message sans prix", async () => {
    const { below, text } = await followups()
    expect(below!.limits).not.toContain("réduction")
    expect(below!.knob.value).toBe(20)
    expect(text).not.toContain("€")
  })
  it("réduction au moins égale au prix : rien à 0 €", async () => {
    h.discount = 1000
    h.price = 1000
    expect((await followups()).text).not.toContain("€")
  })
  it("accord demandé : jamais donné, ou réduction augmentée ; rien à demander sinon", async () => {
    expect((await followups()).confirm).toContain("attend votre accord")
    h.auto = true
    expect((await followups()).confirm).toBeNull()
    h.discount = 1000
    expect((await followups()).confirm).toContain("attend votre accord")
    h.cents = 1000
    expect((await followups()).confirm).toBeNull()
  })
  it("ligne « Me demande » ou relance d'entretien L91 active : pas de bouton « Autoriser »", async () => {
    h.mode = "ask"
    expect((await followups()).confirm).toBeNull()
    h.mode = "auto"
    h.rule = true
    const row = await followups()
    expect(row.confirm).toBeNull()
    expect(row.below!.limits).toContain("remplace la relance au rythme")
  })
  it("limites aussi sur les avis et la pluie", async () => {
    const all = await extras()
    expect(all.reviews.limits).toBe("1 par client tous les 90 jours · 9 h - 19 h")
    expect(all.weather.limits).toBe("1 message par rendez-vous · 9 h - 19 h")
  })
})
