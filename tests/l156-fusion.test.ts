import { beforeEach, describe, expect, it, vi } from "vitest"

/** Fusion L156 + L153 : accroche du pro, proposition au rythme sur Aujourd'hui, accord par la ligne. Sans base. */
vi.mock("server-only", () => ({}))

const m = vi.hoisted(() => ({
  modes: new Map<number, Record<string, unknown>>(),
  rows: [] as Array<Record<string, unknown> & { id: number; companyId: number; kind: string; status: string; payload: Record<string, unknown> }>,
  updates: [] as Array<{ sql: string; params: unknown[] }>,
  answered: [] as number[],
  discount: 1000,
  slot: true,
}))

vi.mock("@/lib/db", () => ({
  db: {
    async execute(query: unknown) {
      const { PgDialect } = await import("drizzle-orm/pg-core")
      const q = new PgDialect().sqlToQuery(query as never)
      const company = Number(q.params[q.params.length - 1])
      if (q.sql.includes("SELECT modes, paused")) return { rows: [{ modes: m.modes.get(company) ?? {}, paused: false }] }
      if (q.sql.includes("SET modes = modes ||")) m.modes.set(company, { ...m.modes.get(company), ...JSON.parse(String(q.params[0])) })
      if (q.sql.includes("UPDATE flow_messages")) m.updates.push(q)
      return { rows: [] }
    },
  },
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true, FEATURE_LOCKED_MESSAGE: "Non inclus." }))
vi.mock("@/lib/brand", () => ({ outreachDomain: () => null }))
vi.mock("@/lib/flow/social/config", () => ({ isSocialPublishingConfigured: () => true }))
vi.mock("@/lib/flow/automation/store", () => ({
  rowsOf: (r: { rows?: unknown[] }) => r.rows ?? [],
  getFlowSettings: async () => ({ weatherEnabled: true, followupsEnabled: true, followupsAutoSend: false }),
  getFlowCompany: async (id: number) => ({ id, name: "Atelier", slug: "atelier", timezone: "Europe/Paris" }),
  getFlowMessage: async (companyId: number, id: number) => m.rows.find((r) => r.companyId === companyId && r.id === id) ?? null,
  listProposed: async (companyId: number, kinds: string[]) => m.rows.filter((r) => r.companyId === companyId && kinds.includes(r.kind)),
  expireProposal: async () => {},
  dismissProposal: async () => false,
}))
vi.mock("@/lib/flow/automation/run", () => ({
  answerProposal: async (_c: number, id: number) => (m.answered.push(id), { ok: true }),
  getFlowBrief: async () => null,
  sendSeasonOffer: async () => ({ ok: true }),
}))
vi.mock("@/lib/flow/automation/unsubscribe", () => ({ buildFlowUnsubscribeUrl: () => "https://x.test/stop" }))
vi.mock("@/lib/flow/gaps/run", () => ({ getGapView: async () => null, launchGapOffer: async () => ({ ok: true }), declineGapOffer: async () => ({ ok: true }), planRecipients: async () => [] }))
vi.mock("@/lib/flow/gaps/store", () => ({
  gapDayWord: () => "jeudi",
  getGapSettings: async () => ({ mode: "ask", maxSet: m.discount > 0, maxCents: m.discount }),
  getServicePrice: async () => ({ priceCents: 8900, durationMin: 60 }),
  loadGapAgenda: async () => ({ days: [{ date: "2026-12-10" }], slots: m.slot ? { "2026-12-10": ["10:00", "14:00"] } : {} }),
  saveGapSettings: async () => ({ ok: true }),
}))
vi.mock("@/lib/booking/promotions-store", () => ({ loadPromotionData: async () => ({}) }))
vi.mock("@/lib/flow/gaps/rules", async (original) => ({ ...(await original<typeof import("@/lib/flow/gaps/rules")>()), gapBlockReason: () => null }))
vi.mock("@/lib/automations/store", () => ({
  AUTOMATIONS_FEATURE: "automations",
  askTypes: async () => new Set(),
  automationSchemaReady: async () => false,
  getRules: async () => [],
  realAutomationDeps: () => ({}),
}))
vi.mock("@/lib/automations/service", () => ({ saveAutomationRule: async () => ({ ok: true }) }))
vi.mock("@/lib/flow/agent/apply-mode", () => ({ applyMode: async () => ({ ok: true }) }))
vi.mock("@/lib/flow/agent/results", () => ({ loadResultCounts: async () => ({ followupCents: 0, gapCents: 0 }) }))
vi.mock("@/lib/flow/conso-store", () => ({ isConsoEnabled: async () => true, setConsoEnabled: async () => true }))
vi.mock("@/lib/flow/store", () => ({ PRODUCTS_FEATURE: "products" }))
vi.mock("@/lib/flow/social/store", () => ({ cancelFlowPosts: async () => {} }))
vi.mock("@/lib/flow/calls-store", () => ({ flowSchemaReady: async () => false, getFlowSettings: async () => null, flowAnswerDeps: {} }))
vi.mock("@/lib/flow/calls", () => ({ autoYesQuestions: () => [] }))
vi.mock("@/lib/flow/server", () => ({ getFlowProfile: async () => null }))
vi.mock("@/lib/flow/memory/store", () => ({ getMemory: async () => null }))
vi.mock("@/lib/flow/daily/facts", () => ({ recentReviewBookings: async () => [] }))
vi.mock("@/lib/notifications/outbox", () => ({ requestReviewNow: async () => "sent" }))
vi.mock("@/lib/notifications/review-resolver", () => ({ resolveTenantReviewLink: async () => null }))

