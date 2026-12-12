/**
 * L94 — Test d'intégration OPTIONNEL : deux réservations simultanées sur le dernier créneau d'un
 * collaborateur, sur une VRAIE base PostgreSQL → une seule attribution.
 *
 * Ne s'exécute QUE si CUSTOMER_SUBSCRIPTIONS_TEST_DATABASE_URL est défini (même garde que les autres
 * tests BDD). Base jetable, migration scripts/team-staff-migration.sql appliquée MANUELLEMENT.
 * Lancement : node .claude/hooks/dfguard.mjs check L94
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", async () => {
  const { Pool } = await import("pg")
  const { drizzle } = await import("drizzle-orm/node-postgres")
  const url = process.env.CUSTOMER_SUBSCRIPTIONS_TEST_DATABASE_URL
  const pool = url ? new Pool({ connectionString: url, max: 6 }) : null
  return { db: pool ? drizzle(pool) : {}, pool }
})

import { sql } from "drizzle-orm"
import * as dbModule from "@/lib/db"
import { attachStaff, pickStaff } from "@/lib/team/staff-assignment"

type Pool = import("pg").Pool
const { db, pool } = dbModule as unknown as { db: typeof import("@/lib/db").db; pool: Pool | null }

const TEST_URL = process.env.CUSTOMER_SUBSCRIPTIONS_TEST_DATABASE_URL
const KNOWN_PROJECT_URL_VARS = ["DATABASE_URL", "NEON_DATABASE_URL", "NEON_DATABASE_URL_UNPOOLED", "NEON_POSTGRES_URL", "NEON_POSTGRES_URL_NON_POOLING", "NEON_POSTGRES_URL_NO_SSL", "NEON_POSTGRES_PRISMA_URL"]
const KNOWN_PROJECT_HOST_VARS = ["NEON_PGHOST", "NEON_PGHOST_UNPOOLED", "NEON_POSTGRES_HOST"]
const normalizeHost = (host: string) => host.toLowerCase().replace("-pooler.", ".")
const hostOf = (url: string) => {
  try {
    return normalizeHost(new URL(url).hostname)
  } catch {
    return null
  }
}

// Copie de la garde des tests BDD existants (importer ces fichiers relancerait leurs tests).
function assertSafeTestDatabaseUrl(url: string | undefined, env: NodeJS.ProcessEnv = process.env): string {
  if (!url) throw new Error("CUSTOMER_SUBSCRIPTIONS_TEST_DATABASE_URL absent : test refusé.")
  const host = hostOf(url)
  if (!host) throw new Error("CUSTOMER_SUBSCRIPTIONS_TEST_DATABASE_URL invalide.")
  if (/(^|[^a-z])(prod|production|main)([^a-z]|$)/i.test(url)) throw new Error("URL de test refusée : environnement production/main.")
  const forbidden = new Set<string>()
  for (const name of KNOWN_PROJECT_URL_VARS) {
    const h = env[name] ? hostOf(env[name]!) : null
    if (h) forbidden.add(h)
  }
  for (const name of KNOWN_PROJECT_HOST_VARS) if (env[name]) forbidden.add(normalizeHost(env[name]!))
  if (forbidden.has(host)) throw new Error("URL de test refusée : même hôte qu'une base connue du projet.")
  return url
}

describe.skipIf(!TEST_URL)("L94 — deux réservations simultanées, un seul collaborateur (vraie base)", () => {
  let p: Pool
  let companyId: number

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(TEST_URL)
    if (!pool) throw new Error("Pool de test absent.")
    p = pool
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const r = await p.query<{ id: number }>(
      `INSERT INTO companies (name, slug, "licensePlan") VALUES ($1, $2, 'ENTERPRISE') RETURNING id`,
      [`IT L94 ${suffix}`, `it-l94-${suffix}`],
    )
    companyId = r.rows[0].id
    for (let d = 0; d <= 6; d++) {
      await p.query(`INSERT INTO business_hours ("companyId", "dayOfWeek", "isOpen", "openTime", "closeTime") VALUES ($1, $2, true, '09:00', '18:00')`, [companyId, d])
    }
  })

  afterAll(async () => {
    if (p && companyId) {
      for (const t of ["booking_staff", "bookings", "business_hours"]) await p.query(`DELETE FROM ${t} WHERE "companyId" = $1`, [companyId])
      await p.query(`DELETE FROM companies WHERE id = $1`, [companyId])
    }
    await p?.end()
  })

  it("une seule des deux obtient le créneau", async () => {
    const date = "2035-03-05"
    // Profil passé en mémoire : seul `booking_staff` / `bookings` portent la concurrence testée.
    const staff = [{ id: 900001, sortOrder: 0, hours: [], timeOff: [], serviceIds: [] }]
    const book = (n: number) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${companyId}, 350305)`)
        const staffId = await pickStaff(tx, { companyId, staff, date, startMin: 600, durationMin: 60, serviceIds: [] })
        if (staffId == null) return false
        const r = await tx.execute(sql`
          INSERT INTO bookings ("companyId", reference, "customerName", "customerEmail", "customerPhone", address, date, "startTime", "endTime", status)
          VALUES (${companyId}, ${`IT-L94-${companyId}-${n}`}, 'Test', 't@example.test', '0', 'Test', ${date}, '10:00', '11:00', 'confirmed') RETURNING id`)
        const bookingId = (r.rows[0] as { id: number }).id
        await attachStaff(tx, { companyId, bookingId, staffId, date, startTime: "10:00", endTime: "11:00" })
        return true
      })
    expect((await Promise.all([book(1), book(2)])).sort()).toEqual([false, true])
    const n = await p.query(`SELECT count(*)::int AS n FROM booking_staff WHERE "companyId" = $1`, [companyId])
    expect(n.rows[0].n).toBe(1)
  })
})
