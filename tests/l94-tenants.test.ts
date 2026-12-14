import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L94 — isolation des tenants et accès du Collaborateur, sur une base en mémoire : les filtres
 * `eq`/`and`/`inArray` sont réellement appliqués, un filtre `companyId` oublié fait échouer le test.
 */
type Row = Record<string, unknown>
type Cond = ((r: Row) => boolean) | undefined

const h = vi.hoisted(() => {
  const data: Record<string, Record<string, unknown>[]> = {}
  const table = (name: string) =>
    new Proxy({ __t: name } as Record<string, string>, { get: (t, k) => (k === "__t" ? t.__t : String(k)) })
  return { data, table }
})

vi.mock("server-only", () => ({}))
vi.mock("drizzle-orm", () => ({
  eq: (col: string, v: unknown) => (r: Record<string, unknown>) => r[col] === v,
  and: (...c: Array<((r: Record<string, unknown>) => boolean) | undefined>) => (r: Record<string, unknown>) =>
    c.every((f) => !f || f(r)),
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
  services: h.table("catalog"),
  companyMembers: h.table("members"),
}))
vi.mock("@/lib/db", () => {
  const rows = (t: { __t: string }) => (h.data[t.__t] ??= [])
  const query = (list: () => Row[]) => {
    let cond: Cond
    const q = {
      where: (c: Cond) => ((cond = c), q),
      limit: () => q,
      leftJoin: () => q,
      then: (ok: (v: Row[]) => unknown, ko?: (e: unknown) => unknown) =>
        Promise.resolve(list().filter((r) => !cond || cond(r)).map((r) => ({ ...r }))).then(ok, ko),
    }
    return q
  }
  const db = {
    select: () => ({ from: (t: { __t: string }) => query(() => rows(t)) }),
    insert: (t: { __t: string }) => ({
      values: (v: Row | Row[]) => {
        rows(t).push(...(Array.isArray(v) ? v : [v]))
        return { onConflictDoUpdate: async () => {}, then: (ok: (x: unknown) => unknown) => Promise.resolve().then(ok) }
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
      where: (c: Cond) => {
        const gone = rows(t).filter((r) => !c || c(r))
        h.data[t.__t] = rows(t).filter((r) => !gone.includes(r))
        return { returning: async () => gone, then: (ok: (x: unknown) => unknown) => Promise.resolve().then(ok) }
      },
    }),
    execute: async () => {},
    transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  }
  return { db }
})
vi.mock("@/lib/licensing/enforce", () => ({
  canUseFeature: async () => true,
  canCreateWithinLimit: async () => true,
}))
vi.mock("@/lib/push/store", () => ({ removeUserSubscriptions: async () => {} }))
vi.mock("@/lib/calendar-sync/store", () => ({ getExternalBusyForDate: async () => ({ fullDay: false, ranges: [] }) }))
vi.mock("@/lib/booking/queries", () => ({
  BLOCKING_STATUSES: ["confirmed"],
  getServices: async (cid: number) => (cid === 1 ? [{ id: 10 }] : [{ id: 20 }]),
  getSettings: async () => ({ slotIntervalMin: 30, bufferMin: 0 }),
  getBusinessHours: async () => [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, isOpen: true, openTime: "09:00", closeTime: "18:00" })),
  getTimeOff: async () => [],
}))

import { canSeeBooking, listCompanyServices, visibleBookingIds } from "@/lib/team/staff"
import { addStaff, addStaffTimeOff, linkStaffAccount,removeStaffTimeOff, saveStaffHours, saveStaffServices, setStaffActive } from "@/lib/team/staff-actions"
import { changeBookingStaff } from "@/lib/team/staff-assignment"
import { removeMember } from "@/lib/team/invitations"

const A = 1
const B = 2
const manager = { role: "OWNER", user: { id: "boss" } }
const employee = (id: string) => ({ role: "EMPLOYEE", user: { id } })

beforeEach(() => {
  for (const k of Object.keys(h.data)) delete h.data[k]
  Object.assign(h.data, {
    staff: [
      { id: 1, companyId: A, userId: "ua", displayName: "Ana", active: true, sortOrder: 0 },
      { id: 2, companyId: B, userId: "ub", displayName: "Bob", active: true, sortOrder: 0 },
    ],
    off: [{ id: 5, companyId: A, staffId: 1, startDate: "2030-01-01", endDate: "2030-01-01", startTime: null, endTime: null }],
    hours: [],
    services: [],
    catalog: [
      { id: 10, companyId: A, name: "Lavage", visible: true, sortOrder: 0 },
      { id: 11, companyId: A, name: "Polish", visible: false, sortOrder: 1 },
      { id: 20, companyId: B, name: "Vitres", visible: true, sortOrder: 0 },
    ],
    // La base en mémoire ignore les projections : `start` / `end` servent à la lecture d'occupation.
    bookings: [
      [100, A, "10:00", "11:00"],
      [101, A, "14:00", "15:00"],
      [200, B, "10:00", "11:00"],
    ].map(([id, companyId, s, e]) => ({ id, companyId, date: "2030-01-07", startTime: s, endTime: e, start: s, end: e, status: "confirmed" })),
    bookingStaff: [{ companyId: A, bookingId: 100, staffId: 1 }],
    members: [{ id: 1, companyId: A, userId: "ua", role: "EMPLOYEE" }],
    items: [],
  })
})

