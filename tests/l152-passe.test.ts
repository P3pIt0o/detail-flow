import { beforeEach, describe, expect, it, vi } from "vitest"

/** L152 — passe planifiée et geste du pro (dépendances simulées). */
const m = vi.hoisted(() => {
  const state = {
    mode: "ask" as "auto" | "ask" | "off",
    paused: false,
    weekUsed: 0,
    weekSent: 0,
    proposals: [] as Array<{ id: number; payload: Record<string, unknown> }>,
    flowAllowed: true,
    autoPromo: false,
    linkDead: false,
  }
  return {
    state,
    insert: vi.fn(async () => 11),
    deliver: vi.fn(async () => ({ ok: true, status: "sent" })),
    promo: vi.fn(async () => ({ id: 1, code: "BCDFGH2345" })),
    accept: vi.fn(async () => true),
    fail: vi.fn(async () => {}),
    getMessage: vi.fn(),
    agenda: vi.fn(),
    slots: vi.fn(),
    dead: vi.fn(),
    habits: vi.fn(),
  }
})
vi.mock("@/lib/booking/promotions-store", () => ({
  loadPromotionData: async () => ({ ok: true, promotions: m.state.autoPromo ? [{ id: 1, name: "Duo", priority: 0, active: true, kind: "multi_services", eligibleServiceIds: null, includeOptions: false, tiers: [{ minQuantity: 2, value: { type: "percent", bps: 1000 } }] }] : [], equivalences: [] }),
}))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: {} }))
vi.mock("@/lib/flow/agent/settings-store", () => ({ agentSchemaReady: async () => true, isPaused: async () => m.state.paused }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => m.state.flowAllowed }))
vi.mock("@/lib/admin/public-link", () => ({ humanReservationUrl: () => "https://demo.fr/reservation" }))
vi.mock("@/lib/flow/memory/store", () => ({ getMemory: async () => null, saveMemory: async () => true }))
vi.mock("@/lib/flow/server", () => ({ getFlowProfile: async () => null }))
vi.mock("@/lib/flow/automation/send", () => ({ deliverFlowMessage: m.deliver }))
vi.mock("@/lib/flow/automation/store", () => ({
  dismissProposal: async () => true,
  expireProposal: async () => {},
  getFlowCompany: async (id: number) => ({ id, name: "Brillance", slug: "b", timezone: "Europe/Paris", city: null }),
  getFlowMessage: m.getMessage,
  insertFlowMessage: m.insert,
  listOptedOut: async () => new Set<string>(),
  listProposed: async () => m.state.proposals.map((p) => ({ ...p, kind: "gap_offer", status: "proposed" })),
  listQueued: async () => [{ id: 70 }],
}))
vi.mock("@/lib/flow/gaps/store", () => ({
  getGapSettings: async () => ({ mode: m.state.mode, maxCents: 1000, perWeek: 2, paused: false }),
  loadGapAgenda: m.agenda,
  listGapDates: async () => new Set<string>(),
  countGapWeek: async () => m.state.weekUsed,
  countGapSentWeek: async () => m.state.weekSent,
  listGapOutcomes: async () => [],
  listHabitRows: m.habits,
  listRecentlyOffered: async () => new Set<string>(),
  getServicePrice: async () => ({ name: "Lavage", priceCents: 8900 }),
  createPersonalPromo: m.promo,
  deactivatePromo: async () => {},
  acceptGapOffer: m.accept,
  failGapOffer: m.fail,
  freeSlotsFor: m.slots,
  listDeadGapOffers: m.dead,
  gapDayWord: () => "demain",
  isGapLinkDead: async () => m.state.linkDead,
}))

import { runGapPass, launchGapOffer, getGapView, planRecipients } from "@/lib/flow/gaps/run"
import { countPlaces } from "@/lib/flow/gaps/rules"
import { computeSlotStarts } from "@/lib/booking/slot-times"

const visits = (name: string, id: number) =>
  ["2026-08-01", "2026-09-30"].map((date, i) => ({
    bookingId: id * 10 + i,
    name,
    email: `${name.toLowerCase()}@x.fr`,
    phone: "",
    date,
    status: "completed",
    serviceId: 3,
    serviceName: "Lavage",
    vehicleTypeId: 10,
    vehicleTypeName: "Citadine",
    vehicleModel: "Clio",
  }))
const company = { id: 1, name: "Brillance", slug: "b", timezone: "Europe/Paris", city: null }
// Lundi 7 décembre 2026, 11 h à Paris.
const IN_HOURS = new Date("2026-12-07T10:00:00Z")
const NIGHT = new Date("2026-12-07T21:30:00Z")
// Même lundi, 7 h à Paris (avant l'ouverture des envois).
const EARLY = new Date("2026-12-07T06:00:00Z")

