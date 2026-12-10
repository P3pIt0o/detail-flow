import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/** L156 — propositions : annulation 10 s, isolation des entreprises, texte modifié, droits. Sans base. */
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

type Row = { id: number; companyId: number; kind: string; status: string; contact: string; recipientName: string; payload: Record<string, unknown> }

const m = vi.hoisted(() => ({
  rows: [] as Row[],
  queries: [] as Array<{ sql: string; params: unknown[] }>,
  answered: [] as Array<{ companyId: number; id: number }>,
  dismissed: [] as Array<{ companyId: number; id: number }>,
  agendaDays: [] as unknown[],
  recipients: [] as unknown[],
  member: { tenant: { id: 1, customSiteKey: null }, isSuperAdmin: false, role: "OWNER" },
}))

const mine = (companyId: number, id: number) => m.rows.find((r) => r.companyId === companyId && r.id === id) ?? null

vi.mock("@/lib/db", () => ({
  db: {
    async execute(query: unknown) {
      const { PgDialect } = await import("drizzle-orm/pg-core")
      m.queries.push(new PgDialect().sqlToQuery(query as never))
      return { rows: [] }
    },
  },
}))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async (roles: string[]) => {
    if (!roles.includes(m.member.role)) throw new Error("forbidden")
    return m.member
  },
}))
vi.mock("@/lib/admin/nav", () => ({ showFlow: () => true }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/flow/automation/store", () => ({
  rowsOf: (r: { rows?: unknown[] }) => r.rows ?? [],
  getFlowCompany: async (id: number) => ({ id, name: `Entreprise ${id}`, slug: `e${id}`, timezone: "Europe/Paris" }),
  getFlowMessage: async (companyId: number, id: number) => mine(companyId, id),
  dismissProposal: async (companyId: number, id: number) => {
    if (!mine(companyId, id)) return false
    m.dismissed.push({ companyId, id })
    return true
  },
  expireProposal: async () => {},
  getFlowSettings: async () => ({ weatherEnabled: true, followupsEnabled: true, followupsAutoSend: false }),
  listProposed: async (companyId: number, kinds: string[]) => m.rows.filter((r) => r.companyId === companyId && kinds.includes(r.kind) && r.status === "proposed"),
}))
vi.mock("@/lib/flow/automation/run", () => ({
  answerProposal: async (companyId: number, id: number) => {
    const row = mine(companyId, id)
    if (!row || row.status !== "proposed") return { ok: false, message: "Cette proposition n'est plus disponible." }
    row.status = "sent"
    m.answered.push({ companyId, id })
    return { ok: true, message: "Message envoyé" }
  },
  getFlowBrief: async () => null,
  sendSeasonOffer: async () => ({ ok: true }),
}))
vi.mock("@/lib/flow/automation/unsubscribe", () => ({ buildFlowUnsubscribeUrl: () => "https://x.test/stop" }))
vi.mock("@/lib/flow/gaps/run", () => ({ getGapView: async () => null, launchGapOffer: async () => ({ ok: true }), declineGapOffer: async () => ({ ok: true }), planRecipients: async () => m.recipients }))
vi.mock("@/lib/flow/gaps/store", () => ({ gapDayWord: () => "mardi", getGapSettings: async () => ({}), loadGapAgenda: async () => ({ days: m.agendaDays }) }))
vi.mock("@/lib/automations/store", () => ({
  AUTOMATIONS_FEATURE: "automations",
  askTypes: async () => new Set(),
  automationSchemaReady: async () => false,
  getRules: async () => [],
  realAutomationDeps: () => ({}),
}))
vi.mock("@/lib/flow/daily/facts", () => ({ recentReviewBookings: async () => [] }))
vi.mock("@/lib/flow/calls-store", () => ({ flowSchemaReady: async () => false, flowAnswerDeps: {} }))
vi.mock("@/lib/notifications/outbox", () => ({ requestReviewNow: async () => "sent" }))
vi.mock("@/lib/notifications/review-resolver", () => ({ resolveTenantReviewLink: async () => null }))
vi.mock("@/lib/flow/lines-store", () => ({ loadLines: async () => ({ lines: { reviews: { state: "off" } }, paused: false }) }))

import { batchKeys, createUndoQueue, UNDO_MS } from "@/components/flow/proposal-list"
import { humanReservationUrl } from "@/lib/admin/public-link"
import { smsSegments } from "@/lib/automations/rules"
import { gapMessage } from "@/lib/flow/automation/messages"
import { buildGapLink, codeFromBytes } from "@/lib/flow/gaps/rules"
import { ignoreProposal, listProposals, parseProposalKey, sendProposal, type Proposal } from "@/lib/flow/proposals"
import { ignoreProposalAction, sendProposalAction } from "@/app/admin/(dashboard)/flow/propositions-actions"

