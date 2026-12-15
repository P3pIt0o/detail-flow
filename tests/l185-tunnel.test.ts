import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L185 — le choix d'acompte enregistré décide du paiement en ligne À LA RÉSERVATION,
 * sans couper l'interrupteur général (cartes cadeaux, abonnements).
 */
vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND") } }))

const h = vi.hoisted(() => ({
  choice: null as string | null,
  mode: "deposit",
  emails: 0,
  booking: null as Record<string, unknown> | null,
}))

const depositRows = async () => ({
  rows: [
    {
      ready: true,
      row: { depositMode: h.choice, depositMethods: "transfer,wero", depositInstructions: "Virement sur FR00 ancien" },
    },
  ],
})

vi.mock("@/lib/calendar-sync/store", () => ({ getExternalBusyForDate: async () => ({ fullDay: false, ranges: [] }) }))
vi.mock("@/lib/db/schema", () => ({ bookings: {}, bookingItems: {}, bookingItemOptions: {} }))
vi.mock("drizzle-orm", () => ({ eq: () => ({}), sql: () => ({}) }))
vi.mock("@/lib/db", () => {
  const tx = {
    execute: async () => ({ rows: [] }),
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
    insert: () => ({
      values: () => Object.assign(Promise.resolve(), { returning: async () => [{ id: 7, reference: "R" }] }),
    }),
  }
  return { db: { execute: () => depositRows(), transaction: async (cb: (t: typeof tx) => unknown) => cb(tx) } }
})
vi.mock("@/lib/booking/queries", () => ({
  getSettings: async () => ({ vacationMode: false, bufferMin: 30, maxVehiclesPerDay: 10 }),
  getActiveBookingsForDate: async () => [],
  countVehiclesForDate: async () => 0,
  getBookingByReference: async (_ref: string, companyId: number) =>
    h.booking && h.booking.companyId === companyId ? { booking: h.booking, items: [] } : null,
  getServices: async () => [],
  getOptions: async () => [],
  getServicePrices: async () => [],
}))
const LINE = { uid: "a", serviceId: 1, serviceName: "Lavage", vehicleTypeId: 1, vehicleTypeName: "Citadine", priceCents: 3000, durationMin: 60, options: [] }
vi.mock("@/lib/booking/pricing", () => ({ buildQuote: async () => ({ lines: [LINE], travelFeeCents: 0 }), computeDeposit: () => 900 }))
vi.mock("@/lib/booking/promotions-apply", () => ({
  MAX_BOOKING_LINES: 10,
  trustedVehicleKeys: () => [],
  priceBooking: () => ({ lines: [LINE], subtotalCents: 3000, discountCents: 0, totalDurationMin: 60, snapshot: null }),
  billedQuote: () => ({}),
  bookingSuggestions: () => [],
  quoteToCart: () => [],
}))
vi.mock("@/lib/booking/promotions-store", () => ({
  loadPromotionData: async () => ({ ok: true, promotions: [], equivalences: [], upsells: [] }),
  getPromotionData: async () => ({ promotions: [], equivalences: [], upsells: [] }),
  setBookingPromotionSnapshot: async () => {},
}))
vi.mock("@/lib/promo/service", () => ({ validatePromoCode: vi.fn(), consumePromoCode: vi.fn(), normalizePromoCode: (c: string) => c }))
vi.mock("@/lib/booking/location", () => ({ getLocationConfig: async () => ({}), setBookingLocationType: async () => {}, getBookingLocationType: async () => "workshop" }))
vi.mock("@/lib/booking/location-shared", () => ({ toPublicLocation: () => ({ workshopAddress: "1 rue de l'Atelier" }), resolveLocationType: () => "workshop" }))
vi.mock("@/lib/booking/travel", () => ({ computeTravel: vi.fn() }))
vi.mock("@/lib/booking/availability", () => ({
  getAvailability: async () => [],
  timeToMinutes: (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)),
  minutesToTime: (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`,
}))
vi.mock("@/lib/tenant", () => ({
  resolvePublicRequestTenant: async () => ({ id: 1, customSiteKey: null }),
  resolveRequestTenant: async () => ({ id: 1, customSiteKey: null }),
  tenantAcceptsBookings: () => true,
}))
vi.mock("@/lib/email/notifications", () => ({ sendBookingCreatedEmails: async () => void h.emails++ }))
vi.mock("@/lib/push/notify", () => ({ notifyPushEvent: async () => {} }))
vi.mock("@/lib/analytics/queries", () => ({ recordBookingCompleted: async () => {} }))
vi.mock("@/lib/payments/queries", () => ({
  getCompanyPaymentConfig: async () => ({ paymentsEnabled: true, canCollect: true, paymentMode: h.mode }),
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/booking/rate-limit", () => ({ isBookingRateLimited: async () => false, isPromoRateLimited: async () => false, BOOKING_RATE_LIMITED_MESSAGE: "Trop de demandes." }))

import { createBookingAction, getBookingSummaryAction } from "@/app/(site)/reservation/actions"
import { resolveTenantPaymentPlan } from "@/lib/booking/page-data"
import { resolvePaymentPlan } from "@/lib/booking/v2"

const book = () =>
  createBookingAction({
    selections: [{ uid: "a", serviceId: 1, vehicleTypeId: 1, optionIds: [], brand: "Peugeot", model: "208" }],
    date: "2027-03-10",
    startTime: "09:00",
    customer: { name: "Client Test", email: "client@example.com", phone: "0600000000" },
    address: "",
  })

const CASES = [
  // [choix enregistré, mode de paiement, paiement en ligne à la réservation]
  [null, "deposit", true],
  ["card", "deposit", true],
  ["transfer", "deposit", false],
  ["transfer", "full", false],
  ["none", "deposit", false],
  ["none", "choice", false],
  ["none", "full", true],
] as const

beforeEach(() => {
  h.emails = 0
})

describe("L185 — paiement en ligne à la réservation selon le choix d'acompte", () => {
  it.each(CASES)("choix %s, mode %s → en ligne : %s", async (choice, mode, online) => {
    h.choice = choice
    h.mode = mode
    const result = await book()
    expect(result).toMatchObject({ ok: true })
    expect("payUrl" in result && Boolean(result.payUrl)).toBe(online)
    // Sans paiement en ligne, l'e-mail de création part tout de suite.
    expect(h.emails).toBe(online ? 0 : 1)
  })

  it.each(CASES)("aperçu du tunnel : choix %s, mode %s → en ligne : %s", async (choice, mode, online) => {
    h.choice = choice
    h.mode = mode
    const settings = { depositType: "percent", depositValue: 30 }
    expect(await resolveTenantPaymentPlan(settings)).toEqual(
      resolvePaymentPlan({ paymentsReady: online, mode: online ? mode : "none", ...settings }),
    )
  })
})

describe("L185 — écran final sans IBAN : les anciennes instructions, au seul porteur du jeton", () => {
  const BOOKING = {
    id: 7,
    companyId: 1,
    reference: "DF-20270310-4821",
    manageToken: "jeton-secret",
    status: "pending_deposit",
    totalCents: 3000,
    depositCents: 900,
  }
  const summary = (token?: string) => getBookingSummaryAction(BOOKING.reference, token)

  beforeEach(() => {
    h.booking = { ...BOOKING }
    h.choice = null
  })

  it.each([null, "transfer"])("choix %s : moyens et texte affichés", async (choice) => {
    h.choice = choice
    expect((await summary("jeton-secret"))?.legacy).toEqual({
      methods: ["Virement bancaire (IBAN)", "Wero"],
      instructions: "Virement sur FR00 ancien",
    })
  })

  it("sans jeton ou avec un faux jeton : rien", async () => {
    expect((await summary())?.legacy).toBeNull()
    expect((await summary("faux"))?.legacy).toBeNull()
  })

  it("« Par carte » : les anciennes consignes restent masquées", async () => {
    h.choice = "card"
    expect((await summary("jeton-secret"))?.legacy).toBeNull()
  })

  it("réservation d'une autre entreprise : introuvable", async () => {
    h.booking = { ...BOOKING, companyId: 2 }
    expect(await summary("jeton-secret")).toBeNull()
  })

  it("l'écran final les affiche", () => {
    const screen = readFileSync("components/booking-v2/success-screen.tsx", "utf8")
    expect(screen).toContain("summary.legacy.instructions")
    expect(screen).toContain("summary.legacy.methods")
  })
})
