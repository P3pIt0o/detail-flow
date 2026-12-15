/**
 * L185 — « Acompte en retard » sur l'écran Aujourd'hui : chaque entreprise ne compte que
 * ses réservations. PostgreSQL en mémoire (PGlite).
 */
import { PGlite } from "@electric-sql/pglite"
import { PgDialect } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: {} }))

import { buildTodayModel, type TodayData } from "@/lib/admin/today"
import { lateDepositCountSql } from "@/lib/admin/today-query"

const pg = new PGlite()

beforeAll(async () => {
  await pg.exec(`create table bookings (
    id serial primary key, "companyId" int not null, status text not null, date date not null,
    "depositStatus" text, "depositDueAt" timestamp)`)
  await pg.exec(`insert into bookings ("companyId", status, date, "depositStatus", "depositDueAt") values
    (1, 'pending_deposit', '2099-01-10', 'pending', '2020-01-01'),
    (1, 'pending_deposit', '2099-01-11', 'pending', '2020-01-01'),
    (1, 'pending_deposit', '2099-01-12', 'received', '2020-01-01'),
    (1, 'pending_deposit', '2099-01-13', 'pending', '2099-01-01'),
    (1, 'confirmed', '2099-01-14', 'pending', '2020-01-01'),
    (2, 'pending_deposit', '2099-01-10', 'pending', '2020-01-01')`)
})
afterAll(() => pg.close())

async function count(companyId: number): Promise<number> {
  const q = new PgDialect().sqlToQuery(sql`select ${lateDepositCountSql(companyId, "2026-01-01")} as n`)
  const result = await pg.query<{ n: number }>(q.sql, q.params)
  return result.rows[0].n
}

describe("L185 — compteur des acomptes en retard", () => {
  it("ne compte que les acomptes attendus et dépassés de l'entreprise", async () => {
    expect(await count(1)).toBe(2)
  })

  it("l'entreprise B ne voit pas les retards de A, et inversement", async () => {
    expect(await count(2)).toBe(1)
    expect(await count(3)).toBe(0)
  })
})

describe("L185 — libellé de l'écran Aujourd'hui", () => {
  const model = (lateDepositCount: number) =>
    JSON.stringify(
      buildTodayModel(
        {
          today: "2026-11-29",
          settings: { businessName: "A", billingConfirmed: true } as TodayData["settings"],
          serviceCount: 1,
          vehicleTypeCount: 1,
          openDayCount: 1,
          publishedPage: true,
          hasBooking: true,
          todayBookings: [],
          nextBooking: null,
          lapsed: null,
          pendingDeposit: 1,
          lateDepositCount,
          requests: { newCount: 0, acceptedCount: 0, quoteSentCount: 0, firstActionId: null },
          unpaid: { count: 0, cents: 0, currencies: [], firstId: null },
          subscriptionRequests: 0,
          cancellationRequests: 0,
          leadsDue: 0,
          figures: null,
        },
        {
          href: (p) => p,
          intent: null,
          customSiteKey: null,
          distributionMode: null,
          siteTextComplete: true,
          paymentsEnabled: false,
          shareUrl: "https://x.fr",
        },
      ),
    )

  it("en retard seulement quand le compteur l'indique", () => {
    expect(model(1)).toContain("Acompte en retard")
    expect(model(0)).toContain("Acompte en attente")
    expect(model(0)).not.toContain("Acompte en retard")
  })
})
