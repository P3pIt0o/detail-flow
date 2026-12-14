import { beforeEach, describe, expect, it, vi } from "vitest"

/** L94, boucle 6 — repli sur l'appartenance : gérant avant Collaborateur, puis l'entreprise la plus ancienne. */
type Row = { role: string; createdAt: number; id: number; status: string }
type Key = (r: Row) => number | boolean
const s = vi.hoisted(() => ({ rows: [] as unknown[] }))

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async () => ({ user: { id: "u1" } }) } } }))
vi.mock("drizzle-orm", () => ({
  and: () => null,
  eq: (col: string, v: unknown) => (r: Record<string, unknown>) => r[col] === v,
  asc: (k: unknown) => (typeof k === "function" ? k : (r: Record<string, unknown>) => r[k as string]),
}))
vi.mock("@/lib/db/schema", () => ({
  companies: { createdAt: "createdAt" },
  companyMembers: { role: "role" },
  user: {},
}))
vi.mock("@/lib/db", () => {
  let keys: Key[] = []
  const q = {
    from: () => q,
    innerJoin: () => q,
    where: () => q,
    orderBy: (...k: Key[]) => ((keys = k), q),
    limit: async () =>
      [...(s.rows as Row[])]
        .sort((a, b) => keys.reduce((d, k) => d || Number(k(a)) - Number(k(b)), 0))
        .slice(0, 1)
        .map((company) => ({ company })),
  }
  return { db: { select: () => q } }
})

import { getTenantFromMembership } from "@/lib/tenant"

const row = (id: number, role: string, createdAt: number): Row => ({ id, role, createdAt, status: "ACTIVE" })

beforeEach(() => {
  s.rows = []
})

describe("L94 — entreprise retenue sans sous-domaine", () => {
  it("un propriétaire invité ailleurs reste chez lui, même si l'autre entreprise est plus ancienne", async () => {
    s.rows = [row(1, "EMPLOYEE", 1), row(2, "OWNER", 2)]
    expect((await getTenantFromMembership())?.id).toBe(2)
  })

  it("à rôle de gérant : la plus ancienne ; Collaborateur seul : son entreprise", async () => {
    s.rows = [row(3, "ADMIN", 3), row(2, "OWNER", 2)]
    expect((await getTenantFromMembership())?.id).toBe(2)
    s.rows = [row(4, "EMPLOYEE", 4)]
    expect((await getTenantFromMembership())?.id).toBe(4)
  })
})
