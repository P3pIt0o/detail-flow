import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

describe("L137 — relances « pas revenu depuis N mois »", () => {
  const src = readFileSync("lib/flow/automation/run.ts", "utf8")
  const idle = src.slice(src.indexOf("async function prepareIdleFollowups"), src.indexOf("async function sendWeatherAuto"))

  it("ne part jamais seule : l'accord L130 ne couvre pas ce type de relance", () => {
    expect(idle).toContain('status: "proposed"')
    expect(idle).not.toContain('"queued"')
  })

  it("respecte le mode « Jamais »", () => {
    expect(idle).toContain('modes.followups === "off"')
  })
})
