import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L134 — le VRAI `store.ts` face à une fausse base à deux entreprises qui évalue les conditions
 * et l'ordre : retirer un filtre `companyId` fait échouer ces tests (rotation, données de visite).
 */
vi.mock("server-only", () => ({}))

type Row = Record<string, unknown>
type Cond = (row: Row) => boolean

const h = vi.hoisted(() => ({ tables: {} as Record<string, Row[]> }))

vi.mock("@/lib/db/schema", () => {
  const table = (name: string, cols: string[]) => ({ __t: name, ...Object.fromEntries(cols.map((c) => [c, c])) })
  return {
    socialAccounts: table("accounts", ["id", "companyId", "provider"]),
    flowSocialPosts: table("posts", ["id", "companyId", "status", "caption", "createdAt"]),
    bookings: table("bookings", ["id", "companyId", "status", "totalDurationMin"]),
    bookingItems: table("items", ["id", "bookingId", "serviceName", "vehicleBrand", "vehicleModel"]),
  }
})

vi.mock("drizzle-orm", () => ({
  eq: (c: string, v: unknown): Cond => (r) => r[c] === v,
  ne: (c: string, v: unknown): Cond => (r) => r[c] != null && r[c] !== v,
  gt: (): Cond => () => true,
  lte: (): Cond => () => true,
  isNull: (c: string): Cond => (r) => r[c] == null,
  and: (...cs: Cond[]): Cond => (r) => cs.every((c) => c(r)),
  or: (...cs: Cond[]): Cond => (r) => cs.some((c) => c(r)),
  asc: (c: string) => ({ c, dir: 1 }),
  desc: (c: string) => ({ c, dir: -1 }),
}))

vi.mock("@/lib/db", () => {
  type T = { __t: string }
  type Order = { c: string; dir: number }
  const key = (v: unknown) => (v instanceof Date ? v.getTime() : (v as number))
  const project = (fields: Record<string, string> | undefined, r: Row) =>
    fields ? Object.fromEntries(Object.entries(fields).map(([k, c]) => [k, r[c]])) : { ...r }
  const db = {
    select: (fields?: Record<string, string>) => ({
      from: (t: T) => {
        let cond: Cond = () => true
        let lim = Infinity
        let orders: Order[] = []
        const q = {
          where: (c: Cond) => ((cond = c), q),
          orderBy: (...o: Order[]) => ((orders = o), q),
          limit: (n: number) => ((lim = n), q),
          then: (res: (v: Row[]) => unknown, rej: (e: unknown) => unknown) => {
            const rows = h.tables[t.__t].filter(cond)
            for (const o of [...orders].reverse()) rows.sort((a, b) => (key(a[o.c]) - key(b[o.c])) * o.dir)
            return Promise.resolve(rows.slice(0, lim).map((r) => project(fields, r))).then(res, rej)
          },
        }
        return q
      },
    }),
  }
  return { db }
})

import { getVisitPostDetails, recentPostCaptions } from "@/lib/flow/social/store"

const at = (d: number) => new Date(Date.UTC(2026, 10, d))

beforeEach(() => {
  h.tables = {
    accounts: [],
    posts: [
      { id: 1, companyId: 1, status: "published", caption: "A1", createdAt: at(1) },
      { id: 2, companyId: 2, status: "published", caption: "B-récent", createdAt: at(28) },
      { id: 3, companyId: 1, status: "failed", caption: "A3", createdAt: at(3) },
      { id: 4, companyId: 1, status: "scheduled", caption: "A4", createdAt: at(4) },
      { id: 5, companyId: 1, status: "cancelled", caption: "A5", createdAt: at(5) },
      { id: 6, companyId: 1, status: "published", caption: "A6", createdAt: at(6) },
      { id: 7, companyId: 1, status: "published", caption: "A7", createdAt: at(7) },
    ],
    bookings: [
      { id: 501, companyId: 1, status: "completed", totalDurationMin: 270 },
      { id: 502, companyId: 1, status: "confirmed", totalDurationMin: 60 },
      { id: 601, companyId: 2, status: "completed", totalDurationMin: 90 },
    ],
    items: [
      { id: 11, bookingId: 501, serviceName: "Polissage complet", vehicleBrand: "Peugeot", vehicleModel: "3008" },
      { id: 12, bookingId: 501, serviceName: "Option", vehicleBrand: "Autre", vehicleModel: "X" },
      { id: 21, bookingId: 601, serviceName: "Cuir", vehicleBrand: "Audi", vehicleModel: "A3" },
    ],
  }
})

describe("L134 — légendes récentes (rotation)", () => {
  it("les 5 plus récentes de l'entreprise, tous statuts, de la plus récente à la plus ancienne", async () => {
    expect(await recentPostCaptions(1, 5)).toEqual(["A7", "A6", "A5", "A4", "A3"])
  })

  it("entreprise B : ne voit que les siennes ; A ne voit jamais celles de B", async () => {
    expect(await recentPostCaptions(2, 5)).toEqual(["B-récent"])
    expect(await recentPostCaptions(1, 10)).not.toContain("B-récent")
  })

  it("table absente : liste vide, aucun plantage", async () => {
    const err = Object.assign(new Error("missing"), { code: "42P01" })
    h.tables.posts = {
      filter: () => {
        throw err
      },
    } as unknown as Row[]
    expect(await recentPostCaptions(1, 5)).toEqual([])
  })
})

describe("L134 — données de la visite", () => {
  it("visite terminée à une prestation : prestation, marque, modèle et durée", async () => {
    expect(await getVisitPostDetails(2, 601)).toEqual({ id: 601, serviceName: "Cuir", brand: "Audi", model: "A3", durationMin: 90 })
  })

  it("visite à plusieurs prestations : 1re prestation, durée du rendez-vous non affichée (revue)", async () => {
    expect(await getVisitPostDetails(1, 501)).toEqual({
      id: 501,
      serviceName: "Polissage complet",
      brand: "Peugeot",
      model: "3008",
      durationMin: null,
    })
  })

  it("visite de B demandée par A, visite non terminée, identifiant invalide : null", async () => {
    expect(await getVisitPostDetails(1, 601)).toBeNull()
    expect(await getVisitPostDetails(2, 501)).toBeNull()
    expect(await getVisitPostDetails(1, 502)).toBeNull()
    expect(await getVisitPostDetails(1, -1)).toBeNull()
    expect(await getVisitPostDetails(1, Number.NaN)).toBeNull()
  })
})
