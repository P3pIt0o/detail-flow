import { beforeEach, describe, expect, it, vi } from "vitest"

/** L152 — aucune offre si le lien du message mènerait à une réservation fermée ou à l'ancien tunnel. */
const m = vi.hoisted(() => ({ row: {} as Record<string, unknown> | undefined, feature: true }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: { execute: async () => ({ rows: m.row ? [m.row] : [] }) } }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => m.feature }))

import { isGapLinkDead } from "@/lib/flow/gaps/store"

const open = { key: null, status: "ACTIVE", mode: "LIVE" }
beforeEach(() => {
  m.row = { ...open }
  m.feature = true
})

describe("L152 — lien d'offre utilisable", () => {
  it("réservation en ligne ouverte : utilisable", async () => {
    expect(await isGapLinkDead(1)).toBe(false)
  })

  it("coupée, suspendue, sans le droit, entreprise inconnue ou ancien tunnel : inutilisable", async () => {
    for (const row of [{ ...open, mode: "DISABLED" }, { ...open, status: "SUSPENDED" }, { ...open, key: "rozan" }, { ...open, key: "spirit-acs" }, undefined]) {
      m.row = row
      expect(await isGapLinkDead(1)).toBe(true)
    }
    m.row = { ...open }
    m.feature = false
    expect(await isGapLinkDead(1)).toBe(true)
  })
})
