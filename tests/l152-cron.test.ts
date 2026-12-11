import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/** L152 — cron : les jours creux passent en dernier dans la route, avec une échéance comptée depuis son début. */
const m = vi.hoisted(() => ({ calls: [] as string[], gapMs: 0, deadlines: [] as number[] }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: {} }))
vi.mock("@/lib/notifications/runtime", () => ({ notificationsRuntimeEnabled: () => true }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/flow/automation/send", () => ({ deliverFlowMessage: async () => ({ ok: true }), deliverErrorLabel: () => "" }))
vi.mock("@/lib/flow/automation/store", () => ({
  flowSchemaReady: async () => true,
  releaseStaleSending: async () => {},
  locationTypeColumnExists: async () => false,
  listActiveCompanies: async () => [1, 2, 3].map((id) => ({ id, timezone: "Europe/Paris", weatherEnabled: false, followupsEnabled: false, followupsAutoSend: false })),
  listQueued: async (id: number) => {
    m.calls.push(`autres:${id}`)
    return []
  },
}))
vi.mock("@/lib/flow/gaps/run", () => ({
  runGapPass: async (c: { id: number }, _now: Date, deadline: number) => {
    m.calls.push(`creux:${c.id}`)
    m.deadlines.push(deadline)
    vi.setSystemTime(Date.now() + m.gapMs)
    return { proposed: 1, sent: 0 }
  },
}))

import { runFlowAutomations, runFlowGapPasses } from "@/lib/flow/automation/run"

// 11 h à Paris ; deux passes espacées d'une demi-heure.
const FIRST = new Date("2026-12-07T10:00:00Z")
const SECOND = new Date("2026-12-07T10:30:00Z")
const gaps = () => m.calls.filter((c) => c.startsWith("creux"))

beforeEach(() => {
  vi.useFakeTimers()
  m.calls.length = 0
  m.deadlines.length = 0
  m.gapMs = 0
})
afterEach(() => {
  vi.useRealTimers()
})

describe("L152 — cron", () => {
  it("les automatisations existantes ne lancent plus les jours creux", async () => {
    await runFlowAutomations(FIRST)
    expect(m.calls).toEqual(["autres:1", "autres:2", "autres:3"])
  })

  it("chaque passe reçoit l'échéance de la route", async () => {
    const deadline = Date.now() + 45_000
    expect(await runFlowGapPasses(FIRST, deadline)).toMatchObject({ ran: true, proposed: 3 })
    expect(m.deadlines).toEqual([deadline, deadline, deadline])
  })

  it("plus aucune passe après l'échéance, et l'ordre tourne d'une demi-heure à l'autre", async () => {
    m.gapMs = 46_000
    await runFlowGapPasses(FIRST, Date.now() + 45_000)
    const first = gaps()
    m.calls.length = 0
    await runFlowGapPasses(SECOND, Date.now() + 45_000)
    expect(first).toHaveLength(1)
    expect(gaps()).toHaveLength(1)
    expect(gaps()).not.toEqual(first)
  })

  it("route : jours creux appelés en dernier, échéance comptée depuis le début de la requête", () => {
    const route = readFileSync("app/api/cron/notifications/route.ts", "utf8")
    const at = (call: string) => route.indexOf(`await ${call}(`)
    for (const call of ["processFlowCalls", "runFlowAutomations", "processDueNotifications", "processCustomDomains", "runFlowDailyPass"]) {
      expect(at(call)).toBeGreaterThan(-1)
      expect(at("runFlowGapPasses")).toBeGreaterThan(at(call))
    }
    expect(route.indexOf("const startedAt = Date.now()")).toBeLessThan(at("processFlowCalls"))
    expect(route).toContain("runFlowGapPasses(now, startedAt + 45_000)")
  })
})