const snapshot = () => JSON.stringify(h.data)

describe("L94 — le tenant B ne modifie rien chez le tenant A", () => {
  it("collaborateur, horaires, absences, compétences, attribution : tout est refusé", async () => {
    const before = snapshot()
    expect((await setStaffActive(B, 1, false)).ok).toBe(false)
    expect((await saveStaffHours(B, 1, [])).ok).toBe(false)
    expect((await addStaffTimeOff(B, 1, { startDate: "2030-02-01", endDate: "2030-02-01" })).ok).toBe(false)
    expect((await saveStaffServices(B, 1, [])).ok).toBe(false)
    expect((await saveStaffServices(B, 2, [10])).ok).toBe(false) // prestation de A
    expect((await addStaff(B, { displayName: "X", userId: "ua" })).ok).toBe(false) // compte de A
    expect((await changeBookingStaff(B, 100, 2)).ok).toBe(false) // réservation de A
    expect((await changeBookingStaff(B, 200, 1)).ok).toBe(false) // collaborateur de A
    await removeStaffTimeOff(B, 5)
    await removeMember(B, "ua")
    expect(snapshot()).toBe(before)
  })

  it("le gérant de A change bien son attribution (témoin)", async () => {
    expect((await changeBookingStaff(A, 101, 1)).ok).toBe(true)
  })

  it("retrait d'un membre : son agenda est délié et désactivé", async () => {
    expect((await removeMember(A, "ua")).ok).toBe(true)
    expect(h.data.staff[0]).toMatchObject({ active: false, userId: null })
    expect(h.data.staff[1]).toMatchObject({ active: true, userId: "ub" })
  })
})

describe("L94 — un Collaborateur ne voit que ses rendez-vous", () => {
  it("gérant : aucune restriction", async () => {
    expect(await visibleBookingIds(A, manager)).toBeNull()
  })

  it("collaborateur : les siens seulement ; sans profil : aucun", async () => {
    expect(await canSeeBooking(A, employee("ua"), 100)).toBe(true)
    expect(await canSeeBooking(A, employee("ua"), 101)).toBe(false)
    expect(await canSeeBooking(A, employee("inconnu"), 100)).toBe(false)
  })

  it("entreprise sans aucun agenda : comportement d'avant, aucune restriction", async () => {
    h.data.staff = []
    expect(await visibleBookingIds(A, employee("ua"))).toBeNull()
  })

  it("agendas tous désactivés : fermé par défaut, le Collaborateur ne voit rien", async () => {
    h.data.staff[0].active = false
    expect(await visibleBookingIds(A, employee("ua"))).toEqual(new Set())
  })
})

describe("L94 — lier un compte à un agenda existant", () => {
  it("compte et agenda du tenant seulement, un agenda par compte", async () => {
    h.data.members.push({ id: 2, companyId: A, userId: "uc", role: "EMPLOYEE" }, { id: 3, companyId: B, userId: "ub", role: "EMPLOYEE" })
    const before = snapshot()
    expect((await linkStaffAccount(B, 1, "ub")).ok).toBe(false) // agenda de A
    expect((await linkStaffAccount(A, 1, "ub")).ok).toBe(false) // compte de B
    h.data.staff.push({ id: 3, companyId: A, userId: null, displayName: "Cy", active: true, sortOrder: 1 })
    expect((await linkStaffAccount(A, 3, "ua")).ok).toBe(false) // compte déjà lié
    h.data.staff.pop()
    expect(snapshot()).toBe(before)
    expect((await linkStaffAccount(A, 1, "uc")).ok).toBe(true)
    expect(h.data.staff[0].userId).toBe("uc")
    expect((await linkStaffAccount(A, 1, "")).ok).toBe(true)
    expect(h.data.staff[0].userId).toBeNull()
  })
})

describe("L94 — compétences et prestations masquées", () => {
  it("la prestation masquée reste listée et enregistrable, celle d'un autre tenant refusée", async () => {
    expect(await listCompanyServices(A)).toEqual([{ id: 10, name: "Lavage" }, { id: 11, name: "Polish (masquée)" }])
    expect((await saveStaffServices(A, 1, [10, 11])).ok).toBe(true)
    expect(h.data.services.map((r) => r.serviceId)).toEqual([10, 11])
    expect((await saveStaffServices(A, 1, [20])).ok).toBe(false)
    expect(h.data.services.map((r) => r.serviceId)).toEqual([10, 11])
  })
})