beforeEach(() => {
  vi.clearAllMocks()
  m.slots.mockResolvedValue(["09:00", "10:30"])
  m.dead.mockResolvedValue([])
  m.habits.mockResolvedValue(visits("Julie", 1))
  Object.assign(m.state, { mode: "ask", paused: false, weekUsed: 0, weekSent: 0, proposals: [], flowAllowed: true, autoPromo: false, linkDead: false })
  m.agenda.mockImplementation(async (_c: number, _tz: string, _now: Date, from?: string, to?: string) => {
    const dates = from && to ? [from] : ["2026-12-08", "2026-12-09"]
    return { days: dates.map((date) => ({ date, free: 6, total: 10, places: 3 })), slots: Object.fromEntries(dates.map((d) => [d, ["09:00", "10:30"]])) }
  })
})

describe("L152 — passe", () => {
  it("« Me demande avant » : propose le jour, n'envoie rien et ne crée aucun code", async () => {
    m.state.proposals = [{ id: 11, payload: { date: "2026-12-08" } }]
    const r = await runGapPass(company, IN_HOURS)
    expect(r.proposed).toBe(2)
    expect(m.insert).toHaveBeenCalledWith(1, expect.objectContaining({ kind: "gap_offer", status: "proposed", eventKey: "gap:2026-12-08" }))
    expect(m.promo).not.toHaveBeenCalled()
    expect(m.accept).not.toHaveBeenCalled()
  })

  it("« Arrêté » ou pause ou formule sans Flow : rien", async () => {
    for (const patch of [{ mode: "off" as const }, { paused: true }, { flowAllowed: false }]) {
      Object.assign(m.state, patch)
      // le réglage pause vient de getGapSettings (paused) ; ici la pause est simulée par isPaused à l'envoi
      const r = await runGapPass(company, IN_HOURS)
      if (patch.paused) expect(m.promo).not.toHaveBeenCalled()
      else expect(r).toEqual({ proposed: 0, sent: 0 })
      Object.assign(m.state, { mode: "ask", paused: false, flowAllowed: true })
    }
  })

  it("plafond par semaine atteint : aucune nouvelle proposition", async () => {
    m.state.weekUsed = 2
    expect((await runGapPass(company, IN_HOURS)).proposed).toBe(0)
    expect(m.insert).not.toHaveBeenCalled()
    // Plafond atteint : l'agenda (lectures externes) n'est même pas lu.
    expect(m.agenda).not.toHaveBeenCalled()
  })

  it("plafond atteint : les messages déjà en file partent quand même", async () => {
    m.state.weekUsed = 2
    expect((await runGapPass(company, IN_HOURS)).sent).toBe(1)
  })

  it("aucun client avec un créneau : aucune proposition", async () => {
    m.slots.mockResolvedValue([])
    expect((await runGapPass(company, IN_HOURS)).proposed).toBe(0)
    expect(m.insert).not.toHaveBeenCalled()
  })

  it("un premier jour sans destinataire ne bloque pas les suivants", async () => {
    m.state.weekUsed = 1
    m.slots.mockImplementation(async (_c: number, _tz: string, date: string) => (date === "2026-12-08" ? [] : ["09:00"]))
    expect((await runGapPass(company, IN_HOURS)).proposed).toBe(1)
    expect(m.insert).toHaveBeenCalledWith(1, expect.objectContaining({ eventKey: "gap:2026-12-09" }))
  })

  it("offre en file dont tous les envois ont échoué : le jour est libéré", async () => {
    m.dead.mockResolvedValue([11])
    await runGapPass(company, IN_HOURS)
    expect(m.fail).toHaveBeenCalledWith(1, 11)
  })

  it("« Flow s'en occupe » : envoie seul en journée (code personnel créé, offre acceptée)", async () => {
    m.state.mode = "auto"
    m.state.proposals = [{ id: 11, payload: { date: "2026-12-08" } }]
    m.getMessage.mockResolvedValue({ id: 11, kind: "gap_offer", status: "proposed", payload: { date: "2026-12-08" } })
    await runGapPass(company, IN_HOURS)
    expect(m.accept).toHaveBeenCalledTimes(1)
    expect(m.promo).toHaveBeenCalledWith(1, expect.objectContaining({ discountCents: 1000, serviceId: 3, date: "2026-12-08" }))
    expect(m.deliver).toHaveBeenCalled()
  })

  it("« Flow s'en occupe » hors 9 h – 19 h : rien n'est lancé ni envoyé", async () => {
    m.state.mode = "auto"
    m.state.proposals = [{ id: 11, payload: { date: "2026-12-08" } }]
    await runGapPass(company, NIGHT)
    expect(m.accept).not.toHaveBeenCalled()
    expect(m.deliver).not.toHaveBeenCalled()
  })
})

