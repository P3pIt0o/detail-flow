import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

/** L152 — isolation des tenants : le tenant B ne voit ni n'utilise rien du tenant A. */
const m = vi.hoisted(() => ({
  accept: vi.fn(async () => true),
  promo: vi.fn(async () => ({ id: 1, code: "BCDFGH2345" })),
  // Une seule proposition, chez le tenant 1.
  getMessage: vi.fn(async (companyId: number, id: number) =>
    companyId === 1 && id === 11 ? { id: 11, companyId: 1, kind: "gap_offer", status: "proposed", payload: { date: "2026-12-08" } } : null,
  ),
  dismiss: vi.fn(async () => true),
  // Habitudes : seul le tenant 1 a des clients.
  habits: vi.fn(async (companyId: number) =>
    companyId !== 1
      ? []
      : ["2026-08-01", "2026-09-30"].map((date, i) => ({
          bookingId: i + 1, name: "Julie", email: "julie@x.fr", phone: "", date, status: "completed",
          serviceId: 3, serviceName: "Lavage", vehicleTypeId: 10, vehicleTypeName: "Citadine", vehicleModel: "Clio",
        })),
  ),
}))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: {} }))
vi.mock("@/lib/flow/agent/settings-store", () => ({ agentSchemaReady: async () => true, isPaused: async () => false }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/admin/public-link", () => ({ humanReservationUrl: () => "" }))
vi.mock("@/lib/flow/memory/store", () => ({ getMemory: async () => null, saveMemory: async () => true }))
vi.mock("@/lib/flow/server", () => ({ getFlowProfile: async () => null }))
vi.mock("@/lib/flow/automation/send", () => ({ deliverFlowMessage: async () => ({ ok: true }) }))
vi.mock("@/lib/flow/automation/store", () => ({
  dismissProposal: m.dismiss,
  expireProposal: async () => {},
  getFlowCompany: async (id: number) => ({ id, name: "X", slug: "x", timezone: "Europe/Paris", city: null }),
  getFlowMessage: m.getMessage,
  insertFlowMessage: async () => 1,
  listOptedOut: async () => new Set<string>(),
  listProposed: async () => [],
  listQueued: async () => [],
}))
vi.mock("@/lib/flow/gaps/store", () => ({
  getGapSettings: async () => ({ mode: "ask", maxCents: 1000, perWeek: 2, paused: false }),
  loadGapAgenda: async () => ({ days: [{ date: "2026-12-08", free: 6, total: 10, places: 3 }], slots: {} }),
  listHabitRows: m.habits,
  listRecentlyOffered: async () => new Set<string>(),
  getServicePrice: async () => ({ name: "Lavage", priceCents: 8900 }),
  createPersonalPromo: m.promo,
  deactivatePromo: async () => {},
  acceptGapOffer: m.accept,
  gapDayWord: () => "demain",
  freeSlotsFor: async () => ["09:00"],
}))

import { launchGapOffer, declineGapOffer, planRecipients } from "@/lib/flow/gaps/run"
const NOW = new Date("2026-12-07T10:00:00Z")

beforeEach(() => vi.clearAllMocks())

describe("L152 — tenant B face aux données du tenant A", () => {
  it("le tenant B ne peut ni envoyer ni refuser la proposition du tenant A", async () => {
    expect((await launchGapOffer(2, 11, NOW)).ok).toBe(false)
    expect((await declineGapOffer(2, 11)).ok).toBe(false)
    expect(m.accept).not.toHaveBeenCalled()
    expect(m.promo).not.toHaveBeenCalled()
    expect(m.dismiss).not.toHaveBeenCalled()
    expect(m.getMessage).toHaveBeenCalledWith(2, 11)
  })

  it("les destinataires du tenant A n'apparaissent jamais chez le tenant B", async () => {
    const settings = { mode: "ask" as const, maxCents: 1000, perWeek: 2, paused: false }
    expect((await planRecipients(1, "Europe/Paris", "2026-12-08", 6, settings, NOW)).map((r) => r.habit.email)).toEqual(["julie@x.fr"])
    expect(await planRecipients(2, "Europe/Paris", "2026-12-08", 6, settings, NOW)).toEqual([])
    expect(m.habits).toHaveBeenLastCalledWith(2, expect.any(String))
  })

  it("identifiant invalide : refusé avant toute lecture", async () => {
    for (const bad of [0, -1, 1.5, NaN]) expect((await launchGapOffer(1, bad, NOW)).ok).toBe(false)
    expect(m.getMessage).not.toHaveBeenCalled()
  })
})

describe("L152 — `companyId` ne vient jamais du navigateur", () => {
  const actions = readFileSync("app/admin/(dashboard)/flow/point-actions.ts", "utf8")
  it("les gestes « jours creux » tirent le tenant de la session et ne lisent aucun companyId reçu", () => {
    const block = actions.slice(actions.indexOf("export async function gapSettingsAction"), actions.indexOf("export async function answerProposalAction"))
    expect(block).toContain("flowTenant()")
    expect(block).not.toMatch(/companyId|formData|searchParams|headers\(/i)
    expect(actions).toContain('requireCompanyMember(["OWNER", "ADMIN"])')
  })

  it("chaque requête SQL du store jours creux filtre par entreprise", () => {
    const store = readFileSync("lib/flow/gaps/store.ts", "utf8")
    const queries = store.split("db.execute(").slice(1)
    expect(queries.length).toBeGreaterThan(8)
    for (const q of queries) expect(q.slice(0, q.indexOf("`)") + 2)).toMatch(/"companyId"|companyId/)
  })

  it("les réglages sont validés côté serveur (valeurs hors liste refusées)", async () => {
    const { isGapMaxCents, isGapMode, isGapPerWeek } = await import("@/lib/flow/gaps/rules")
    // « Autre montant » : euros entiers de 1 à 999, en centimes.
    expect([100, 1000, 1500, 99900].map(isGapMaxCents)).toEqual([true, true, true, true])
    expect([0, -500, 50, 1550, 100000, 1000.5, NaN, "1000", null].map(isGapMaxCents)).toEqual(Array(9).fill(false))
    expect([isGapMode("auto"), isGapMode("maybe")]).toEqual([true, false])
    expect([isGapPerWeek(2), isGapPerWeek(0), isGapPerWeek(50)]).toEqual([true, false, false])
  })
})
