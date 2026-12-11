import { describe, expect, it } from "vitest"
import { buildEngineJournal, deferToSendWindow, engineStatus, rankByYield, weekRoom } from "@/lib/flow/engine/rules"

/** L153 — règles communes du moteur (pures). */
const TZ = "Europe/Paris"

describe("L153 — trois positions de l'interrupteur", () => {
  it("Automatique : en file ; Me demande avant : proposition ; Arrêté : rien", () => {
    expect(engineStatus("auto")).toBe("queued")
    expect(engineStatus("ask")).toBe("proposed")
    expect(engineStatus("off")).toBeNull()
  })
  it("client déjà contacté sur la période : rien, quel que soit le mode", () => {
    for (const mode of ["auto", "ask", "off"] as const) expect(engineStatus(mode, true)).toBeNull()
  })
  it("plafond par semaine : jamais négatif", () => {
    expect(weekRoom(20, 3)).toBe(17)
    expect(weekRoom(5, 5)).toBe(0)
    expect(weekRoom(5, 9)).toBe(0)
  })
})

describe("L153 — plage d'envoi 9 h - 19 h", () => {
  const at = (iso: string) => deferToSendWindow(new Date(iso), TZ).toISOString()
  it("dans la plage : inchangé", () => {
    expect(at("2026-12-07T10:00:00Z")).toBe("2026-12-07T10:00:00.000Z")
    expect(at("2026-12-07T17:30:00Z")).toBe("2026-12-07T17:30:00.000Z") // 18 h 30
  })
  it("avant 9 h : à 9 h le jour même", () => {
    expect(at("2026-12-07T05:00:00Z")).toBe("2026-12-07T08:00:00.000Z")
  })
  it("trop tard le soir (dernier passage manqué) : lendemain 9 h, jamais perdu", () => {
    expect(at("2026-12-07T17:31:00Z")).toBe("2026-12-08T08:00:00.000Z")
    expect(at("2026-12-07T22:30:00Z")).toBe("2026-12-08T08:00:00.000Z")
  })
})

describe("L153 — classement selon ce qui a réellement rapporté", () => {
  const items = ["a", "b", "c", "d"]
  it("sans données : ordre actuel", () => {
    expect(rankByYield(items, () => 0)).toEqual(items)
  })
  it("ce qui a rapporté passe devant, le reste garde son ordre", () => {
    expect(rankByYield(items, (i) => (i === "c" ? 9000 : i === "d" ? 100 : 0))).toEqual(["c", "d", "a", "b"])
  })
})

describe("L153 — journal unique", () => {
  it("le plus récent d'abord, borné", () => {
    const lines = buildEngineJournal(
      Array.from({ length: 20 }, (_, i) => ({ at: new Date(Date.UTC(2026, 10, i + 1, 12)), text: `ligne ${i + 1}` })),
      TZ,
    )
    expect(lines).toHaveLength(15)
    expect(lines[0]).toEqual({ date: "20 nov.", text: "ligne 20" })
  })
})
