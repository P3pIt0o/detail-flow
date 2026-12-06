import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L90 — un désinscrit d'une campagne ne reçoit plus les relances ni les offres
 * Flow du même professionnel. SQL réel sur PostgreSQL en mémoire (PGlite).
 */
vi.mock("server-only", () => ({}))
const { holder } = vi.hoisted(() => ({ holder: { db: null as unknown as Record<string, (...a: unknown[]) => unknown> } }))
vi.mock("@/lib/db", () => ({
  db: new Proxy({}, { get: (_t, key: string) => holder.db[key].bind(holder.db) }),
}))

import { isOptedOut, listOptedOut } from "@/lib/flow/automation/store"

const A = 1
const B = 2
let pg: PGlite

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text);
    INSERT INTO companies (name) VALUES ('A'), ('B');
    CREATE TABLE flow_opt_outs ("companyId" int, contact text);
    INSERT INTO flow_opt_outs VALUES (1, 'flow@ex.fr');
  `)
  holder.db = drizzle(pg) as never
})

describe("L90 — désinscrits des campagnes exclus des relances Flow", () => {
  it("table des campagnes absente : Flow inchangé", async () => {
    expect(await isOptedOut(A, "flow@ex.fr")).toBe(true)
    expect(await isOptedOut(A, "camp@ex.fr")).toBe(false)
    expect([...(await listOptedOut(A))]).toEqual(["flow@ex.fr"])
  })

  it("e-mail et mobile désinscrits chez A exclus chez A, jamais chez B", async () => {
    await pg.exec(readFileSync(join(process.cwd(), "scripts/l90-campagnes-migration.sql"), "utf8"))
    await pg.exec(`
      INSERT INTO client_campaign_unsubscribes ("companyId", channel, contact)
      VALUES (1, 'email', 'camp@ex.fr'), (1, 'sms', '33611111111');
    `)
    expect(await isOptedOut(A, "camp@ex.fr")).toBe(true)
    expect(await isOptedOut(A, "tel:33611111111")).toBe(true)
    expect(await isOptedOut(A, "flow@ex.fr")).toBe(true)
    expect(await isOptedOut(A, "autre@ex.fr")).toBe(false)
    expect([...(await listOptedOut(A))].sort()).toEqual(["camp@ex.fr", "flow@ex.fr", "tel:33611111111"])

    expect(await isOptedOut(B, "camp@ex.fr")).toBe(false)
    expect(await isOptedOut(B, "tel:33611111111")).toBe(false)
    expect([...(await listOptedOut(B))]).toEqual([])
  })
})