const followup = (companyId: number, id: number): Row => ({
  id,
  companyId,
  kind: "followup",
  status: "proposed",
  contact: "client@example.fr",
  recipientName: "Sophie",
  payload: { serviceName: "Lavage complet", months: 3 },
})
const NOW = new Date("2026-12-07T10:00:00Z")

beforeEach(() => {
  m.rows = [followup(1, 10), followup(2, 20)]
  m.queries = []
  m.answered = []
  m.dismissed = []
  m.member = { tenant: { id: 1, customSiteKey: null }, isSuperAdmin: false, role: "OWNER" }
})

describe("L156 — « Envoyé · Annuler »", () => {
  afterEach(() => vi.useRealTimers())

  it("annuler avant 10 secondes n'appelle aucun envoi", () => {
    vi.useFakeTimers()
    const sent: string[] = []
    const q = createUndoQueue((k) => sent.push(k))
    q.add("flow:1")
    vi.advanceTimersByTime(UNDO_MS - 1)
    expect(q.cancel("flow:1")).toBe(true)
    vi.advanceTimersByTime(UNDO_MS)
    expect(sent).toEqual([])
  })

  it("part après 10 secondes, ou tout de suite si l'on quitte l'écran, une seule fois", () => {
    vi.useFakeTimers()
    const sent: string[] = []
    const q = createUndoQueue((k) => sent.push(k))
    q.add("flow:1")
    q.add("flow:1")
    vi.advanceTimersByTime(UNDO_MS)
    q.add("flow:2")
    q.flush()
    vi.advanceTimersByTime(UNDO_MS)
    expect(sent).toEqual(["flow:1", "flow:2"])
  })

  it("« Tout valider » n'inclut pas l'offre de saison", () => {
    const p = (key: string, kind: Proposal["kind"]) => ({ key, kind }) as Proposal
    expect(batchKeys([p("flow:1", "followup"), p("flow:2", "season"), p("review:3", "review")])).toEqual(["flow:1", "review:3"])
  })
})

describe("L156 — isolation des entreprises", () => {
  it("clés : seul le format attendu est accepté", () => {
    expect(parseProposalKey("flow:12")).toEqual({ source: "flow", id: 12 })
    for (const bad of ["flow:0", "flow:-1", "flow:1;drop", "autre:1", 12, null]) expect(parseProposalKey(bad)).toBeNull()
  })

  it("le tenant A ne voit que ses propositions", async () => {
    const list = await listProposals(1, NOW)
    expect(list.map((p) => p.key)).toEqual(["flow:10"])
  })

  it("le tenant B n'envoie, n'ignore ni ne modifie une proposition de A", async () => {
    expect((await sendProposal(2, "flow:10", { text: "Texte de B" }, NOW)).ok).toBe(false)
    expect((await ignoreProposal(2, "flow:10", NOW)).ok).toBe(false)
    expect((await sendProposal(2, "review:10", {}, NOW)).ok).toBe(false)
    expect(m.answered).toEqual([])
    expect(m.dismissed).toEqual([])
    expect(m.queries).toEqual([])
  })

  it("devis et remerciements : toute écriture est filtrée par l'entreprise de la session", async () => {
    await ignoreProposal(2, "auto:5", NOW)
    expect(m.queries).toHaveLength(1)
    expect(m.queries[0].sql).toContain('"companyId" = $2')
    expect(m.queries[0].params).toEqual([5, 2])
  })
})

describe("L156 — texte modifié et double validation", () => {
  it("le texte personnalisé est enregistré avec l'entreprise, sans toucher au lien de désinscription", async () => {
    expect((await sendProposal(1, "flow:10", { text: "Bonjour Sophie, on se revoit ?" }, NOW)).ok).toBe(true)
    const update = m.queries.find((q) => q.sql.includes("UPDATE flow_messages"))!
    expect(update.params).toContain(1)
    expect(String(update.params[0])).toContain("customText")
  })

  it("un texte qui coûterait un SMS de plus est refusé, rien ne part", async () => {
    const r = await sendProposal(1, "flow:10", { text: "a".repeat(480) }, NOW)
    expect(r.ok).toBe(false)
    expect(r.message).toContain("SMS de plus")
    expect(m.answered).toEqual([])
    expect(m.queries).toEqual([])
  })

  it("valider deux fois n'envoie qu'une fois", async () => {
    await sendProposal(1, "flow:10", {}, NOW)
    await sendProposal(1, "flow:10", {}, NOW)
    expect(m.answered).toEqual([{ companyId: 1, id: 10 }])
  })
})

