import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L94 — comportement des actions en mode équipe, sur une base en mémoire (filtres `eq`/`and`/`inArray`
 * réellement appliqués). Vrais modules d'équipe ; e-mails, paiements et prix simulés.
 */
type Row = Record<string, unknown>
type Cond = ((r: Row) => boolean) | undefined

const h = vi.hoisted(() => {
  const data: Record<string, Record<string, unknown>[]> = {}
  const table = (name: string) => new Proxy({ __t: name } as Record<string, string>, { get: (t, k) => (k === "__t" ? t.__t : String(k)) })
  const state = { role: "OWNER", userId: "boss", within: true, active: [] as { startTime: string; endTime: string }[] }
  return { data, table, state }
})

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("drizzle-orm", () => ({
  eq: (col: string, v: unknown) => (r: Record<string, unknown>) => r[col] === v,
  and: (...c: Array<((r: Record<string, unknown>) => boolean) | undefined>) => (r: Record<string, unknown>) => c.every((f) => !f || f(r)),
  inArray: (col: string, v: unknown[]) => (r: Record<string, unknown>) => v.includes(r[col]),
  sql: () => ({}),
}))
vi.mock("@/lib/team/staff-schema", () => ({
  teamStaff: h.table("staff"),
  teamStaffHours: h.table("hours"),
  teamStaffTimeOff: h.table("off"),
  teamStaffServices: h.table("services"),
  bookingStaff: h.table("bookingStaff"),
}))
vi.mock("@/lib/db/schema", () => ({
  bookings: h.table("bookings"),
  bookingItems: h.table("items"),
  bookingItemOptions: h.table("itemOptions"),
  companyMembers: h.table("members"),
  invoices: h.table("invoices"),
}))
vi.mock("@/lib/db", () => {
  const rows = (t: { __t: string }) => (h.data[t.__t] ??= [])
  const query = (t: { __t: string }) => {
    let cond: Cond
    const q = {
      where: (c: Cond) => ((cond = c), q),
      limit: () => q,
      leftJoin: () => q,
      then: (ok: (v: Row[]) => unknown, ko?: (e: unknown) => unknown) =>
        Promise.resolve(rows(t).filter((r) => !cond || cond(r)).map((r) => ({ ...r }))).then(ok, ko),
    }
    return q
  }
  const db = {
    select: () => ({ from: query }),
    insert: (t: { __t: string }) => ({
      values: (v: Row) => {
        const done = Promise.resolve([{ id: 1 }])
        const push = () => rows(t).push({ ...v })
        return {
          onConflictDoUpdate: async () => {
            h.data[t.__t] = rows(t).filter((r) => r.bookingId !== v.bookingId)
            push()
          },
          returning: () => (push(), done),
          then: (ok: (x: unknown) => unknown) => (push(), done.then(ok)),
        }
      },
    }),
    update: (t: { __t: string }) => ({
      set: (v: Row) => ({
        where: async (c: Cond) => {
          for (const r of rows(t)) if (!c || c(r)) Object.assign(r, v)
        },
      }),
    }),
    delete: (t: { __t: string }) => ({
      where: async (c: Cond) => {
        h.data[t.__t] = rows(t).filter((r) => c && !c(r))
      },
    }),
    execute: async () => {},
    transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  }
  return { db }
})
vi.mock("@/lib/admin", () => ({
  ALL_ROLES: ["OWNER", "ADMIN", "EMPLOYEE"],
  requireCompanyMember: async () => ({ tenant: { id: 1, timezone: "Europe/Paris" }, role: h.state.role, isSuperAdmin: false, user: { id: h.state.userId } }),
  requireCompanyRole: async () => ({ tenant: { id: 1 } }),
}))
vi.mock("@/lib/tenant", () => ({ requireCompanyId: async () => 1 }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true, canCreateWithinLimit: async () => h.state.within }))
vi.mock("@/lib/calendar-sync/store", () => ({ getExternalBusyForDate: async () => ({ fullDay: false, ranges: [] }) }))
vi.mock("@/lib/booking/queries", () => ({
  BLOCKING_STATUSES: ["pending_deposit", "confirmed", "completed"],
  getServices: async () => [{ id: 10 }],
  getSettings: async () => ({ slotIntervalMin: 60, bufferMin: 0, minNoticeHours: 0, maxVehiclesPerDay: 10 }),
  getBusinessHours: async () => [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, isOpen: true, openTime: "09:00", closeTime: "12:00" })),
  getTimeOff: async () => [],
  getActiveBookingsForDate: async () => h.state.active,
  countVehiclesForDate: async () => 0,
}))
vi.mock("@/lib/booking/pricing", () => ({
  buildQuote: async () => ({ lines: [{ uid: "v", serviceId: 10, options: [], priceCents: 100, durationMin: 60 }], totalDurationMin: 60, totalCents: 100 }),
}))
vi.mock("@/lib/booking/travel", () => ({ computeTravel: async () => ({ ok: true, address: "1 rue du Test", feeCents: 0 }) }))
vi.mock("@/lib/email/notifications", () => ({
  sendBookingUpdatedEmail: async () => {},
  sendRefundConfirmationEmail: async () => {},
  sendStatusChangeEmail: async () => {},
}))
vi.mock("@/lib/notifications/completion", () => ({ stampBookingCompletedAt: async () => {}, clearBookingCompletedAt: async () => {} }))
vi.mock("@/lib/leads/server", () => ({ safeSyncLeadFromBooking: async () => {} }))
vi.mock("@/lib/gift-cards/queries", () => ({ recreditGiftCardsForBooking: async () => {}, recreditGiftExcessForBooking: async () => {} }))
vi.mock("@/lib/payments/queries", () => ({ closeBookingGiftSessions: async () => {} }))
vi.mock("@/lib/payments/refunds", () => ({ requestRefund: async () => {} }))
vi.mock("@/lib/flow/store", () => ({ consumeForCompletedBooking: async () => {} }))
vi.mock("@/lib/admin/queries", () => ({ getAllBookings: async () => h.data.bookings }))
vi.mock("@/components/admin/reservations-table", () => ({ ReservationsTable: () => null }))

