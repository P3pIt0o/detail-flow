import { describe, expect, it, vi } from "vitest"
import type { SQL } from "drizzle-orm"
import { PgDialect } from "drizzle-orm/pg-core"

const state = vi.hoisted(() => ({ fields: {} as Record<string, unknown> }))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/company/publication", () => ({ getPublicationFlagsMap: async () => new Map() }))
vi.mock("@/lib/db", () => ({
  db: {
    select: (fields: Record<string, unknown>) => {
      state.fields = fields
      return { from: () => ({ orderBy: async () => [] }) }
    },
  },
}))

import { listCompanies } from "@/lib/super-admin/queries"

const text = (name: string) => new PgDialect().sqlToQuery(state.fields[name] as SQL).sql

describe("L157 compteurs de la liste des entreprises", () => {
  it("les réservations de démonstration ne comptent pas", async () => {
    await listCompanies()
    expect(text("bookingCount")).toContain('b."isDemoData" = false')
    expect(text("bookingCount")).toContain('b."companyId" = "companies"."id"')
  })
  it("les prestations sont comptées par entreprise", async () => {
    await listCompanies()
    expect(text("serviceCount")).toContain('sv."companyId" = "companies"."id"')
  })
})
