import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

/** L156 — corrections de relecture : un test par défaut trouvé. Sans base. */
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("@/app/admin/(dashboard)/flow/propositions-actions", () => ({ sendProposalAction: async () => ({ ok: true }), ignoreProposalAction: async () => ({ ok: true }) }))

vi.mock("@/app/admin/(dashboard)/flow/mise-en-route-actions", () => ({ finishSetupAction: async () => ({ ok: true }) }))
vi.mock("@/app/admin/(dashboard)/flow/relances/actions", () => ({
  resetAutomationBodyAction: async () => ({ ok: true }),
  saveAutomationRuleAction: async () => ({ ok: true }),
  saveMaintenanceDelayAction: async () => ({ ok: true }),
}))

type Rule = {type: string; enabled: boolean; delay: number | null; body: string | null }

const m = vi.hoisted(() => ({
  modes: new Map<number, Record<string, unknown>>(),
  rules: [] as Array<{ type: string; enabled: boolean; delay: number | null; body: string | null }>,
  saved: [] as Array<{ type: string; enabled: boolean; delay: number | null; body: string | null }>,
  queries: [] as Array<{ sql: string; params: unknown[] }>,
  applied: [] as string[],
  social: false,
}))

vi.mock("@/lib/db", () => ({
  db: {
    async execute(query: unknown) {
      const { PgDialect } = await import("drizzle-orm/pg-core")
      const q = new PgDialect().sqlToQuery(query as never)
      m.queries.push(q)
      const company = Number(q.params[q.params.length - 1])
      if (q.sql.includes("SELECT modes, paused")) return { rows: [{ modes: m.modes.get(company) ?? {}, paused: false }] }
      if (q.sql.includes("SET modes = modes ||")) m.modes.set(company, { ...m.modes.get(company), ...JSON.parse(String(q.params[0])) })
      return { rows: [] }
    },
  },
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true, FEATURE_LOCKED_MESSAGE: "Non inclus." }))
vi.mock("@/lib/brand", () => ({ outreachDomain: () => null }))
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
  saveAutomationRule: async (_companyId: number, i: Rule) => {
    m.saved.push(i)
    m.rules = [...m.rules.filter((r) => r.type !== i.type), i]
    return { ok: true }
  },
}))
vi.mock("@/lib/flow/agent/apply-mode", () => ({
  applyMode: async (_companyId: number, key: string, state: string) => {
    m.applied.push(`${key}:${state}`)
    return { ok: true }
  },
}))
vi.mock("@/lib/flow/social/config", () => ({ isSocialPublishingConfigured: () => m.social }))
vi.mock("@/lib/flow/gaps/store", () => ({
  saveGapSettings: async () => ({ ok: true }),
  getGapSettings: async () => ({ mode: "ask", maxSet: false, maxCents: 0 }),
  listGapOutcomes: async () => [],
}))
vi.mock("@/lib/flow/conso-store", () => ({ isConsoEnabled: async () => true, setConsoEnabled: async () => true }))
vi.mock("@/lib/flow/store", () => ({ PRODUCTS_FEATURE: "products" }))
vi.mock("@/lib/flow/social/store", () => ({ cancelFlowPosts: async () => {} }))
vi.mock("@/lib/flow/calls-store", () => ({ flowSchemaReady: async () => false, getFlowSettings: async () => null }))
vi.mock("@/lib/flow/calls", () => ({ autoYesQuestions: () => [] }))
vi.mock("@/lib/flow/server", () => ({ getFlowProfile: async () => null }))
vi.mock("@/lib/flow/memory/store", () => ({ getMemory: async () => null }))
vi.mock("@/lib/notifications/review-resolver", () => ({ resolveTenantReviewLink: async () => null }))

import { AutomationsScreen } from "@/components/admin/automations/automations-screen"
import { gatedCallSettings, lineStates, stoppedBySetup, type LinesInput } from "@/lib/flow/lines"
import { clientsSentence } from "@/components/flow/onboarding"
import { loadLines, setLine } from "@/lib/flow/lines-store"
import { loadDone } from "@/lib/flow/done-journal"
import { loadLastWeek } from "@/lib/flow/pros"
import { initialDraft } from "@/components/flow/proposal-list"
import type { Proposal } from "@/lib/flow/proposals"

const source = (path: string) => readFileSync(path, "utf8")
const NOW = new Date("2026-12-07T10:00:00Z")

beforeEach(() => {
  m.modes.clear()
  m.rules = []
  m.saved = []
  m.queries = []
  m.applied = []
  m.social = false
})

