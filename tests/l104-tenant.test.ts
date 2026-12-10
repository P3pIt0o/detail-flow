import { beforeEach, describe, expect, it, vi } from "vitest"
import { PgDialect } from "drizzle-orm/pg-core"
import type { SQL } from "drizzle-orm"

/** Filtres réellement envoyés à la base par les actions de l'écran « Nouveau RDV ». */
const wheres: SQL[] = []

vi.mock("@/lib/db", () => {
  const chain = () => {
    const q: Record<string, unknown> = {}
    for (const m of ["from", "limit", "orderBy", "innerJoin"]) q[m] = () => q
    q.where = (cond: SQL) => {
      wheres.push(cond)
      return q
    }
    q.then = (ok: (rows: unknown[]) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve([]).then(ok, ko)
    q.catch = (ko: (e: unknown) => unknown) => Promise.resolve([]).catch(ko)
    return q
  }
  return { db: { select: () => chain() }, pool: {} }
})
vi.mock("@/lib/tenant", () => ({ resolveRequestTenant: async () => null }))
vi.mock("@/lib/admin", () => ({ requireCompanyMember: async () => ({ tenant: { id: 2, status: "ACTIVE" } }) }))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

import { dayAgendaAction, previewNewBookingAction } from "@/app/admin/(dashboard)/reservations/nouveau/actions"
import NewBookingPage from "@/app/admin/(dashboard)/reservations/nouveau/page"

const input = {
  lines: [{ vehicleTypeId: 3, serviceId: 10, optionIds: [], brand: "Audi", model: "A3" }],
  date: "2026-12-14",
  startTime: "10:00",
  address: "12 rue des Lilas, 01630 Challex",
  locationType: "client" as const,
  sendEmail: false,
  confirmWarnings: false,
}
const query = (c: SQL) => new PgDialect().sqlToQuery(c)

beforeEach(() => {
  wheres.length = 0
})

describe("tenant B : toute lecture est bornée à son entreprise, même avec un identifiant du tenant A", () => {
  it("fiche client", async () => {
    expect(await previewNewBookingAction({ ...input, client: { id: 7 } })).toMatchObject({ ok: false })
    const q = query(wheres[0])
    expect(q.sql).toContain('"clients"."companyId" =')
    expect(q.params).toEqual([7, 2])
  })
  it("client connu par une réservation", async () => {
    expect(await previewNewBookingAction({ ...input, client: { bookingId: 55 } })).toMatchObject({ ok: false })
    const q = query(wheres[0])
    expect(q.sql).toContain('"bookings"."companyId" =')
    expect(q.params).toEqual([55, 2])
  })
  it("écran « Nouveau RDV » : chaque lecture porte l'entreprise de la session", async () => {
    await NewBookingPage({ searchParams: Promise.resolve({ client: "7" }) })
    expect(wheres.length).toBeGreaterThanOrEqual(6)
    for (const w of wheres) {
      const q = query(w)
      // La table `companies` (fuseau) est bornée par son propre identifiant.
      expect(q.sql).toMatch(/"companyId" =|"companies"\."id" =/)
      expect(q.params).toContain(2)
    }
  })
  it("RDV du jour", async () => {
    expect(await dayAgendaAction("2026-12-14")).toEqual({ ok: true, lines: [] })
    const q = query(wheres[0])
    expect(q.sql).toContain('"bookings"."companyId" =')
    expect(q.params).toContain(2)
  })
})
