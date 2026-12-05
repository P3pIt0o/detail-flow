import { describe, expect, it } from "vitest"
import { FLOW_ACTION_KEYS } from "@/lib/flow/pack"
import { getFlowPack } from "@/lib/flow/packs"
import { buildWeekPlan, type FlowContext } from "@/lib/flow/plan"
import { FLOW_BLOCKERS, FLOW_STAGES, defaultProfile, rememberAction } from "@/lib/flow/types"

const NOW = new Date("2026-11-29T10:00:00Z")
const pack = getFlowPack()
const ctx: FlowContext = {
  businessName: "Éclat Auto",
  city: "Lyon",
  openDayCount: 5,
  serviceCount: 3,
  recentClients: ["Marc D."],
  hasPastClients: true,
  emptyDay: { date: "2026-12-01", label: "Mardi" },
  unpaidCount: 0,
  paymentsReady: true,
}

describe("L145 — « Envoyez votre lien » retirée", () => {
  it("la clé n'existe plus ni dans les clés ni dans le pack", () => {
    expect(FLOW_ACTION_KEYS as readonly string[]).not.toContain("quick_replies")
    expect(Object.keys(pack.actions)).not.toContain("quick_replies")
  })

  it("jamais dans le plan, quels que soient l'étape et le frein (dont phone_time)", () => {
    for (const stage of FLOW_STAGES) {
      for (const b of FLOW_BLOCKERS) {
        const p = { ...defaultProfile(), answeredAt: NOW.toISOString(), stage, blockers: [b] }
        const keys = buildWeekPlan(p, ctx, pack, NOW).map((a) => a.key as string)
        expect(keys).not.toContain("quick_replies")
      }
    }
  })

  it("une mémoire déjà enregistrée sous quick_replies ne la fait pas revenir", () => {
    const actions = rememberAction({}, "quick_replies", "later", NOW)
    const p = { ...defaultProfile(), answeredAt: NOW.toISOString(), blockers: ["phone_time" as const], actions }
    const plan = buildWeekPlan(p, ctx, pack, NOW)
    expect(plan.map((a) => a.key as string)).not.toContain("quick_replies")
    expect(plan.length).toBeGreaterThan(0)
  })
})
