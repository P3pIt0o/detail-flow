import { beforeEach, describe, expect, it, vi } from "vitest"

/** L152 — envoi d'une offre personnelle (message, canal, crédits, désinscription, arrêt). */
const m = vi.hoisted(() => ({
  smsAllowed: true,
  smsLeft: 5,
  optedOut: false,
  mode: "ask" as "auto" | "ask" | "off",
  slots: ["09:00", "10:30", "15:00"],
  row: null as unknown,
  habitRows: [] as unknown[],
  linkDead: false,
  sendSms: vi.fn(async () => ({ ok: true, id: "s1" })),
  sendEmail: vi.fn(async () => ({ ok: true, id: "e1" })),
  finish: vi.fn(async () => {}),
  debit: vi.fn(async () => true),
  promo: { ok: true, promotions: [] as unknown[], equivalences: [] as unknown[] } as { ok: boolean; promotions?: unknown[]; equivalences?: unknown[] },
}))
vi.mock("@/lib/booking/promotions-store", () => ({ loadPromotionData: async () => m.promo }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: {} }))
vi.mock("@/lib/flow/agent/settings-store", () => ({ agentSchemaReady: async () => true, getAgentSettings: async () => ({}), isPaused: async () => false }))
vi.mock("@/lib/sms/send", () => ({ sendSms: m.sendSms }))
vi.mock("@/lib/email/send", () => ({ sendEmail: m.sendEmail }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => m.smsAllowed }))
vi.mock("@/lib/admin/public-link", () => ({ humanReservationUrl: () => "https://demo.fr/reservation" }))
vi.mock("@/lib/flow/automation/unsubscribe", () => ({ buildFlowUnsubscribeUrl: () => "https://demo.fr/stop" }))
vi.mock("@/lib/flow/automation/store", () => ({
  claimFlowMessage: async () => m.row,
  finishFlowMessage: m.finish,
  getFlowCompany: async () => ({ id: 1, name: "Brillance Auto", slug: "brillance", timezone: "Europe/Paris", city: null }),
  getOfferedSmsLeft: async () => m.smsLeft,
  isOptedOut: async () => m.optedOut,
  debitOneSms: m.debit,
  hasRecentFollowupSent: async () => false,
  getConfirmedVisit: async () => null,
}))
vi.mock("@/lib/flow/gaps/store", () => ({
  getGapSettings: async () => ({ mode: m.mode, maxCents: 1000, perWeek: 2, paused: false }),
  freeSlotsFor: async () => m.slots,
  gapDayWord: () => "demain",
  listHabitRows: async () => m.habitRows,
  isGapLinkDead: async () => m.linkDead,
}))

import { deliverFlowMessage } from "@/lib/flow/automation/send"
const NOW = new Date("2026-12-07T10:00:00Z")

function gapRow(over: Record<string, unknown> = {}, payload: Record<string, unknown> = {}) {
  return {
    id: 7,
    companyId: 1,
    kind: "gap",
    status: "sending",
    bookingId: null,
    serviceId: 3,
    contact: "julie@x.fr",
    recipientName: "Julie Martin",
    recipientEmail: "julie@x.fr",
    recipientPhone: "0612345678",
    createdAt: NOW,
    payload: {
      date: "2026-12-08",
      serviceName: "Lavage complet",
      vehicleTypeId: 10,
      vehicleLabel: "de la Clio",
      priceCents: 8900,
      finalCents: 7900,
      code: "BCDFGH2345",
      ...payload,
    },
    ...over,
  }
}

beforeEach(() => {
  m.smsAllowed = true
  m.smsLeft = 5
  m.optedOut = false
  m.mode = "ask"
  m.slots = ["09:00", "10:30", "15:00"]
  m.row = gapRow()
  m.habitRows = []
  m.linkDead = false
  m.promo = { ok: true, promotions: [], equivalences: [] }
  vi.clearAllMocks()
})

const send = () => deliverFlowMessage(1, 7, ["queued"], ["gap"], NOW)

describe("L152 — message", () => {
  it("sans modèle saisi : pas de complément ni d'espace en trop", async () => {
    m.row = gapRow({}, { vehicleLabel: "" })
    expect(await send()).toEqual({ ok: true, status: "sent" })
    expect((m.sendSms.mock.calls[0] as unknown as [{ message: string }])[0].message).toContain("votre Lavage complet, à 79 €")
  })

  it("texte de la fiche : vouvoiement, prix réduit et prix normal, 2 créneaux, lien personnel", async () => {
    expect(await send()).toEqual({ ok: true, status: "sent" })
    const text = (m.sendSms.mock.calls[0] as unknown as [{ message: string }])[0].message
    expect(text).toContain("Bonjour Julie, votre Lavage complet de la Clio, à 79 € au lieu de 89 € demain. Il me reste 09:00 ou 10:30. Réservez ici : https://demo.fr/reservation?")
    const link = new URL(text.match(/https:\/\/demo\.fr\/reservation\?\S+/)![0])
    expect(Object.fromEntries(link.searchParams)).toEqual({ service: "3", vehicle: "10", date: "2026-12-08", promo: "BCDFGH2345" })
    expect(text).toContain("Ne plus recevoir")
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(text).not.toMatch(/\bIA\b|intelligence artificielle/i)
  })

  it("SMS débité d'un crédit après envoi réussi", async () => {
    await send()
    expect(m.debit).toHaveBeenCalledTimes(1)
    expect(m.finish).toHaveBeenCalledWith(1, 7, expect.objectContaining({ status: "sent", channel: "sms" }))
  })
})

