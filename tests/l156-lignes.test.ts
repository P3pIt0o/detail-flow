import { beforeEach, describe, expect, it, vi } from "vitest"

/** L156 — un réglage par ligne : l'état affiché est ce qui s'exécute. Sans base. */
vi.mock("server-only", () => ({}))

const m = vi.hoisted(() => ({
  modes: new Map<number, Record<string, unknown>>(),
  rules: [] as Array<{ type: string; enabled: boolean; delay: number | null; body: string | null }>,
  saved: [] as Array<{ companyId: number; type: string; enabled: boolean }>,
  applied: [] as Array<{ companyId: number; key: string; state: string }>,
  cancelled: [] as number[],
  gaps: [] as Array<{ companyId: number; mode: string }>,
  allowed: true,
}))

vi.mock("@/lib/db", () => ({
  db: {
    async execute(query: unknown) {
      const { PgDialect } = await import("drizzle-orm/pg-core")
      const q = new PgDialect().sqlToQuery(query as never)
      const company = Number(q.params[q.params.length - 1])
      if (q.sql.includes("SELECT modes, paused")) return { rows: [{ modes: m.modes.get(company) ?? {}, paused: false }] }
      if (q.sql.includes("SET modes = modes ||")) m.modes.set(company, { ...m.modes.get(company), ...JSON.parse(String(q.params[0])) })
      return { rows: [] }
    },
  },
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => m.allowed, FEATURE_LOCKED_MESSAGE: "Non inclus." }))
vi.mock("@/lib/brand", () => ({ outreachDomain: () => null }))
vi.mock("@/lib/flow/social/config", () => ({ isSocialPublishingConfigured: () => true }))
vi.mock("@/lib/flow/automation/store", () => ({
  getFlowSettings: async () => ({ weatherEnabled: true, followupsEnabled: true, followupsAutoSend: false }),
  rowsOf: (r: { rows?: unknown[] }) => r.rows ?? [],
}))
vi.mock("@/lib/automations/store", () => ({
  AUTOMATIONS_FEATURE: "automations",
  automationSchemaReady: async () => true,
  getRules: async () => m.rules,
}))
vi.mock("@/lib/automations/service", () => ({
  saveAutomationRule: async (companyId: number, i: { type: string; enabled: boolean }) => {
    m.saved.push({ companyId, type: i.type, enabled: i.enabled })
    return { ok: true }
  },
}))
vi.mock("@/lib/flow/agent/apply-mode", () => ({
  applyMode: async (companyId: number, key: string, state: string) => {
    m.applied.push({ companyId, key, state })
    return { ok: true }
  },
}))
vi.mock("@/lib/flow/gaps/store", () => ({
  saveGapSettings: async (companyId: number, v: { mode: string }) => (m.gaps.push({ companyId, mode: v.mode }), { ok: true }),
}))
vi.mock("@/lib/flow/conso-store", () => ({ isConsoEnabled: async () => true, setConsoEnabled: async () => true }))
vi.mock("@/lib/flow/store", () => ({ PRODUCTS_FEATURE: "products" }))
vi.mock("@/lib/flow/social/store", () => ({ cancelFlowPosts: async (id: number) => void m.cancelled.push(id) }))
vi.mock("@/lib/flow/calls-store", () => ({ flowSchemaReady: async () => false, getFlowSettings: async () => null }))
vi.mock("@/lib/flow/calls", () => ({ autoYesQuestions: () => [] }))
vi.mock("@/lib/flow/server", () => ({ getFlowProfile: async () => null }))
vi.mock("@/lib/flow/memory/store", () => ({ getMemory: async () => null }))
vi.mock("@/lib/notifications/review-resolver", () => ({ resolveTenantReviewLink: async () => "https://exemple.test/avis" }))

import {
  LINE_KEYS,
  customLines,
  gatedCallSettings,
  lineStates,
  nextCustom,
  parseSetupAnswers,
  presetPlan,
  setupPlan,
  type LinesInput,
} from "@/lib/flow/lines"
import { applyPreset, finishSetup, setLine } from "@/lib/flow/lines-store"

const input = (over: Partial<LinesInput> = {}): LinesInput => ({
  flow: { weatherEnabled: true, followupsEnabled: false, followupsAutoSend: false },
  rules: {},
  automationsAllowed: true,
  stored: {},
  review: { setting: false, autoAnswer: false, dailyPermission: false },
  stockOn: false,
  prospectingAllowed: true,
  prospectingSoon: false,
  ...over,
})