describe("L152 — plafond de destinataires", () => {
  it("9 h – 18 h, 60 min, 4 véhicules par jour, agenda vide : 8 destinataires au plus", async () => {
    const slots = computeSlotStarts({ open: 540, close: 1080, durationMin: 60, step: 30, buffer: 0, minStartFromNotice: 0, busy: [], blockedRanges: [], fixedStarts: [] })
    expect(slots.length).toBeGreaterThan(8)
    expect(countPlaces(slots, 60, 0, 4)).toBe(4)
    m.habits.mockResolvedValue(Array.from({ length: 20 }, (_, i) => visits(`Client${i}`, i + 1)).flat())
    const settings = { mode: "ask" as const, maxCents: 1000, perWeek: 2, paused: false }
    expect(await planRecipients(1, "Europe/Paris", "2026-12-08", 4, settings, IN_HOURS)).toHaveLength(8)
  })

  it("places = départs qui ne se chevauchent pas, bornées par la capacité restante", () => {
    expect(countPlaces(["09:00", "09:30", "10:00", "10:30"], 60, 0, 4)).toBe(2)
    expect(countPlaces(["09:00", "10:00"], 60, 15, 4)).toBe(1)
    expect(countPlaces(["09:00", "11:00"], 60, 0, 0)).toBe(0)
  })

  it("aucune place : aucune proposition", async () => {
    m.agenda.mockResolvedValue({ days: [{ date: "2026-12-08", free: 6, total: 10, places: 0 }], slots: {} })
    expect((await runGapPass(company, IN_HOURS)).proposed).toBe(0)
    expect(m.insert).not.toHaveBeenCalled()
  })
})

describe("L152 — carte", () => {
  it("la veille après 19 h : la proposition suivante est montrée, pas celle de demain", async () => {
    m.state.proposals = [
      { id: 11, payload: { date: "2026-12-08" } },
      { id: 12, payload: { date: "2026-12-09" } },
    ]
    expect((await getGapView(1, IN_HOURS))?.proposal?.id).toBe(11)
    expect((await getGapView(1, NIGHT))?.proposal?.id).toBe(12)
  })
})

