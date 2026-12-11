import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L123 — le VRAI `lib/push/store.ts` face à une fausse base à deux entreprises
 * qui évalue les conditions : retirer un filtre `companyId` / `userId` fait
 * échouer ces tests.
 */

type Row = Record<string, unknown>
type Cond = (row: Row) => boolean

const h = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, nextId: 1 }))

vi.mock("@/lib/db/schema", () => {
  const table = (name: string, cols: string[]) => ({ __t: name, ...Object.fromEntries(cols.map((c) => [c, c])) })
  return {
    pushSubscriptions: table("subs", ["id", "companyId", "userId", "endpoint", "p256dh", "auth", "disabledTypes", "createdAt", "updatedAt"]),
    pushDeliveries: table("deliveries", ["id", "companyId", "eventKey", "createdAt"]),
    companyMembers: table("members", ["companyId", "userId"]),
    bookings: table("bookings", ["id", "companyId", "date", "startTime"]),
  }
})

vi.mock("drizzle-orm", () => ({
  eq: (c: string, v: unknown): Cond => (r) => r[c] === v,
  and: (...cs: Cond[]): Cond => (r) => cs.every((c) => c(r)),
}))

vi.mock("@/lib/db", () => {
  type T = { __t: string }
  const project = (fields: Record<string, string> | undefined, r: Row) =>
    fields ? Object.fromEntries(Object.entries(fields).map(([k, c]) => [k, r[c]])) : { ...r }
  const thenable = <V>(run: () => V) => ({
    then: (res: (v: V) => unknown, rej: (e: unknown) => unknown) => Promise.resolve().then(run).then(res, rej),
  })
  const db = {
    select: (fields?: Record<string, string>) => ({
      from: (t: T) => {
        const q = (cond: Cond = () => true, n = Infinity) => ({
          where: (c: Cond) => q(c, n),
          limit: (m: number) => q(cond, m),
          ...thenable(() => h.tables[t.__t].filter(cond).slice(0, n).map((r) => project(fields, r))),
        })
        return q()
      },
    }),
    insert: (t: T) => ({
      values: (v: Row) => {
        const conflict = (target: string[]) => h.tables[t.__t].find((r) => target.every((c) => r[c] === v[c]))
        return {
          onConflictDoUpdate: ({ target, set }: { target: string[]; set: Row }) =>
            thenable(() => {
              const found = conflict(target)
              if (found) Object.assign(found, set)
              else h.tables[t.__t].push({ id: h.nextId++, ...v })
            }),
          onConflictDoNothing: ({ target }: { target: string[] }) => ({
            returning: (f: Record<string, string>) =>
              thenable(() => {
                if (conflict(target)) return []
                const row = { id: h.nextId++, ...v }
                h.tables[t.__t].push(row)
                return [project(f, row)]
              }),
          }),
        }
      },
    }),
    update: (t: T) => ({
      set: (v: Row) => ({
        where: (c: Cond) => ({
          returning: (f: Record<string, string>) =>
            thenable(() => h.tables[t.__t].filter(c).map((r) => project(f, Object.assign(r, v)))),
        }),
      }),
    }),
    delete: (t: T) => ({
      where: (c: Cond) => {
        const run = () => {
          const removed = h.tables[t.__t].filter(c)
          h.tables[t.__t] = h.tables[t.__t].filter((r) => !c(r))
          return removed
        }
        return {
          returning: (f: Record<string, string>) => thenable(() => run().map((r) => project(f, r))),
          ...thenable(() => void run()),
        }
      },
    }),
  }
  return { db }
})

import * as store from "@/lib/push/store"

const A = 1
const B = 2
const subA = { endpoint: "https://fcm.googleapis.com/fcm/send/aaa", p256dh: "pA", auth: "aA" }
const subB = { endpoint: "https://fcm.googleapis.com/fcm/send/bbb", p256dh: "pB", auth: "aB" }

beforeEach(() => {
  h.nextId = 1
  h.tables = {
    subs: [],
    deliveries: [],
    members: [
      { companyId: A, userId: "ua" },
      { companyId: B, userId: "ub" },
    ],
    bookings: [
      { id: 10, companyId: A, date: "2026-12-03", startTime: "14:00" },
      { id: 20, companyId: B, date: "2026-12-04", startTime: "09:30" },
    ],
  }
})