beforeEach(() => {
  m.modes.clear()
  m.rules = []
  m.saved = []
  m.applied = []
  m.cancelled = []
  m.gaps = []
  m.allowed = true
})

describe("L156 — l'état affiché est ce qui s'exécute", () => {
  it("relances : une règle L91 active ou l'envoi automatique L130 = « Tout seul »", () => {
    expect(lineStates(input({ rules: { maintenance: true } })).followups.state).toBe("auto")
    expect(lineStates(input({ rules: { inactive: true } })).followups.state).toBe("auto")
    expect(lineStates(input({ flow: { weatherEnabled: true, followupsEnabled: true, followupsAutoSend: true } })).followups.state).toBe("auto")
    expect(lineStates(input({ flow: { weatherEnabled: true, followupsEnabled: true, followupsAutoSend: false } })).followups.state).toBe("ask")
    expect(lineStates(input()).followups.state).toBe("off")
    // Sans le droit, la règle L91 n'envoie rien.
    expect(lineStates(input({ rules: { maintenance: true }, automationsAllowed: false })).followups.state).toBe("off")
  })

  it("avis : chacun des 3 chemins automatiques donne « Tout seul »", () => {
    for (const path of ["setting", "autoAnswer", "dailyPermission"] as const) {
      const review = { setting: false, autoAnswer: false, dailyPermission: false, [path]: true }
      expect(lineStates(input({ review })).reviews.state, path).toBe("auto")
    }
    const chosen = input({ stored: { reviews: "off" }, review: { setting: false, autoAnswer: true, dailyPermission: true } })
    expect(lineStates(chosen).reviews.state).toBe("off")
  })

  it("avis « Me demande » / « Arrêté » : le point après prestation ne répond plus « oui » tout seul", () => {
    const calls = { retired: [] as string[], autoAnswers: { review: "yes" as const, photos: "yes" as const } }
    expect(gatedCallSettings(calls, "ask").autoAnswers).toEqual({ photos: "yes" })
    expect(gatedCallSettings(calls, "ask").retired).toEqual([])
    expect(gatedCallSettings(calls, "off").retired).toEqual(["review"])
    expect(gatedCallSettings(calls, "auto")).toBe(calls)
    expect(calls.autoAnswers.review).toBe("yes")
  })

  it("devis et remerciement : verrouillés et arrêtés sans le droit ; règle active = « Tout seul »", () => {
    const locked = lineStates(input({ automationsAllowed: false, rules: { quote: true } }))
    expect(locked.quote).toMatchObject({ state: "off", locked: true })
    expect(lineStates(input({ rules: { quote: true } })).quote.state).toBe("auto")
    expect(lineStates(input({ stored: { thanks: "ask" } })).thanks.state).toBe("ask")
  })

  it("stock : deux choix seulement ; prospection « Bientôt » sans adresse d'envoi", () => {
    const l = lineStates(input({ prospectingSoon: true }))
    expect(l.stock.choices).toEqual(["auto", "off"])
    expect(l.prospecting.soon).toBe(true)
  })
})

describe("L156 — modes et lignes personnalisées", () => {
  it("un mode règle toutes les lignes sauf le stock et les lignes personnalisées", () => {
    expect(presetPlan("discreet", []).every(([, s]) => s === "ask")).toBe(true)
    expect(presetPlan("autonomous", []).map(([k]) => k)).toEqual(LINE_KEYS.filter((k) => k !== "stock"))
    const balanced = Object.fromEntries(presetPlan("balanced", ["gaps"]))
    expect(balanced.followups).toBe("auto")
    expect(balanced.instagram).toBe("auto")
    expect(balanced.reviews).toBe("ask")
    expect(balanced.gaps).toBeUndefined()
  })

  it("une ligne différente du mode garde son choix ; revenue à la valeur du mode, elle le suit", () => {
    expect(nextCustom([], "discreet", "gaps", "off")).toEqual(["gaps"])
    expect(nextCustom(["gaps"], "discreet", "gaps", "ask")).toEqual([])
    expect(customLines(["gaps", "inconnu", 3])).toEqual(["gaps"])
  })

  it("choisir un mode n'écrase pas une ligne personnalisée", async () => {
    m.modes.set(1, { preset: "discreet", custom: ["gaps"] })
    await applyPreset(1, "autonomous")
    expect(m.gaps).toEqual([])
    expect(m.applied.some((a) => a.key === "followups" && a.state === "auto")).toBe(true)
    expect(m.modes.get(1)?.preset).toBe("autonomous")
  })
})