describe("L156 — mot ajouté à l'offre jour creux", () => {
  const planned = (name: string) => ({
    habit: { name, contact: `${name}@x.fr`, vehicleLabel: "Clio", serviceId: 123456, vehicleTypeId: 654321 },
    serviceName: "Lavage",
    priceCents: 9000,
    offer: { finalCents: 8000 },
    slots: ["09:00", "14:00"],
  })
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.fr"))
  afterEach(() => vi.unstubAllEnvs())

  it("un mot accepté tient dans le message réellement envoyé, lien complet compris", async () => {
    m.rows = [{ id: 30, companyId: 1, kind: "gap_offer", status: "proposed", contact: "", recipientName: "", payload: { date: "2026-12-10" } }]
    m.agendaDays = [{ places: 1 }]
    const r = planned("Al")
    // Message tel que l'envoi le construit : lien avec prestation, véhicule, date et code promo.
    const base = {
      name: r.habit.name,
      companyName: "Entreprise 1",
      serviceName: r.serviceName,
      vehicleLabel: r.habit.vehicleLabel,
      priceCents: r.priceCents,
      finalCents: r.offer.finalCents,
      dayLabel: "mardi",
      times: r.slots,
      bookingUrl: buildGapLink(humanReservationUrl("e1", process.env.NEXT_PUBLIC_ROOT_DOMAIN), {
        serviceId: r.habit.serviceId,
        vehicleTypeId: r.habit.vehicleTypeId,
        date: "2026-12-10",
        code: codeFromBytes(new Uint8Array(16)),
      }),
      unsubscribeUrl: "https://x.test/stop",
    }
    const note = "a".repeat(30)
    let accepted = 0
    // Nom de prestation de longueur croissante : la limite d'un SMS est franchie à coup sûr.
    for (let n = 1; n <= 170; n++) {
      const serviceName = "L".repeat(n)
      m.recipients = [{ ...r, serviceName }]
      if (!(await sendProposal(1, "flow:30", { text: note }, NOW)).ok) continue
      accepted++
      const sent = { ...base, serviceName }
      expect(smsSegments(gapMessage({ ...sent, note }).text)).toBeLessThanOrEqual(smsSegments(gapMessage(sent).text))
    }
    expect(accepted).toBeGreaterThan(0)
  })

  it("vérifié chez tous les destinataires, pas seulement le premier", async () => {
    m.rows = [{ id: 30, companyId: 1, kind: "gap_offer", status: "proposed", contact: "", recipientName: "", payload: { date: "2026-12-10" } }]
    m.agendaDays = [{ places: 2 }]
    // Longueurs croissantes : le premier destinataire seul ne suffit pas à juger le mot.
    const long = planned("Jean-Baptiste-Alexandre de la Rochefoucauld")
    const note = "a".repeat(30)
    let seen = 0
    for (let n = 1; n <= 170; n++) {
      const first = { ...planned("Al"), serviceName: "L".repeat(n) }
      m.recipients = [first]
      const alone = (await sendProposal(1, "flow:30", { text: note }, NOW)).ok
      m.recipients = [first, { ...long, serviceName: first.serviceName }]
      const both = (await sendProposal(1, "flow:30", { text: note }, NOW)).ok
      if (alone && !both) seen++
    }
    expect(seen).toBeGreaterThan(0)
  })
})

describe("L156 — droits des actions", () => {
  it("un employé est refusé", async () => {
    m.member = { ...m.member, role: "EMPLOYEE" }
    await expect(sendProposalAction("flow:10")).rejects.toThrow()
    await expect(ignoreProposalAction("flow:10")).rejects.toThrow()
    expect(m.answered).toEqual([])
  })

  it("en assistance, rien n'est envoyé ni ignoré", async () => {
    m.member = { ...m.member, isSuperAdmin: true }
    expect((await sendProposalAction("flow:10")).ok).toBe(false)
    expect((await ignoreProposalAction("flow:10")).ok).toBe(false)
    expect(m.answered).toEqual([])
    expect(m.dismissed).toEqual([])
  })

  it("l'entreprise vient de la session : le gérant de B ne peut pas agir sur A", async () => {
    m.member = { ...m.member, tenant: { id: 2, customSiteKey: null } }
    expect((await sendProposalAction("flow:10")).ok).toBe(false)
    expect(m.answered).toEqual([])
  })
})
