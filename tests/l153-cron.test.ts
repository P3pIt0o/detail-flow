import { describe, expect, it, vi } from "vitest"

/** L153 — la relance au rythme se prépare après les envois, avec l'échéance, et son échec reste isolé. */
const m = vi.hoisted(() => ({ calls: [] as string[] }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: {} }))
vi.mock("@/lib/notifications/runtime", () => ({ notificationsRuntimeEnabled: () => true }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/automations/store", () => ({ AUTOMATIONS_FEATURE: "automations", isAutomationRuleEnabled: async () => false }))
vi.mock("@/lib/flow/automation/store", () => ({
  flowSchemaReady: async () => true,
  listActiveCompanies: async () => [1, 2].map((id) => ({ id, timezone: "Europe/Paris", followupsEnabled: true })),
}))
vi.mock("@/lib/flow/gaps/run", () => ({ runGapPass: async () => ({ proposed: 0, sent: 0 }) }))
vi.mock("@/lib/flow/engine/rhythm", () => ({
  rhythmDiscountCents: async () => 0,
  nextSlots: async () => null,
  prepareRhythmFollowups: async (c: { id: number }, _now: Date, deadline: number) => {
    m.calls.push(`rythme:${c.id}:${deadline}`)
    if (c.id === 1) throw new Error("agenda illisible")
    return 1
  },
}))

import { runFlowGapPasses } from "@/lib/flow/automation/run"

describe("L153 — cron", () => {
  it("passe à échéance : chaque entreprise isolée", async () => {
    const deadline = Date.now() + 45_000
    expect(await runFlowGapPasses(new Date("2026-12-07T10:00:00Z"), deadline)).toMatchObject({ proposed: 1 })
    expect(m.calls.sort()).toEqual([`rythme:1:${deadline}`, `rythme:2:${deadline}`])
  })
})
