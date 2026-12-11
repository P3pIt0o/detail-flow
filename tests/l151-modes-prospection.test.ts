import { describe, expect, it } from "vitest"
import { isAutomated, usableModes } from "@/lib/flow/plan"

describe("L151 — prospection sans adresse d'envoi", () => {
  const modes = { prospecting: "auto", reviews: "auto" } as const
  it("ne compte pas la prospection comme automatisée", () => {
    const m = usableModes(modes, false)
    expect(isAutomated("partners_outreach", m)).toBe(false)
    expect(isAutomated("review_requests", m)).toBe(true)
  })
  it("prospection « off » par défaut : la proposition reste (chemin pour l'autoriser)", () => {
    expect(isAutomated("partners_outreach", { prospecting: "off" })).toBe(false)
    expect(isAutomated("review_requests", { reviews: "off" })).toBe(true)
  })
  it("garde « auto » quand l'adresse est prête, et null reste null", () => {
    expect(isAutomated("partners_outreach", usableModes(modes, true))).toBe(true)
    expect(usableModes(null, false)).toBeNull()
  })
})
