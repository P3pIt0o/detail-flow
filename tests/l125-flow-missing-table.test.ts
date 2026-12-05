import { beforeEach, describe, expect, it, vi } from "vitest"

// L125 (revue @bc798ac) — si l'application est déployée avant la migration
// `flow_profiles`, les écritures Flow doivent renvoyer false (message propre)
// au lieu d'une erreur 500.

vi.mock("server-only", () => ({}))

const state = { error: null as unknown }

vi.mock("@/lib/db", () => {
  const chain = {
    values: () => chain,
    onConflictDoUpdate: () => (state.error ? Promise.reject(state.error) : Promise.resolve()),
    from: () => chain,
    where: () => chain,
    limit: () => (state.error ? Promise.reject(state.error) : Promise.resolve([])),
  }
  return { db: { insert: () => chain, select: () => chain } }
})

vi.mock("@/lib/admin/queries", () => ({ todayInTimezone: () => "2026-11-30" }))

const missing = Object.assign(new Error("wrapped"), { cause: { code: "42P01" } })

describe("L125 — écritures Flow sans table flow_profiles", () => {
  beforeEach(() => {
    state.error = null
  })

  it("renvoient false si la table manque", async () => {
    const { saveFlowAnswers, saveFlowAction, saveFlowHelpEnabled } = await import("@/lib/flow/server")
    state.error = missing
    await expect(saveFlowHelpEnabled(1, true)).resolves.toBe(false)
    await expect(saveFlowAction(1, "setup_hours", "done")).resolves.toBe(false)
    await expect(
      saveFlowAnswers(1, { stage: "launch", blockers: [], channels: [], permissions: [] } as never),
    ).resolves.toBe(false)
  })

  it("renvoient true quand l'écriture réussit", async () => {
    const { saveFlowHelpEnabled } = await import("@/lib/flow/server")
    await expect(saveFlowHelpEnabled(1, true)).resolves.toBe(true)
  })

  it("propagent les autres erreurs", async () => {
    const { saveFlowHelpEnabled } = await import("@/lib/flow/server")
    state.error = new Error("connexion perdue")
    await expect(saveFlowHelpEnabled(1, true)).rejects.toThrow("connexion perdue")
  })

  it("les actions serveur affichent un message au lieu d'une erreur 500", async () => {
    const { readFileSync } = await import("node:fs")
    const src = readFileSync("app/admin/(dashboard)/flow/actions.ts", "utf8")
    expect(src.match(/if \(!\(await save\w+\(/g)?.length).toBe(3)
    expect(src).toContain("TABLE_MISSING")
  })
})
