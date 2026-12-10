import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

/** L153 — une ligne par automatisation avec ses limites, journal unique, résultats réels. */
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock("@/app/admin/(dashboard)/flow/reglages/actions", () => ({}))
vi.mock("@/app/admin/(dashboard)/flow/plan-actions", () => ({}))
vi.mock("@/app/admin/(dashboard)/flow/automatisations/actions", () => ({}))
vi.mock("@/app/admin/(dashboard)/flow/point-actions", () => ({}))

import { SettingsLines } from "@/components/flow/settings-view"
import { DoneJournal } from "@/components/flow/today-view"
import { getAgentPack } from "@/lib/flow/agent/pack"
import { buildFlowHome } from "@/lib/flow/home"
import { getFlowPack } from "@/lib/flow/packs"
import type { Line, LineKey, LineState } from "@/lib/flow/lines"

const line = (key: LineKey, state: LineState): Line => ({ key, state, choices: ["auto", "ask", "off"], locked: false, soon: false, note: null })

describe("L153 — réglages", () => {
  const out = renderToStaticMarkup(
    createElement(SettingsLines, {
      lines: [line("gaps", "ask"), line("stock", "off")],
      preset: null,
      custom: [],
      paused: false,
      extras: {
        gaps: { limits: "2 offres par semaine · 1 par client par mois · 9 h - 19 h" },
        stock: { limits: "Surconsommation et stock bas · Flow vous prévient" },
      },
    }),
  )

  it("la même ligne pour chaque automatisation, avec ses limites et son interrupteur", () => {
    expect(out).toContain("2 offres par semaine · 1 par client par mois · 9 h - 19 h")
    expect(out).toContain("Surconsommation et stock bas")
    expect(out).toContain(">Me demande<")
    expect(out).toContain(">Arrêté<")
  })
  it("journal « Ce que Flow a fait » ; absent quand il est vide, et pas de second journal dans les réglages", () => {
    const journal = renderToStaticMarkup(createElement(DoneJournal, { lines: [{ key: "1", time: "Hier", text: "Demande d'avis envoyée à Marc.", result: null }] }))
    expect(journal).toContain("Ce que Flow a fait")
    expect(journal).toContain("Demande d&#x27;avis envoyée à Marc.")
    expect(renderToStaticMarkup(createElement(DoneJournal, { lines: [] }))).toBe("")
    expect(out).not.toContain("Ce que Flow a fait")
  })
  it("aucun emoji, aucune mention d'IA", () => {
    for (const f of ["components/flow/settings-view.tsx","lib/flow/engine/store.ts", "lib/flow/engine/rules.ts", "lib/flow/engine/learning.ts", "lib/flow/engine/rhythm.ts"]) {
      const src = readFileSync(f, "utf8")
      expect(src, f).not.toMatch(/\p{Extended_Pictographic}/u)
      expect(src, f).not.toMatch(/\bIA\b|intelligence artificielle|\bGPT\b/)
    }
  })
})

describe("L153 — « Ce que Flow vous a rapporté »", () => {
  const base = { followupBookings: 0, followupCents: null, savedFromRain: 0, partners: 0, partnerMeetings: 0, priceChanges: 0 }
  it("jours creux et produits : montants réels ; rien sans donnée", () => {
    const lines = getAgentPack().results.lines({ ...base, gapBookings: 2, gapCents: 15800, productSavingCents: 1250 })
    expect(lines).toEqual(["2 rendez-vous pris après une offre de jour creux (158 € de prestations)", "12,50 € de produit économisés"])
    expect(getAgentPack().results.lines(base)).toEqual([])
  })
})

describe("L153 — propositions du jour classées par ce qu'elles ont rapporté", () => {
  const NOW = new Date("2026-12-07T10:00:00Z")
  const pack = getFlowPack()
  const action = (key: string) => ({ key: key as never, domain: "suggestions" as const, allowed: true, title: key, why: "w", cta: "c", href: null, message: null, mapsUrl: null })
  const home = (over: Record<string, unknown> = {}) =>
    buildFlowHome(
      { canAct: true, plan: [action("pricing_check")], proposal: { id: 4, kind: "followup", title: "Relancer Julie ?", detail: "d" }, checkinCount: 1, instagram: { connected: false, lastPostAt: null }, now: NOW, ...over },
      pack,
    )

  it("sans données : ordre actuel", () => {
    expect(home().items.map((i) => i.key)).toEqual(["proposal:4", "checkin", "plan:pricing_check"])
    expect(home({ yields: {} }).items.map((i) => i.key)).toEqual(["proposal:4", "checkin", "plan:pricing_check"])
  })
  it("une famille qui a rapporté passe devant", () => {
    expect(home({ yields: { pricing: 5000 } }).front?.key).toBe("plan:pricing_check")
  })
  it("relance déjà en tête cette semaine : Flow change de sujet ; la pluie reste en tête", () => {
    const memory = { "front:followups": { status: "shown", at: "2026-12-04T09:00:00Z" } }
    expect(home({ memory }).front?.key).toBe("checkin")
    const weather = { id: 9, kind: "weather" as const, title: "Pluie", detail: "d" }
    expect(home({ memory, proposal: weather, yields: { pricing: 5000 } }).front?.key).toBe("proposal:9")
  })
  it("relance reléguée et suivie de 3 autres : elle reste dans « Ensuite »", () => {
    const memory = { "front:followups": { status: "shown", at: "2026-12-04T09:00:00Z" } }
    const r = home({ memory, plan: [action("pricing_check"), action("invoices_followup")] })
    expect(r.items).toHaveLength(3)
    expect(r.later.map((i) => i.key)).toContain("proposal:4")
    expect(r.front?.key).toBe("plan:invoices_followup")
  })
})
