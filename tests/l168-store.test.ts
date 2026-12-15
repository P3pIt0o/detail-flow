import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L168 — Accès base des relances sur une fausse base à DEUX entreprises : les
 * clauses where sont réellement évaluées (eq/and… mockés en prédicats).
 */

type Row = Record<string, unknown>
type Pred = (row: Row) => boolean

const A = 101
const B = 202

const fake = vi.hoisted(() => ({ tables: new Map<unknown, Row[]>(), selections: [] as Record<string, unknown>[] }))

vi.mock("server-only", () => ({}))
// L'entreprise B (202) n'a pas la réservation en ligne dans sa licence.
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: vi.fn(async (id: number) => id !== 202) }))
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>()
  const cmp = (test: (a: never, b: never) => boolean) => (col: { name: string }, val: unknown) => (row: Row) =>
    test(row[col.name] as never, val as never)
  return {
    ...actual,
    eq: cmp((a, b) => a === b),
    ne: cmp((a, b) => a !== b),
    lt: cmp((a, b) => a != null && a < b),
    gt: cmp((a, b) => a != null && a > b),
    gte: cmp((a, b) => a != null && a >= b),
    inArray: cmp((a, b: never) => (b as unknown[]).includes(a)),
    isNull: (col: { name: string }) => (row: Row) => row[col.name] == null,
    and: (...parts: (Pred | undefined)[]) => (row: Row) => parts.every((p) => !p || p(row)),
    or: (...parts: Pred[]) => (row: Row) => parts.some((p) => p(row)),
  }
})

vi.mock("@/lib/db", () => {
  const rowsOf = (t: unknown) => fake.tables.get(t) ?? fake.tables.set(t, []).get(t)!
  const select = (fields?: Record<string, unknown>) => {
    if (fields) fake.selections.push(fields)
    let table: unknown
    let where: Pred | undefined
    const q: Record<string, unknown> = {}
    q.from = (t: unknown) => ((table = t), q)
    q.where = (w: Pred | undefined) => ((where = w), q)
    for (const k of ["innerJoin", "orderBy", "groupBy", "limit"]) q[k] = () => q
    q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
      const found = rowsOf(table).filter((r) => !where || where(r))
      // count(*) : la seule sélection « n ».
      return Promise.resolve(fields && "n" in fields ? [{ n: found.length }] : found).then(res, rej)
    }
    return q
  }
  const insert = (table: unknown) => ({
    values: (v: Row) => {
      let conflict: { keys: string[]; set?: Row; setWhere?: Pred } | null = null
      const run = () => {
        const rows = rowsOf(table)
        const existing = conflict && rows.find((r) => conflict!.keys.every((k) => r[k] === v[k]))
        if (!existing) {
          const row = { id: rows.length + 1, ...v }
          rows.push(row)
          return [row]
        }
        if (!conflict!.set || (conflict!.setWhere && !conflict!.setWhere(existing))) return []
        Object.assign(existing, conflict!.set)
        return [existing]
      }
      const keys = (target: unknown) => [target].flat().map((c) => (c as { name: string }).name)
      const q = {
        onConflictDoUpdate: (o: { target: unknown; set: Row; setWhere?: Pred }) => (
          (conflict = { keys: keys(o.target), set: o.set, setWhere: o.setWhere }), q
        ),
        onConflictDoNothing: (o: { target: unknown }) => ((conflict = { keys: keys(o.target) }), q),
        returning: async () => run(),
        then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
      }
      return q
    },
  })
  const update = (table: unknown) => ({
    set: (set: Row) => ({
      where: async (w: Pred) => rowsOf(table).filter(w).forEach((r) => Object.assign(r, set)),
    }),
  })
  const remove = (table: unknown) => ({
    where: async (w: Pred) => void fake.tables.set(table, rowsOf(table).filter((r) => !w(r))),
  })
  return { db: { select, insert, update, delete: remove } }
})

import { PgDialect } from "drizzle-orm/pg-core"
import { bookings, companies, companyMembers, newsletterBlocklist, relanceAccounts, relanceSends } from "@/lib/db/schema"
import {
  DEMO_CATALOGUE,
  loadRelanceData,
  loadSnapshots,
  recordAdminVisit,
  recordFillRequest,
  recordHoursSaved,
  relanceStore,
  setRelancePaused,
} from "@/lib/relances/store"

const rows = (t: unknown) => fake.tables.get(t) ?? []
const account = (id: number) => rows(relanceAccounts).find((r) => r.companyId === id)
const send = (companyId: number) => ({ companyId, blocker: "services" as const, rank: 1, email: "Pro@Garage.fr", subject: "s", dayKey: "2026-12-14" })

beforeEach(() => {
  fake.tables.clear()
  fake.selections.length = 0
  const company = (id: number) => ({ id, companyId: id, name: `Garage ${id}`, slug: `g${id}`, email: `c${id}@garage.fr`, createdAt: new Date("2026-11-01"), serviceCount: 0, openDays: 0, bookingCount: 0, firstServiceAt: null })
  fake.tables.set(companies, [company(A), company(B)])
  fake.tables.set(companyMembers, [
    { companyId: A, role: "OWNER", email: "a@garage.fr", name: "Anna" },
    { companyId: B, role: "OWNER", email: "b@garage.fr", name: "Bruno" },
  ])
  fake.tables.set(bookings, [A, B, B].map((companyId) => ({ companyId, isDemoData: false, createdAt: new Date("2026-12-10") })))
})

