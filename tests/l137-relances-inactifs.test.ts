import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

describe("L137 — relances « pas revenu depuis N mois »", () => {
  const src = readFileSync("lib/flow/automation/run.ts", "utf8")
  const idle = src.slice(src.indexOf("async function prepareIdleFollowups"), src.indexOf("async function sendWeatherAuto"))

  // L156 : l'ancien accord L130 seul ne suffit toujours pas ; il faut « Tout seul » choisi sur le nouvel écran.
  it("l'accord L130 ne couvre pas ce type de relance : proposée sans le choix explicite", () => {
    expect(idle).toContain('const auto = c.followupsAutoSend && (await agentGate(c.id).catch(() => null))?.chosen.absents === "auto"')
    expect(idle).toContain('status: auto ? "queued" : "proposed"')
    expect(idle.match(/"queued"/g)).toHaveLength(1)
  })

  it("respecte le mode « Jamais »", () => {
    expect(idle).toContain('modes.followups === "off"')
  })
})
