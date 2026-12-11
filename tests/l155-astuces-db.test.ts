import { afterAll, describe, expect, it, vi } from "vitest"
import { eq, inArray } from "drizzle-orm"
import { db, pool } from "@/lib/db"
import { companies, flowTipsState } from "@/lib/db/schema"

/** L155 — BDD : le tenant B ne voit ni ne modifie l'état des astuces du tenant A. Ignoré sans DATABASE_URL. */
vi.mock("server-only", () => ({}))

const RUN = Boolean(process.env.DATABASE_URL)
const d = RUN ? describe : describe.skip

d("L155 — isolation tenant de flow_tips_state (BDD)", () => {
  const ids: number[] = []
  afterAll(async () => {
    if (ids.length) await db.delete(companies).where(inArray(companies.id, ids))
    await pool.end()
  })

  it("l'écriture pour A n'altère pas B, et la lecture de B ne voit pas A", async () => {
    const { readTipsState, writeTipsState } = await import("@/lib/flow/tips/store")
    const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`
    const [a] = await db.insert(companies).values({ name: `l155a-${run}`, slug: `l155a-${run}`, status: "ACTIVE" }).returning({ id: companies.id })
    const [b] = await db.insert(companies).values({ name: `l155b-${run}`, slug: `l155b-${run}`, status: "ACTIVE" }).returning({ id: companies.id })
    ids.push(a.id, b.id)

    const base = await readTipsState(a.id)
    expect(base).not.toBeNull()
    await writeTipsState(a.id, { ...base!, enabled: false, kept: ["tip-a"], seen: ["tip-a"] })

    const seenByB = await readTipsState(b.id)
    expect(seenByB?.kept).toEqual([])
    expect(seenByB?.enabled).toBe(true)
    expect(await db.select().from(flowTipsState).where(eq(flowTipsState.companyId, b.id))).toHaveLength(0)

    await writeTipsState(b.id, { ...base!, kept: ["tip-b"] })
    expect((await readTipsState(a.id))?.kept).toEqual(["tip-a"])
    expect((await readTipsState(a.id))?.enabled).toBe(false)
  })
})