import { updateBookingAction } from "@/app/admin/(dashboard)/reservations/[id]/actions"
import { updateBookingStatus } from "@/app/admin/(dashboard)/actions"
import ReservationsPage from "@/app/admin/(dashboard)/reservations/page"
import { getAvailability } from "@/lib/booking/availability"
import { addStaff, setStaffActive } from "@/lib/team/staff-actions"
import { changeBookingStaff } from "@/lib/team/staff-assignment"

const DATE = "2035-03-05"
const agenda = (id: number, userId: string, active = true) => ({ id, companyId: 1, userId, displayName: userId, active, sortOrder: id })
const rdv = (id: number, startTime: string, endTime: string) => ({
  id, companyId: 1, date: DATE, startTime, endTime, start: startTime, end: endTime,
  status: "confirmed", totalCents: 100, address: "1 rue du Test", staffId: null as number | null,
})

beforeEach(() => {
  for (const k of Object.keys(h.data)) delete h.data[k]
  Object.assign(h.state, { role: "OWNER", userId: "boss", within: true, active: [] })
  Object.assign(h.data, {
    staff: [agenda(1, "ua"), agenda(2, "ub")],
    hours: [], off: [], services: [], items: [], itemOptions: [], members: [],
    // La base en mémoire n'a pas de jointure : `staffId` est porté par la ligne du rendez-vous.
    bookings: [{ ...rdv(100, "09:00", "10:00"), staffId: 1 }, { ...rdv(101, "11:00", "12:00"), staffId: 2 }],
    bookingStaff: [{ companyId: 1, bookingId: 100, staffId: 1 }, { companyId: 1, bookingId: 101, staffId: 2 }],
  })
})

const move = (bookingId: number, startTime: string) =>
  updateBookingAction({
    bookingId,
    date: DATE,
    startTime,
    customer: { name: "A", email: "a@x.fr", phone: "0" },
    address: "1 rue du Test",
    notes: "",
    vehicles: [{ uid: "v", serviceId: 10, vehicleTypeId: 1, optionIds: [], brand: "B", model: "M", plate: "" }],
  })
