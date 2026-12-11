import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
const state = { staffRows: [{ id: 1 }] as unknown[], feature: true, fail: null as unknown }
const canUseFeature = vi.fn(async () => state.feature)
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: (...a: unknown[]) => (canUseFeature as (...x: unknown[]) => unknown)(...a) }))
vi.mock("@/lib/booking/queries", () => ({ BLOCKING_STATUSES: ["confirmed"] }))
vi.mock("@/lib/db/schema", () => ({ bookings: {} }))
vi.mock("@/lib/db", () => {
  // select().from().where().limit(1) et select().from().where() : toujours la même liste.
  const chain = () => {
    const p: Promise<unknown[]> & { limit?: () => Promise<unknown[]> } = Object.assign(
      state.fail ? Promise.reject(state.fail) : Promise.resolve(state.staffRows),
      { limit: () => (state.fail ? Promise.reject(state.fail) : Promise.resolve(state.staffRows)) },
    )
    p.catch(() => {})
    return p
  }
  return { db: { select: () => ({ from: () => ({ where: chain }) }) } }
})

import { getTeamContext } from "@/lib/team/staff"

beforeEach(() => {
  state.staffRows = [{ id: 1, sortOrder: 0 }]
  state.feature = true
  state.fail = null
  canUseFeature.mockClear()
})

describe("L94 — gating du mode équipe", () => {
  it("aucun collaborateur actif : null, le droit n'est même pas interrogé", async () => {
    state.staffRows = []
    expect(await getTeamContext(1)).toBeNull()
    expect(canUseFeature).not.toHaveBeenCalled()
  })

  it("droit team_members absent : mode désactivé même avec des lignes en base", async () => {
    state.feature = false
    expect(await getTeamContext(1)).toBeNull()
    expect(canUseFeature).toHaveBeenCalledWith(1, "team_members")
  })

  it("tables absentes (42P01) : mode désactivé, pas d'erreur", async () => {
    state.fail = { code: "42P01" }
    expect(await getTeamContext(1)).toBeNull()
  })

  it("autre erreur : remontée (jamais avalée)", async () => {
    state.fail = new Error("boom")
    await expect(getTeamContext(1)).rejects.toThrow("boom")
  })
})