describe("cloisonnement par entreprise", () => {
  it("un événement de A n'atteint jamais un appareil de B", async () => {
    await store.saveSubscription({ companyId: A, userId: "ua", sub: subA, disabledTypes: [] })
    await store.saveSubscription({ companyId: B, userId: "ub", sub: subB, disabledTypes: [] })
    const forA = await store.listRecipients(A)
    expect(forA.map((r) => r.endpoint)).toEqual([subA.endpoint])
    expect((await store.listRecipients(B)).map((r) => r.endpoint)).toEqual([subB.endpoint])
  })

  it("B ne peut ni lire, ni modifier, ni supprimer l'abonnement de A (même adresse)", async () => {
    await store.saveSubscription({ companyId: A, userId: "ua", sub: subA, disabledTypes: [] })
    const keyAsB = { companyId: B, userId: "ub", endpoint: subA.endpoint }
    expect(await store.getSubscription(keyAsB)).toBeNull()
    expect(await store.updateSubscriptionTypes({ ...keyAsB, disabledTypes: ["booking_created"] })).toBe(false)
    expect(await store.deleteSubscription(keyAsB)).toBe(false)
    // Même entreprise mais autre utilisateur : refusé aussi.
    expect(await store.deleteSubscription({ companyId: A, userId: "autre", endpoint: subA.endpoint })).toBe(false)
    expect(h.tables.subs).toHaveLength(1)
    expect(h.tables.subs[0].disabledTypes).toEqual([])
    await store.removeSubscriptionById(B, h.tables.subs[0].id as number)
    expect(h.tables.subs).toHaveLength(1)
  })

  it("le même navigateur abonné à A et B donne deux abonnements séparés", async () => {
    await store.saveSubscription({ companyId: A, userId: "ua", sub: subA, disabledTypes: [] })
    await store.saveSubscription({ companyId: B, userId: "ub", sub: subA, disabledTypes: ["custom_request"] })
    expect(h.tables.subs).toHaveLength(2)
    expect((await store.getSubscription({ companyId: A, userId: "ua", endpoint: subA.endpoint }))?.disabledTypes).toEqual([])
  })

  it("un ancien membre ne reçoit plus rien", async () => {
    await store.saveSubscription({ companyId: A, userId: "ua", sub: subA, disabledTypes: [] })
    await store.saveSubscription({ companyId: A, userId: "parti", sub: subB, disabledTypes: [] })
    expect((await store.listRecipients(A)).map((r) => r.userId)).toEqual(["ua"])
  })

  it("isCompanyMember et loadBookingSlot filtrent par entreprise", async () => {
    expect(await store.isCompanyMember(A, "ua")).toBe(true)
    expect(await store.isCompanyMember(B, "ua")).toBe(false)
    expect(await store.loadBookingSlot(A, 10)).toEqual({ date: "2026-12-03", startTime: "14:00" })
    expect(await store.loadBookingSlot(A, 20)).toBeNull()
  })
})

describe("réglages et réservation d'événement", () => {
  it("réabonnement : met à jour sans doublon ; types normalisés à la lecture", async () => {
    await store.saveSubscription({ companyId: A, userId: "ua", sub: subA, disabledTypes: [] })
    await store.saveSubscription({ companyId: A, userId: "ua", sub: { ...subA, auth: "neuf" }, disabledTypes: [] })
    expect(h.tables.subs).toHaveLength(1)
    expect(h.tables.subs[0].auth).toBe("neuf")
    h.tables.subs[0].disabledTypes = ["payment_received", "inconnu"]
    expect((await store.getSubscription({ companyId: A, userId: "ua", endpoint: subA.endpoint }))?.disabledTypes).toEqual([
      "payment_received",
    ])
  })

  it("claimDelivery : le premier gagne, par entreprise", async () => {
    expect(await store.claimDelivery(A, "booking_created:10")).toBe(true)
    expect(await store.claimDelivery(A, "booking_created:10")).toBe(false)
    expect(await store.claimDelivery(B, "booking_created:10")).toBe(true)
    expect(await store.hasDelivery(A, "booking_created:10")).toBe(true)
    expect(await store.hasDelivery(A, "booking_paid:10")).toBe(false)
  })

  it("table absente reconnue (code 42P01, direct ou en cause)", () => {
    expect(store.isMissingPushTable({ code: "42P01" })).toBe(true)
    expect(store.isMissingPushTable({ cause: { code: "42P01" } })).toBe(true)
    expect(store.isMissingPushTable(new Error("x"))).toBe(false)
  })
})