import { rhythmMessage } from "@/lib/flow/automation/messages"
import { applyPreset, finishSetup, setLine } from "@/lib/flow/lines-store"
import { listProposals, sendProposal } from "@/lib/flow/proposals"

const NOW = new Date("2026-12-07T10:00:00Z")
const rhythm = {
  id: 10,
  companyId: 1,
  kind: "followup",
  status: "proposed",
  contact: "julie@example.fr",
  recipientName: "Julie",
  serviceId: 3,
  payload: { rhythm: true, rhythmDays: 45, serviceName: "Lavage complet", vehicleTypeId: 2, vehicleLabel: "" },
}

beforeEach(() => {
  m.modes.clear()
  m.rows = [rhythm]
  m.updates = []
  m.answered = []
  m.discount = 1000
  m.slot = true
  vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.fr")
})

describe("accroche réécrite et relance au rythme", () => {
  it("le message garde les créneaux et le lien avec le code après l'accroche du pro", () => {
    const text = rhythmMessage({
      name: "Julie",
      companyName: "Atelier",
      serviceName: "Lavage complet",
      vehicleLabel: "",
      dayLabel: "jeudi",
      times: ["10:00", "14:00"],
      price: { priceCents: 8900, finalCents: 7900 },
      bookingUrl: "https://x.test/r?promo=ABC",
      unsubscribeUrl: "https://x.test/stop",
      intro: "Coucou Julie",
    }).text
    expect(text).toContain("Coucou Julie. Il me reste jeudi à 10:00 ou 14:00.")
    expect(text).toContain("79 € au lieu de 89 €")
    expect(text).toContain("Réservez ici : https://x.test/r?promo=ABC")
    expect(text).not.toContain("c'est le moment")
  })

  it("seule l'accroche est enregistrée, jamais un texte qui remplacerait le message", async () => {
    expect((await sendProposal(1, "flow:10", { text: "Coucou Julie !" }, NOW)).ok).toBe(true)
    expect(String(m.updates[0].params[0])).toBe(JSON.stringify({ customIntro: "Coucou Julie !" }))
    expect(m.updates[0].params).toContain(1)
  })

  it("une accroche qui coûterait un SMS de plus est refusée, rien ne part", async () => {
    const r = await sendProposal(1, "flow:10", { text: "a".repeat(400) }, NOW)
    expect(r.ok).toBe(false)
    expect(r.message).toContain("SMS de plus")
    expect(m.answered).toEqual([])
    expect(m.updates).toEqual([])
  })

  it("le tenant B ne voit ni ne modifie la relance de A", async () => {
    expect(await listProposals(2, NOW)).toEqual([])
    expect((await sendProposal(2, "flow:10", { text: "Texte de B" }, NOW)).ok).toBe(false)
    expect(m.updates).toEqual([])
  })
})

describe("onglet Aujourd'hui : relance au rythme", () => {
  it("sa raison, son accroche, la suite ajoutée et la réduction", async () => {
    const [p] = await listProposals(1, NOW)
    expect(p.why).toBe("vient d'habitude tous les 45 jours")
    expect(p.editable).toBe("intro")
    expect(p.example).toBe("Bonjour Julie, c'est le moment pour votre Lavage complet.")
    expect(p.tail).toContain("Il me reste jeudi à 10:00 ou 14:00.")
    expect(p.tail).toContain("promo=")
    expect(p.info).toContain("10 €")
    expect(JSON.stringify(p)).not.toContain("NaN")
  })

  it("sans créneau libre : dit clairement, aucun faux message", async () => {
    m.slot = false
    const [p] = await listProposals(1, NOW)
    expect(p.example).toBeNull()
    expect(p.info).toContain("Aucun créneau libre")
  })
})

describe("accord d'envoi de la relance au rythme", () => {
  it("« Tout seul » sur la ligne l'enregistre avec la réduction affichée, pour cette entreprise seule", async () => {
    await setLine(1, "followups", "auto")
    expect(m.modes.get(1)).toMatchObject({ rhythm: "auto", rhythmCents: 1000 })
    expect(m.modes.get(2)).toBeUndefined()
  })

  it("ni un mode ni la mise en route ne le donnent", async () => {
    await applyPreset(1, "autonomous")
    await applyPreset(1, "balanced")
    await finishSetup(2, { pros: "no", clients: "auto", instagram: "no" })
    expect(m.modes.get(1)?.rhythm).toBeUndefined()
    expect(m.modes.get(2)?.rhythm).toBeUndefined()
  })

  it("quitter « Tout seul » le retire : un mode ne le fait pas revenir", async () => {
    await setLine(1, "followups", "auto")
    await setLine(1, "followups", "ask")
    expect(m.modes.get(1)?.rhythm).toBe("ask")
    await applyPreset(1, "autonomous")
    expect(m.modes.get(1)?.rhythm).toBe("ask")
  })

  it("la ligne du stock note toujours le choix", async () => {
    await setLine(1, "stock", "off")
    expect(m.modes.get(1)).toMatchObject({ products: "off" })
  })
})