const staffOf = (bookingId: number) => h.data.bookingStaff.find((r) => r.bookingId === bookingId)?.staffId

describe("L94 — modification par le gérant (mode équipe)", () => {
  it("déplacement sur une heure prise par l'un : accepté, attribué à l'autre", async () => {
    expect(await move(101, "09:00")).toEqual({ ok: true })
    expect(staffOf(101)).toBe(2)
  })

  it("hors horaires : le gérant peut placer le rendez-vous", async () => {
    expect(await move(101, "14:00")).toEqual({ ok: true })
    expect(staffOf(101)).toBe(2)
  })

  it("aucun collaborateur libre : refus avec un message clair", async () => {
    h.data.bookings.push({ ...rdv(102, "09:00", "10:00"), staffId: 2 })
    h.data.bookings[1].startTime = "11:00"
    expect(await move(101, "09:00")).toMatchObject({ ok: false, error: "Aucun collaborateur compétent n'est libre sur ce créneau." })
  })
})

describe("L94 — changement de collaborateur et retour hors équipe", () => {
  it("rendez-vous hors horaires : le gérant peut encore changer le collaborateur", async () => {
    await move(101, "14:00")
    Object.assign(h.data.bookings[1], { startTime: "14:00", endTime: "15:00", start: "14:00", end: "15:00" })
    expect(await changeBookingStaff(1, 101, 1)).toEqual({ ok: true })
    expect(staffOf(101)).toBe(1)
  })

  it("sans équipe : le chevauchement n'est revérifié que si le créneau change", async () => {
    h.data.staff = []
    // Rendez-vous simultané hérité de l'équipe.
    h.state.active = [{ startTime: "11:00", endTime: "12:00" }]
    h.data.items = [{ id: 1, bookingId: 101, serviceId: 10 }]
    expect(await move(101, "11:00")).toEqual({ ok: true })
    expect((await move(101, "11:30")).ok).toBe(false)
  })
})

describe("L94 — disponibilité publique en mode équipe", () => {
  it("le créneau reste proposé tant qu'un collaborateur est libre", async () => {
    expect((await getAvailability(DATE, 60, 1, undefined, 1)).slots).toEqual(["09:00", "10:00", "11:00"])
    h.data.bookings.push({ ...rdv(102, "09:00", "10:00"), staffId: 2 })
    expect((await getAvailability(DATE, 60, 1, undefined, 1)).slots).toEqual(["10:00", "11:00"])
  })
})

describe("L94 — statut, liste et Collaborateur", () => {
  it("annulation par le gérant : l'attribution est libérée", async () => {
    expect((await updateBookingStatus(100, "cancelled")).ok).toBe(true)
    expect(staffOf(100)).toBeUndefined()
    expect(staffOf(101)).toBe(2)
  })

  it("Collaborateur : ne termine que SON rendez-vous, et ne peut rien faire d'autre", async () => {
    Object.assign(h.state, { role: "EMPLOYEE", userId: "ua" })
    expect((await updateBookingStatus(101, "completed")).ok).toBe(false)
    expect((await updateBookingStatus(100, "cancelled")).ok).toBe(false)
    expect(h.data.bookings.map((b) => b.status)).toEqual(["confirmed", "confirmed"])
    expect((await updateBookingStatus(100, "completed")).ok).toBe(true)
  })

  it("liste « Réservations » : le Collaborateur n'y voit que les siens", async () => {
    Object.assign(h.state, { role: "EMPLOYEE", userId: "ua" })
    const page = (await ReservationsPage()) as unknown as { props: { children: Array<{ props: { rows: { id: number }[] } }> } }
    expect(page.props.children[1].props.rows.map((r) => r.id)).toEqual([100])
  })
})

describe("L94 — plafond des agendas (maxTeamMembers)", () => {
  it("atteint : ni ajout ni réactivation ; la désactivation reste possible", async () => {
    h.state.within = false
    h.data.staff.push(agenda(3, "uc", false))
    expect((await addStaff(1, { displayName: "Zoé" })).ok).toBe(false)
    expect((await setStaffActive(1, 3, true)).ok).toBe(false)
    expect((await setStaffActive(1, 1, false)).ok).toBe(true)
  })
})
