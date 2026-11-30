import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L132 — le VRAI `home-store.ts` face à une fausse base à deux entreprises qui évalue les conditions :
 * retirer un filtre `companyId` fait échouer ces tests. Le tenant B ne voit ni le journal ni les
 * publications du tenant A ; tables absentes → liste vide, jamais d'erreur.
 */
vi.mock("server-only", () => ({}))

type Row = Record<string, unknown>
type Cond = (row: Row) => boolean

const h = vi.hoisted(() => ({ tables: {} as Record<string, Row[]>, fail: null as unknown }))

vi.mock("@/lib/db/schema", () => {
  const table = (name: string, cols: string[]) => ({ __t: name, ...Object.fromEntries(cols.map((c) => [c, c])) })
  return {
    flowMessages: table("messages", ["id", "companyId", "kind", "status", "recipientName", "sentAt"]),
    flowJournal: table("journal", ["id", "companyId", "bookingId", "question", "outcome", "createdAt"]),
    flowSocialPosts: table("posts", ["id", "companyId", "createdAt"]),
    bookings: table("bookings", ["id", "companyId", "customerName"]),
  }
})

vi.mock("drizzle-orm", () => ({
  eq: (c: string, v: unknown): Cond => (r) => r[c] === v,
  inArray: (c: string, vs: unknown[]): Cond => (r) => vs.includes(r[c]),
  isNotNull: (c: string): Cond => (r) => r[c] != null,
  and: (...cs: Cond[]): Cond => (r) => cs.every((c) => c(r)),
  desc: (c: string) => c,
}))

vi.mock("@/lib/db", () => {
  type T = { __t: string }
  const project = (fields: Record<string, string>, r: Row) => Object.fromEntries(Object.entries(fields).map(([k, c]) => [k, r[c]]))
  return {
    db: {
      select: (fields: Record<string, string>) => ({
        from: (t: T) => {
          let cond: Cond = () => true
          let by: string | null = null
          let lim = Infinity
          const q = {
            where: (c: Cond) => ((cond = c), q),
            orderBy: (c: string) => ((by = c), q),
            limit: (n: number) => ((lim = n), q),
            then: (res: (v: Row[]) => unknown, rej: (e: unknown) => unknown) => {
              if (h.fail) return Promise.reject(h.fail).then(res, rej)
              const rows = (h.tables[t.__t] ?? []).filter(cond)
              if (by) rows.sort((a, b) => (b[by!] as Date).getTime() - (a[by!] as Date).getTime())
              return Promise.resolve(rows.slice(0, lim).map((r) => project(fields, r))).then(res, rej)
            },
          }
          return q
        },
      }),
    },
  }
})

import { lastSocialPostAt, loadFlowJournal } from "@/lib/flow/home-store"

const A = 1
const B = 2
const t = (iso: string) => new Date(iso)

beforeEach(() => {
  h.fail = null
  h.tables = {
    messages: [
      { id: 1, companyId: A, kind: "followup", status: "sent", recipientName: "Julie Bernard", sentAt: t("2026-11-30T08:00:00Z") },
      { id: 2, companyId: A, kind: "weather", status: "proposed", recipientName: "Marc Petit", sentAt: null },
      { id: 3, companyId: B, kind: "season", status: "sent", recipientName: "Zoé B", sentAt: t("2026-11-29T08:00:00Z") },
    ],
    journal: [
      { id: 1, companyId: A, bookingId: 10, question: "review", outcome: "sent", createdAt: t("2026-11-30T07:00:00Z") },
      { id: 2, companyId: A, bookingId: 11, question: "review", outcome: "auto:sent", createdAt: t("2026-11-28T07:00:00Z") },
      { id: 3, companyId: A, bookingId: 12, question: "review", outcome: "opted_out", createdAt: t("2026-11-28T07:00:00Z") },
      { id: 4, companyId: A, bookingId: 13, question: "feeling", outcome: "noted", createdAt: t("2026-11-28T07:00:00Z") },
    ],
    bookings: [
      { id: 10, companyId: A, customerName: "Léa Martin" },
      { id: 11, companyId: A, customerName: "Paul Roux" },
      // même id de réservation chez B : jamais lu pour A
      { id: 99, companyId: B, customerName: "Intrus" },
    ],
    posts: [{ id: 1, companyId: A, createdAt: t("2026-11-27T10:00:00Z") }],
  }
})

describe("L132 — journal Flow (home-store)", () => {
  it("tenant A : messages envoyés + demandes d'avis envoyées, rien d'autre", async () => {
    const rows = await loadFlowJournal(A)
    expect(rows).toEqual(
      expect.arrayContaining([
        { at: t("2026-11-30T08:00:00Z"), kind: "followup", name: "Julie Bernard" },
        { at: t("2026-11-30T07:00:00Z"), kind: "review", name: "Léa Martin" },
        { at: t("2026-11-28T07:00:00Z"), kind: "review", name: "Paul Roux" },
      ]),
    )
    expect(rows).toHaveLength(3)
  })

  it("tenant B ne voit pas le journal de A (et A ne voit pas B)", async () => {
    h.tables.journal.push({ id: 5, companyId: B, bookingId: 10, question: "review", outcome: "sent", createdAt: t("2026-11-30T09:00:00Z") })
    const rows = await loadFlowJournal(B)
    expect(rows.map((r) => r.name)).not.toContain("Julie Bernard")
    expect(rows.map((r) => r.name)).not.toContain("Léa Martin") // réservation 10 appartient à A
    expect(rows).toEqual(
      expect.arrayContaining([{ at: t("2026-11-29T08:00:00Z"), kind: "season", name: "Zoé B" }]),
    )
    expect((await loadFlowJournal(A)).map((r) => r.name)).not.toContain("Zoé B")
  })

  it("tables absentes → liste vide, publication inconnue", async () => {
    h.fail = Object.assign(new Error('relation "flow_messages" does not exist'), { code: "42P01" })
    await expect(loadFlowJournal(A)).resolves.toEqual([])
    await expect(lastSocialPostAt(A)).resolves.toBeUndefined()
  })
})

describe("L132 — dernière publication Instagram (home-store)", () => {
  it("par entreprise : A a publié, B jamais", async () => {
    expect(await lastSocialPostAt(A)).toEqual(t("2026-11-27T10:00:00Z"))
    expect(await lastSocialPostAt(B)).toBeNull()
  })
})