describe("règles d'entretien et clients absents", () => {
  it("revenir à « Tout seul » réactive les règles coupées, avec leur délai et leur texte", async () => {
    m.rules = [
      { type: "maintenance", enabled: true, delay: null, body: "Mon texte" },
      { type: "inactive", enabled: false, delay: 6, body: null },
    ]
    await setLine(7, "followups", "ask")
    // Un second passage ne fait pas oublier ce qui était actif.
    await setLine(7, "followups", "off")
    m.saved = []
    await setLine(7, "followups", "auto")
    expect(m.saved).toEqual([{ type: "maintenance", enabled: true, delay: null, body: "Mon texte" }])
    expect(m.modes.get(7)?.l91Paused).toEqual([])
  })

  it("les textes restent modifiables quand la règle est coupée", () => {
    expect(source("app/admin/(dashboard)/flow/reglages/page.tsx")).toMatch(/r\.enabled \|\| r\.customized/)
  })

  const editor = (enabled: boolean, ownText: "available" | "only_auto") =>
    renderToStaticMarkup(
      createElement(AutomationsScreen, {
        editorOnly: true,
        ownText,
        smsLeft: null,
        choices: [],
        services: [],
        rules: [{ type: "inactive", enabled, delay: 6, delayChoices: [6, 12], body: "Texte", customized: false }],
      }),
    )

  it("une règle jamais activée peut l'être en « Tout seul », et l'écran dit quel texte part", () => {
    expect(editor(false, "available")).toContain('role="switch"')
    expect(editor(false, "available")).toContain("message habituel de Flow part")
    expect(editor(true, "available")).toContain("Ce texte part à la place")
    expect(editor(false, "only_auto")).not.toContain('role="switch"')
    expect(editor(false, "only_auto")).toContain("seulement en « Tout seul »")
  })

  it("les deux éditeurs sont affichés dès que la formule les permet", () => {
    expect(source("app/admin/(dashboard)/flow/reglages/page.tsx")).toContain("!view.lines.quote.locked || r.enabled || r.customized")
  })

  it("par e-mail, le mot du pro sur une offre jour creux est toujours gardé", () => {
    expect(source("lib/flow/automation/send.ts")).toContain('if (channel === "email" && noted) message = noted')
  })
})

describe("mise en route d'une entreprise déjà réglée", () => {
  it("annonce les envois automatiques que les réponses arrêteraient", () => {
    const answers = { pros: "no", clients: "ask", instagram: "ask" } as const
    expect(stoppedBySetup(["followups", "reviews", "stock"], answers)).toEqual(["followups", "reviews"])
    expect(stoppedBySetup(["followups"], { ...answers, clients: "auto" })).toEqual([])
    expect(stoppedBySetup([], answers)).toEqual([])
    expect(source("components/flow/onboarding.tsx")).toContain("stoppedBySetup(")
  })
})

describe("Instagram sans publication configurée", () => {
  it("la ligne dit « Bientôt » et « Tout seul » est refusé", async () => {
    expect((await loadLines(7)).lines.instagram.soon).toBe(true)
    expect((await setLine(7, "instagram", "auto")).ok).toBe(false)
    expect(m.applied).toEqual([])
    m.social = true
    expect((await loadLines(7)).lines.instagram.soon).toBe(false)
    expect((await setLine(7, "instagram", "auto")).ok).toBe(true)
  })
})

describe("devis et remerciements arrêtés", () => {
  it("arrêter la ligne retire ses propositions en attente, de cette entreprise seulement", async () => {
    await setLine(7, "thanks", "off")
    const q = m.queries.find((x) => x.sql.includes("UPDATE automation_sends"))!
    expect(q.sql).toContain("status = 'proposed'")
    expect(q.params).toEqual(["thanks", 7])
  })
})

describe("journal et bilan", () => {
  it("les avis viennent des envois réels, quel que soit le chemin", async () => {
    await loadDone(41, "Europe/Paris", NOW)
    const q = m.queries.find((x) => x.sql.includes("notification_outbox"))!
    expect(q.sql).toContain("'review_request'")
    expect(q.params).toContain(41)
    expect(m.queries.some((x) => x.sql.includes("flow_journal"))).toBe(false)
  })

  it("bilan de la semaine : chaque lecture est filtrée par l'entreprise demandée", async () => {
    await loadLastWeek(41, "Europe/Paris", NOW)
    expect(m.queries).toHaveLength(3)
    for (const q of m.queries) {
      expect(q.sql).toMatch(/"companyId" = \$\d/)
      expect(q.params).toContain(41)
      expect(q.params).not.toContain(42)
    }
  })
})

describe("« Annuler » puis « Tout valider »", () => {
  it("la carte reprend ce qui a été saisi : le texte affiché est le texte envoyé", () => {
    const p = { key: "flow:1", editable: "text", example: "Texte proposé", season: null } as Proposal
    expect(initialDraft(p, undefined)).toMatchObject({ text: "Texte proposé", editing: false })
    expect(initialDraft(p, { text: "Mon texte" })).toMatchObject({ text: "Mon texte", editing: true })
    const gap = { ...p, editable: "note" } as Proposal
    expect(initialDraft(gap, { text: "Un mot" })).toMatchObject({ text: "Un mot", editing: true })
  })
})

