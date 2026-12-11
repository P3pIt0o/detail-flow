import { beforeEach, describe, expect, it, vi } from "vitest"

/** L152 — les offres « jours creux » ne remplissent ni la liste des codes promo ni le journal Flow. */
type Row = Record<string, unknown>
type Cond = (row: Row) => boolean
const h = vi.hoisted(() => ({ tables: {} as Record<string, Row[]> }))

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/admin", () => ({ requireCompanyMember: async () => ({ tenant: { id: 1 } }) }))
vi.mock("@/lib/promo/service", () => ({ normalizePromoCode: (c: string) => c }))
vi.mock("drizzle-orm", () => ({
  eq: (c: string, v: unknown): Cond => (r) => r[c] === v,
  inArray: (c: string, vs: unknown[]): Cond => (r) => vs.includes(r[c]),
  isNotNull: (c: string): Cond => (r) => r[c] != null,
  and: (...cs: Cond[]): Cond => (r) => cs.every((c) => c(r)),
  desc: (c: string) => c,
}))
vi.mock("@/lib/db/schema", () => {
  const table = (name: string, cols: string) => ({ __t: name, ...Object.fromEntries(cols.split(" ").map((c) => [c, c])) })
  return {
    promoCodes: table("promos", "id companyId code rules createdAt"),
    services: table("services", "id companyId"),
    flowMessages: table("messages", "companyId kind status recipientName sentAt"),
    flowJournal: table("journal", "companyId bookingId question outcome createdAt"),
    flowSocialPosts: table("posts", "companyId createdAt"),
    bookings: table("bookings", "id companyId customerName"),
  }
})
// Fausse base : filtre, trie (décroissant) puis limite, comme la vraie.
vi.mock("@/lib/db", () => ({
  db: {
    select: (fields: Record<string, string>) => ({
      from: ({ __t }: { __t: string }) => {
        let cond: Cond = () => true
        let by = ""
        let lim = Infinity
        const q = {
          where: (c: Cond) => ((cond = c), q),
          orderBy: (c: string) => ((by = c), q),
          limit: (n: number) => ((lim = n), q),
          then: (res: (v: Row[]) => unknown) => {
            const rows = (h.tables[__t] ?? []).filter(cond)
            rows.sort((a, b) => Number(b[by] ?? 0) - Number(a[by] ?? 0))
            return Promise.resolve(rows.slice(0, lim).map((r) => Object.fromEntries(Object.entries(fields).map(([k, c]) => [k, r[c]])))).then(res)
          },
        }
        return q
      },
    }),
  },
}))

import { listPromoCodes } from "@/app/admin/(dashboard)/parametres/promo-actions"
import { FLOW_JOURNAL_MAX } from "@/lib/flow/home"
import { loadFlowJournal } from "@/lib/flow/home-store"

beforeEach(() => {
  h.tables = {}
})

describe("L152 — listes du pro", () => {
  it("les codes personnels des offres n'apparaissent pas dans « Codes promo »", async () => {
    h.tables.promos = [
      { id: 1, companyId: 1, code: "ETE10", rules: null },
      { id: 2, companyId: 1, code: "BCDFGH2345", rules: { serviceIds: [3], onlyDate: "2026-12-08", personal: true } },
      { id: 3, companyId: 1, code: "CIBLE", rules: { serviceIds: [3] } },
      { id: 4, companyId: 2, code: "AUTRE", rules: null },
    ]
    expect((await listPromoCodes()).map((p) => p.code)).toEqual(["ETE10", "CIBLE"])
  })

  it("des offres envoyées en masse n'évincent pas les autres entrées du journal", async () => {
    const msg = (kind: string, sentAt: string) => ({ companyId: 1, kind, status: "sent", recipientName: kind, sentAt: new Date(sentAt) })
    h.tables.messages = [
      msg("followup", "2026-12-01T08:00:00Z"),
      ...Array.from({ length: FLOW_JOURNAL_MAX }, () => msg("gap", "2026-12-05T08:00:00Z")),
    ]
    expect((await loadFlowJournal(1)).map((e) => e.kind)).toEqual(["followup"])
  })
})