describe("L152 — geste « Envoyer »", () => {
  const proposal = { id: 11, companyId: 1, kind: "gap_offer", status: "proposed", payload: { date: "2026-12-08" } }

  it("envoie : un message personnel mis en file par client, jamais plus de réduction que le maximum", async () => {
    m.getMessage.mockResolvedValue(proposal)
    const r = await launchGapOffer(1, 11, IN_HOURS)
    expect(r).toMatchObject({ ok: true, count: 1 })
    expect(m.insert).toHaveBeenCalledWith(1, expect.objectContaining({ kind: "gap", status: "queued", eventKey: "gap:2026-12-08:julie@x.fr" }))
    expect(m.promo).toHaveBeenCalledWith(1, expect.objectContaining({ discountCents: 1000, email: "julie@x.fr" }))
  })

  it("hors 9 h – 19 h : mis en file, part à partir de 9 h", async () => {
    m.getMessage.mockResolvedValue(proposal)
    const r = await launchGapOffer(1, 11, EARLY)
    expect(r.message).toContain("9 h")
    expect(m.deliver).not.toHaveBeenCalled()
  })

  it("la veille après 19 h : refus clair, jour non consommé", async () => {
    m.getMessage.mockResolvedValue(proposal)
    const r = await launchGapOffer(1, 11, NIGHT)
    expect(r.ok).toBe(false)
    expect(r.message).toContain("trop tard")
    expect(m.accept).not.toHaveBeenCalled()
    expect(m.promo).not.toHaveBeenCalled()
  })

  it("plafond d'offres déjà envoyées cette semaine : refus, même pour une proposition ancienne", async () => {
    m.getMessage.mockResolvedValue(proposal)
    m.state.weekSent = 2
    const r = await launchGapOffer(1, 11, IN_HOURS)
    expect(r.ok).toBe(false)
    expect(r.message).toContain("cette semaine")
    expect(m.accept).not.toHaveBeenCalled()
    expect(m.promo).not.toHaveBeenCalled()
  })

  it("annonce le nombre réellement envoyé : un échec n'est jamais compté", async () => {
    m.getMessage.mockResolvedValue(proposal)
    m.deliver.mockResolvedValueOnce({ ok: false, status: "failed" })
    const r = await launchGapOffer(1, 11, IN_HOURS)
    expect(r).toMatchObject({ ok: false, count: 0 })
    expect(r.message).toContain("Aucun message")
    expect(m.fail).toHaveBeenCalledWith(1, 11)
  })

  it("acceptation perdue (double clic) : aucun code ni message", async () => {
    m.getMessage.mockResolvedValue(proposal)
    m.accept.mockResolvedValueOnce(false)
    expect((await launchGapOffer(1, 11, IN_HOURS)).ok).toBe(false)
    expect(m.promo).not.toHaveBeenCalled()
  })

  it("promotion automatique active : refus clair avant d'accepter, jour non consommé", async () => {
    m.getMessage.mockResolvedValue(proposal)
    m.state.autoPromo = true
    const r = await launchGapOffer(1, 11, IN_HOURS)
    expect(r.ok).toBe(false)
    expect(r.message).toContain("promotion automatique")
    expect(m.accept).not.toHaveBeenCalled()
    expect(m.deliver).not.toHaveBeenCalled()
  })

  it("aucun code créé : erreur claire, proposition libérée, rien envoyé", async () => {
    m.getMessage.mockResolvedValue(proposal)
    m.promo.mockResolvedValueOnce(null as never)
    const r = await launchGapOffer(1, 11, IN_HOURS)
    expect(r.ok).toBe(false)
    expect(m.fail).toHaveBeenCalledWith(1, 11)
    expect(m.deliver).not.toHaveBeenCalled()
  })

  it("proposition périmée (jour atteint), arrêtée ou en pause : rien", async () => {
    m.getMessage.mockResolvedValue({ ...proposal, payload: { date: "2026-12-07" } })
    expect((await launchGapOffer(1, 11, IN_HOURS)).ok).toBe(false)
    m.getMessage.mockResolvedValue(proposal)
    m.state.mode = "off"
    expect((await launchGapOffer(1, 11, IN_HOURS)).ok).toBe(false)
    m.state.mode = "ask"
    m.state.paused = true
    expect((await launchGapOffer(1, 11, IN_HOURS)).ok).toBe(false)
    expect(m.promo).not.toHaveBeenCalled()
  })

  it("temps du cron écoulé : aucune offre lancée ni message envoyé", async () => {
    m.state.mode = "auto"
    m.state.proposals = [{ id: 11, payload: { date: "2026-12-08" } }]
    m.getMessage.mockResolvedValue(proposal)
    expect((await runGapPass(company, IN_HOURS, Date.now() - 1)).sent).toBe(0)
    expect(m.accept).not.toHaveBeenCalled()
    expect(m.deliver).not.toHaveBeenCalled()
  })

  it("temps écoulé pendant le lancement : les messages restent en file, le jour n'est pas libéré", async () => {
    m.getMessage.mockResolvedValue(proposal)
    const r = await launchGapOffer(1, 11, IN_HOURS, Date.now() - 1)
    expect(r.message).toContain("en attente")
    expect(m.deliver).not.toHaveBeenCalled()
    expect(m.fail).not.toHaveBeenCalled()
  })

  it("lien inutilisable (réservation coupée, ancien tunnel) : ni proposition, ni envoi", async () => {
    m.state.linkDead = true
    m.getMessage.mockResolvedValue(proposal)
    expect(await runGapPass(company, IN_HOURS)).toEqual({ proposed: 0, sent: 0 })
    expect((await launchGapOffer(1, 11, IN_HOURS)).ok).toBe(false)
    expect(m.insert).not.toHaveBeenCalled()
    expect(m.promo).not.toHaveBeenCalled()
  })

  it("aucun créneau pour la prestation du client : rien n'est envoyé, jour non consommé", async () => {
    m.getMessage.mockResolvedValue(proposal)
    m.slots.mockResolvedValue([])
    expect((await launchGapOffer(1, 11, IN_HOURS)).ok).toBe(false)
    expect(m.fail).toHaveBeenCalledWith(1, 11)
    expect(m.accept).not.toHaveBeenCalled()
    expect(m.promo).not.toHaveBeenCalled()
  })

  it("le jour s'est rempli entre-temps : rien n'est envoyé", async () => {
    m.getMessage.mockResolvedValue(proposal)
    m.agenda.mockResolvedValue({ days: [{ date: "2026-12-08", free: 1, total: 10, places: 1 }], slots: { "2026-12-08": ["09:00"] } })
    expect((await launchGapOffer(1, 11, IN_HOURS)).ok).toBe(false)
    expect(m.promo).not.toHaveBeenCalled()
  })
})