const input = (over: Partial<LinesInput> = {}): LinesInput => ({
  flow: { weatherEnabled: true, followupsEnabled: true, followupsAutoSend: false },
  rules: {},
  automationsAllowed: true,
  stored: {},
  review: { setting: false, autoAnswer: false, dailyPermission: false },
  stockOn: false,
  prospectingAllowed: true,
  prospectingSoon: false,
  ...over,
})

describe("prochain rendez-vous proposé tout seul", () => {
  const calls = { retired: [] as string[], autoAnswers: { next_booking: "yes" as const, review: "yes" as const } }

  it("« Me demande » ou « Arrêté » sur les rappels : le « oui » automatique redevient une question", () => {
    for (const chosen of ["ask", "off"]) {
      expect(gatedCallSettings(calls, undefined, chosen).autoAnswers).toEqual({ review: "yes" })
    }
    expect(gatedCallSettings(calls, undefined, "auto")).toBe(calls)
    expect(gatedCallSettings(calls, undefined, undefined)).toBe(calls)
    expect(source("lib/flow/calls-store.ts")).toContain("chosen.followups")
  })

  it("sans choix du pro, la ligne l'annonce : « Tout seul » avec une note", () => {
    const line = lineStates(input({ nextBookingAuto: true })).followups
    expect(line.state).toBe("auto")
    expect(line.note).toContain("prochain rendez-vous")
    expect(lineStates(input({ nextBookingAuto: true, stored: { followups: "ask" } })).followups.state).toBe("ask")
  })
})

describe("une moitié des relances seulement part seule", () => {
  it("la note et l'éditeur disent laquelle attend", () => {
    const onlyIdle = lineStates(input({ rules: { inactive: true } })).followups
    expect(onlyIdle.state).toBe("auto")
    expect(onlyIdle.halves).toEqual({ maintenance: "ask", inactive: "auto" })
    expect(onlyIdle.note).toContain("rappels d'entretien restent à valider")
    const onlyMaintenance = lineStates(input({ rules: { maintenance: true } })).followups
    expect(onlyMaintenance.halves).toEqual({ maintenance: "auto", inactive: "ask" })
    expect(onlyMaintenance.note).toContain("clients absents restent à valider")
  })

  it("l'éditeur n'annonce jamais un envoi qui attend ou qui est arrêté", () => {
    const render = (flowMessage: "auto" | "ask" | "off") =>
      renderToStaticMarkup(
        createElement(AutomationsScreen, {
          editorOnly: true,
          ownText: "available",
          smsLeft: null,
          choices: [],
          services: [],
          rules: [{ type: "maintenance", enabled: false, delay: null, delayChoices: [], body: "Texte", customized: false, flowMessage }],
        }),
      )
    expect(render("auto")).toContain("message habituel de Flow part")
    expect(render("ask")).toContain("attend votre validation")
    expect(render("off")).toContain("rien ne part")
  })
})

describe("demandes d'avis sans droit ou sans lien", () => {
  it("sans le droit : ligne verrouillée ; sans lien : la ligne le dit", () => {
    const review = { setting: false, autoAnswer: false, dailyPermission: false }
    expect(lineStates(input({ review: { ...review, setting: true, allowed: false } })).reviews).toMatchObject({ state: "off", locked: true })
    expect(lineStates(input({ review: { ...review, link: false } })).reviews.note).toContain("lien d'avis")
    expect(lineStates(input({ review: { ...review, link: true } })).reviews.note).toBeNull()
  })

  it("la ligne lit le lien d'avis de l'entreprise", async () => {
    expect((await loadLines(7)).lines.reviews.note).toContain("lien d'avis")
  })
})

describe("question « écrire à vos clients »", () => {
  it("n'annonce que ce que la formule contient", () => {
    expect(clientsSentence()).toMatch(/demandes d'avis, relances de devis et remerciements/)
    const free = clientsSentence(["reviews", "quote", "thanks"])
    expect(free).not.toMatch(/avis|devis|remerciement/)
    expect(free).toContain("pluie ou de gel")
  })

  it("ne promet les horaires que pour les relances et les offres automatiques", () => {
    expect(clientsSentence()).toContain("Les relances et les offres envoyées automatiquement partent entre 9 h et 19 h")
  })
})

describe("« Tout est à jour »", () => {
  it("jamais au-dessus d'un point après prestation en attente", () => {
    expect(source("app/admin/(dashboard)/flow/page.tsx")).toContain("manager && proposals.length === 0 && checkins.length === 0 ? <UpToDate")
  })
})

describe("écrans conformes à l'aperçu", () => {
  it("lignes de réglage visibles, progression en toutes lettres, message à copier", () => {
    expect(source("components/flow/settings-view.tsx")).toContain('<details open className="border-t border-border">')
    expect(source("components/flow/week-plan.tsx")).toContain("faite")
    expect(source("components/flow/pros-view.tsx")).toContain("Copier le message")
    expect(source("app/admin/(dashboard)/flow/clients-pros/page.tsx")).toContain("outreachDomain()")
  })
})