describe("L156 — « Arrêté » et « Me demande » coupent les chemins qui envoient seuls", () => {
  it("relances : les 2 règles L91 actives sont coupées, l'accord « absents » est retiré", async () => {
    m.rules = [
      { type: "maintenance", enabled: true, delay: null, body: "texte" },
      { type: "inactive", enabled: true, delay: 6, body: null },
    ]
    expect((await setLine(7, "followups", "off")).ok).toBe(true)
    expect(m.saved).toEqual([
      { companyId: 7, type: "maintenance", enabled: false },
      { companyId: 7, type: "inactive", enabled: false },
    ])
    expect(m.modes.get(7)?.absents).toBe("off")
  })

  it("devis « Me demande » : la règle est coupée et le choix enregistré", async () => {
    m.rules = [{ type: "quote", enabled: true, delay: 5, body: null }]
    await setLine(7, "quote", "ask")
    expect(m.saved).toEqual([{ companyId: 7, type: "quote", enabled: false }])
    expect(m.modes.get(7)?.quote).toBe("ask")
  })

  it("Instagram hors « Tout seul » : les publications de Flow à venir sont annulées", async () => {
    await setLine(7, "instagram", "ask")
    expect(m.cancelled).toEqual([7])
    await setLine(7, "instagram", "auto")
    expect(m.cancelled).toEqual([7])
  })

  it("formule sans le droit : refusé côté serveur, rien n'est écrit", async () => {
    m.allowed = false
    expect((await setLine(7, "quote", "auto")).ok).toBe(false)
    expect(m.saved).toEqual([])
    expect(m.modes.get(7)).toBeUndefined()
  })

  it("prospection « Tout seul » refusée sans adresse d'envoi ; stock sans « Me demande »", async () => {
    expect((await setLine(7, "prospecting", "auto")).ok).toBe(false)
    expect((await setLine(7, "stock", "ask")).ok).toBe(false)
    expect(m.applied).toEqual([])
  })

  it("le tenant B n'est jamais touché par les choix de A", async () => {
    m.modes.set(2, { preset: "autonomous" })
    await applyPreset(1, "discreet")
    expect(m.modes.get(2)).toEqual({ preset: "autonomous" })
    expect([...m.applied, ...m.gaps].every((a) => a.companyId === 1)).toBe(true)
  })
})

describe("L156 — mise en route", () => {
  it("« Passer » ne change aucun réglage et note seulement que c'est fait", async () => {
    await finishSetup(3, null)
    expect(m.applied).toEqual([])
    expect(m.saved).toEqual([])
    expect(m.modes.get(3)).toEqual({ setupDone: true })
  })

  it("lignes hors formule : ignorées sans message à la mise en route", async () => {
    m.allowed = false
    const r = await finishSetup(3, { pros: "no", clients: "ask", instagram: "no" })
    expect(r.errors).toEqual([])
    expect(m.applied.some((a) => a.key === "reviews")).toBe(false)
    expect(m.saved).toEqual([])
  })

  it("réponses : « tout seul » = Autonome, « je valide » = Discret, « non » = lignes clients arrêtées", () => {
    expect(setupPlan({ pros: "yes", clients: "auto", instagram: "ask" }).preset).toBe("autonomous")
    expect(setupPlan({ pros: "no", clients: "ask", instagram: "no" }).preset).toBe("discreet")
    const none = setupPlan({ pros: "no", clients: "no", instagram: "no" })
    expect(none.preset).toBeNull()
    expect(none.lines.every(([, s]) => s === "off")).toBe(true)
    expect(Object.fromEntries(setupPlan({ pros: "yes", clients: "auto", instagram: "no" }).lines)).toMatchObject({
      prospecting: "ask",
      instagram: "off",
      followups: "auto",
    })
  })

  it("réponses incomplètes ou inventées refusées", () => {
    for (const bad of [null, {}, { pros: "oui", clients: "auto", instagram: "ask" }, { pros: "yes", clients: "off", instagram: "ask" }]) {
      expect(parseSetupAnswers(bad)).toBeNull()
    }
  })
})