describe("L168 base : une entreprise ne lit ni ne modifie que la sienne", () => {
  it("lectures : envois, réglages, état et réservations", async () => {
    await relanceStore.claimSend(send(A))
    await relanceStore.claimSend(send(B))
    await setRelancePaused(B, true)
    const data = await loadRelanceData(B)
    expect(data.sends.map((s) => s.companyId)).toEqual([B])
    expect(data.accounts.map((s) => s.companyId)).toEqual([B])
    const [snapshot, ...rest] = await loadSnapshots(A)
    expect(rest).toEqual([])
    expect(snapshot).toMatchObject({ companyId: A, ownerEmail: "a@garage.fr", paused: false })
    expect(snapshot.sends).toHaveLength(1)
    expect(await relanceStore.countBookingsSince(A, new Date("2026-12-01"))).toBe(1)
    expect(await relanceStore.hasSendForCompany(A, "2026-12-14")).toBe(true)
  })

  it("chaque sous-requête de la liste est liée à l'entreprise de la ligne", async () => {
    await loadSnapshots(A)
    const fields = fake.selections.find((f) => "serviceCount" in f)!
    for (const name of ["serviceCount", "firstServiceAt", "openDays", "customHours", "bookingCount"]) {
      expect(new PgDialect().sqlToQuery(fields[name] as never).sql, name).toContain('."companyId" = "companies"."id"')
    }
  })

  it("activé, visite connue, désinscrit et demande se déduisent de la base", async () => {
    const [before] = await loadSnapshots(A)
    expect(before).toMatchObject({ activated: false, visitKnown: false, unsubscribed: false, fillRequested: false })
    fake.tables.set(newsletterBlocklist, [{ email: "a@garage.fr" }])
    await recordFillRequest(A)
    expect((await loadSnapshots(A))[0]).toMatchObject({ activated: false, unsubscribed: true, fillRequested: true })
    // Visite notée, puis déconnecté (plus de session) : reste activé.
    await recordAdminVisit(A)
    expect((await loadSnapshots(A))[0]).toMatchObject({ activated: true, visitKnown: true })
    // Session seule, sans visite notée.
    rows(companyMembers).push({ companyId: B, role: "EMPLOYEE", last: "2026-12-10 10:00:00" })
    expect((await loadSnapshots(B))[0]).toMatchObject({ activated: true, visitKnown: true, unsubscribed: false })
  })

  it("réservation ouverte : ni mode coupé, ni licence sans réservation en ligne", async () => {
    rows(bookings).length = 0
    expect((await loadSnapshots(A))[0].bookingOpen).toBe(true)
    expect((await loadSnapshots(B))[0].bookingOpen).toBe(false)
    Object.assign(rows(companies)[0], { bookingMode: "DISABLED" })
    expect((await loadSnapshots(A))[0].bookingOpen).toBe(false)
  })

  it("activé par les données saisies, sans session ni visite", async () => {
    for (const field of ["serviceCount", "bookingCount"]) {
      Object.assign(rows(companies)[0], { serviceCount: 0, bookingCount: 0, [field]: 1 })
      expect((await loadSnapshots(A))[0], field).toMatchObject({ activated: true, visitKnown: false })
    }
  })

  it("les prestations d'exemple au prix d'origine ne comptent pas ; même catalogue que la démo", async () => {
    await loadSnapshots(A)
    const fields = fake.selections.find((f) => "serviceCount" in f)!
    for (const name of ["serviceCount", "firstServiceAt"]) {
      const query = new PgDialect().sqlToQuery(fields[name] as never)
      expect(query.sql, name).toContain('(sv."slug", sv."basePriceCents") NOT IN')
      expect(query.params, name).toEqual(DEMO_CATALOGUE.flat())
    }
    const provision = readFileSync("lib/company/provision.ts", "utf8")
    const seed = provision.slice(provision.indexOf("const DEMO_SERVICES"), provision.indexOf("const DEMO_OPTIONS"))
    expect([...seed.matchAll(/slug: "([^"]+)", base: (\d+)/g)].map((m) => [m[1], Number(m[2])])).toEqual(DEMO_CATALOGUE)
  })

  it("écritures : pause, visite, horaires et demande ne touchent que l'entreprise visée", async () => {
    await setRelancePaused(B, false)
    await setRelancePaused(A, true)
    await recordHoursSaved(A)
    await recordAdminVisit(A)
    expect(await recordFillRequest(A)).toMatchObject({ name: `Garage ${A}` })
    expect(account(B)).toEqual({ id: 1, companyId: B, paused: false })
    expect(account(A)).toMatchObject({ paused: true })
    // Seconde demande et seconde visite du jour : rien de réécrit.
    const { fillRequestedAt, lastVisitAt } = account(A)!
    expect(await recordFillRequest(A)).toBeNull()
    await recordAdminVisit(A)
    expect(account(A)).toMatchObject({ fillRequestedAt, lastVisitAt })
  })

  it("réservation d'un envoi unique ; finir ou rendre exige la bonne entreprise", async () => {
    const id = (await relanceStore.claimSend(send(A)))!
    expect(await relanceStore.claimSend(send(A))).toBeNull()
    await relanceStore.finishSend(B, id, { ok: true })
    await relanceStore.releaseSend(B, id)
    expect(rows(relanceSends)).toHaveLength(1)
    expect(rows(relanceSends)[0]).toMatchObject({ status: "sending", email: "pro@garage.fr" })
    await relanceStore.releaseSend(A, id)
    expect(rows(relanceSends)).toHaveLength(0)
  })
})
