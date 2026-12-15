import { PgDialect } from "drizzle-orm/pg-core"
import { describe, expect, it, vi } from "vitest"

const A = 11
const B = 22
// Deux tenants, un prospect chacun : la fausse base applique réellement les filtres de la requête.
const rows = [
  { id: 1, companyId: A, contactName: "Camille Martin" },
  { id: 2, companyId: B, contactName: "Dominique Leroy" },
]

vi.mock("server-only", () => ({}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => false }))
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (cond: never) => ({
          limit: async () => {
            const { sql, params } = new PgDialect().sqlToQuery(cond)
            expect(sql).toContain('"companyId"')
            if (params.length === 1) return rows.filter((r) => r.companyId === params[0])
            expect(sql).toContain(" and ")
            return rows.filter((r) => r.id === params[0] && r.companyId === params[1])
          },
          orderBy: async () => [],
        }),
      }),
    }),
  },
}))

import { getLeadsAccess } from "@/lib/leads/access"
import { getLeadDetail } from "@/lib/leads/server"

describe("L89 — lecture seule : isolation A/B", () => {
  it("A en lecture seule lit son prospect, jamais celui de B", async () => {
    expect(await getLeadsAccess(A)).toBe("read_only")
    expect((await getLeadDetail(A, 1))?.lead.contactName).toBe("Camille Martin")
    expect(await getLeadDetail(A, 2)).toBeNull()
  })
})