describe("L152 — canal et crédits", () => {
  it("plus de crédit SMS offert : e-mail, jamais de dépassement", async () => {
    m.smsLeft = 0
    expect((await send()).ok).toBe(true)
    expect(m.sendSms).not.toHaveBeenCalled()
    expect(m.sendEmail).toHaveBeenCalledTimes(1)
    expect(m.debit).not.toHaveBeenCalled()
  })
  it("ni crédit ni e-mail : rien n'est envoyé, aucun débit", async () => {
    m.smsLeft = 0
    m.row = gapRow({ recipientEmail: "" })
    expect(await send()).toMatchObject({ ok: false, reason: "no_contact" })
    expect(m.sendSms).not.toHaveBeenCalled()
    expect(m.sendEmail).not.toHaveBeenCalled()
    expect(m.debit).not.toHaveBeenCalled()
  })
  it("pas de mobile : e-mail", async () => {
    m.row = gapRow({ recipientPhone: "0112345678" })
    await send()
    expect(m.sendEmail).toHaveBeenCalledTimes(1)
  })
  it("échec d'envoi du SMS : aucun débit", async () => {
    m.sendSms.mockResolvedValueOnce({ ok: false } as never)
    expect(await send()).toMatchObject({ ok: false, status: "failed" })
    expect(m.debit).not.toHaveBeenCalled()
  })
})

describe("L152 — garde-fous à l'envoi", () => {
  it("client désinscrit : rien", async () => {
    m.optedOut = true
    expect(await send()).toMatchObject({ ok: false, reason: "opted_out" })
    expect(m.sendSms).not.toHaveBeenCalled()
  })
  it("offres arrêtées dans les réglages : message en file non envoyé", async () => {
    m.mode = "off"
    expect(await send()).toMatchObject({ ok: false, reason: "stopped" })
    expect(m.sendSms).not.toHaveBeenCalled()
  })
  it("réservation en ligne coupée depuis la mise en file : aucun lien mort envoyé", async () => {
    m.linkDead = true
    expect(await send()).toMatchObject({ ok: false, reason: "booking_closed" })
    expect(m.sendSms).not.toHaveBeenCalled()
    expect(m.sendEmail).not.toHaveBeenCalled()
  })
  it("au plus tard la veille : le jour même, rien", async () => {
    m.row = gapRow({}, { date: "2026-12-07" })
    expect(await send()).toMatchObject({ ok: false, reason: "expired" })
  })
  it("client réservé entre-temps : rien envoyé, aucun débit", async () => {
    m.habitRows = [{ bookingId: 9, name: "Julie", email: "julie@x.fr", phone: "", date: "2026-12-20", status: "confirmed", serviceId: 3, serviceName: "Lavage", vehicleTypeId: 10, vehicleTypeName: "Citadine", vehicleModel: "Clio" }]
    expect(await send()).toMatchObject({ ok: false, reason: "already_booked" })
    expect(m.sendSms).not.toHaveBeenCalled()
    expect(m.debit).not.toHaveBeenCalled()
  })
  it("plus aucun créneau libre : annulé", async () => {
    m.slots = []
    expect(await send()).toMatchObject({ ok: false, reason: "no_slot" })
    expect(m.sendSms).not.toHaveBeenCalled()
  })
  it("un seul créneau : phrase au singulier cohérente", async () => {
    m.slots = ["14:00"]
    await send()
    expect((m.sendSms.mock.calls[0] as unknown as [{ message: string }])[0].message).toContain("Il me reste 14:00.")
  })
  it("plafond baissé depuis la proposition : remise figée au-dessus, rien d'envoyé", async () => {
    m.row = gapRow({}, { discountCents: 2000 })
    expect(await send()).toMatchObject({ ok: false, reason: "over_cap" })
    expect(m.sendSms).not.toHaveBeenCalled()
  })
  it("promotion automatique active (ou calcul indisponible) : prix non garanti, rien d'envoyé", async () => {
    m.promo = { ok: true, promotions: [{ id: 1, name: "Duo", priority: 0, active: true, kind: "multi_services", eligibleServiceIds: null, includeOptions: false, tiers: [{ minQuantity: 2, value: { type: "percent", bps: 1000 } }] }], equivalences: [] }
    expect(await send()).toMatchObject({ reason: "auto_promo" })
    m.promo = { ok: false }
    expect(await send()).toMatchObject({ reason: "auto_promo" })
    expect(m.sendSms).not.toHaveBeenCalled()
  })
  it("ligne illisible (pas de code) : échec, rien d'envoyé", async () => {
    m.row = gapRow({}, { code: "" })
    expect(await send()).toMatchObject({ ok: false, reason: "send_failed" })
    expect(m.sendSms).not.toHaveBeenCalled()
  })
})
