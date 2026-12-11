import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/** L137 — plan de la semaine : idées, abandon, bilan, validation, étanchéité entre entreprises. */
const { holder } = vi.hoisted(() => ({ holder: { db: null as unknown } }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))

import { buildPlan, droppedAngles, mondayOf, reviewSentence, type PlanAction, type PlanData } from "@/lib/flow/agent/plan"
import { getAgentPack } from "@/lib/flow/agent/pack"
import { ensureWeekPlan, getWeekPlan, listPlans, markExecuted, markOutcome, skipPlan, validatePlan } from "@/lib/flow/agent/plan-store"

const pack = getAgentPack()
const allKinds = new Set(["prospect", "manual", "followups", "reviews", "instagram"] as const)
const ctx = { kinds: allKinds, catalog: [], now: new Date("2026-12-07T08:00:00Z") }

const done = (a: PlanAction, at: string, outcome: PlanAction["outcome"] = null): PlanAction => ({ ...a, executedAt: at, outcome })
const past = (week: string, actions: PlanAction[], status: "validated" | "skipped" = "validated") => ({ week, status, data: { goal: "", actions, exhausted: false } as PlanData })

describe("L137 — construction du plan", () => {
  it("le premier plan a un objectif chiffré, 2 à 4 actions et une seule idée nouvelle", () => {
    const p = buildPlan([], ctx, pack)
    expect(p.goal).toMatch(/\d/)
    expect(p.actions.length).toBeGreaterThanOrEqual(2)
    expect(p.actions.length).toBeLessThanOrEqual(4)
    expect(p.actions.filter((a) => a.isNew)).toHaveLength(1)
  })

  it("une idée n'est jamais présentée deux fois comme nouvelle, même refusée ou retirée", () => {
    const history: Array<ReturnType<typeof past>> = []
    const seen: string[] = []
    for (let i = 0; i < pack.angles.length + 3; i++) {
      const p = buildPlan(history, ctx, pack)
      const fresh = p.actions.find((a) => a.isNew)
      if (!fresh) {
        expect(p.exhausted).toBe(true)
        continue
      }
      expect(seen).not.toContain(fresh.angle)
      seen.push(fresh.angle)
      history.unshift(past(`w${i}`, p.actions.map((a) => ({ ...a, removed: true })), i % 2 ? "skipped" : "validated"))
    }
    expect(seen).toHaveLength(pack.angles.filter((a) => a.idea).length)
  })

  it("garde ce qui a marché et abandonne après 2 essais sans résultat", () => {
    const first = buildPlan([], ctx, pack)
    const idea = first.actions.find((a) => a.isNew)!
    const once = [past("2026-11-23", [done(idea, "2026-11-23T09:00:00Z")])]
    expect(droppedAngles(once, ctx.now).has(idea.angle)).toBe(false)
    expect(buildPlan(once, ctx, pack).actions.some((a) => a.angle === idea.angle)).toBe(true)
    const twice = [past("2026-11-30", [done(idea, "2026-11-29T09:00:00Z")]), ...once]
    expect(droppedAngles(twice, ctx.now).has(idea.angle)).toBe(true)
    expect(buildPlan(twice, ctx, pack).actions.some((a) => a.angle === idea.angle)).toBe(false)
    const won = [past("2026-11-30", [done(idea, "2026-11-30T09:00:00Z", "meeting")]), ...once]
    expect(buildPlan(won, ctx, pack).actions.some((a) => a.angle === idea.angle && !a.isNew)).toBe(true)
  })

  it("un essai de moins de 7 jours ou une action jamais exécutée ne compte pas comme échec", () => {
    const idea = buildPlan([], ctx, pack).actions.find((a) => a.isNew)!
    const recent = [past("a", [done(idea, "2026-12-05T09:00:00Z")]), past("b", [done(idea, "2026-12-04T09:00:00Z")])]
    expect(droppedAngles(recent, ctx.now).size).toBe(0)
    expect(droppedAngles([past("a", [idea]), past("b", [idea])], ctx.now).size).toBe(0)
  })

  it("ne propose que les automatisations actives ; le prix vient du catalogue du pro, jamais inventé", () => {
    const only = buildPlan([], { ...ctx, kinds: new Set(["manual", "followups"] as const) }, pack)
    expect(only.actions.every((a) => a.kind === "manual" || a.kind === "followups")).toBe(true)
    expect(buildPlan([], ctx, pack).actions.every((a) => !/€/.test(a.gain))).toBe(true)
    const priced = buildPlan([], { ...ctx, catalog: [{ name: "Préparation complète", priceCents: 12000, fromPrice: true }] }, pack)
    expect(priced.actions.find((a) => a.isNew)!.gain).toContain("120")
  })

  it("bilan du vendredi en une phrase", () => {
    const s = reviewSentence({ sent: 6, target: "garages", replies: 1, meetings: 1, clients: 0, next: "les loueurs" }, pack)
    expect(s).toBe("Cette semaine : 6 garages contactés, 1 réponse, 1 rendez-vous. La semaine prochaine j'essaie les loueurs.")
  })

  it("le lundi de la semaine locale", () => {
    expect(mondayOf("2026-12-06")).toBe("2026-11-30")
    expect(mondayOf("2026-12-07")).toBe("2026-12-07")
  })

  it("aucun emoji ni mention d'IA dans les textes du pack", () => {
    const text = JSON.stringify(pack.angles) + readFileSync("lib/flow/packs/detailing/agent.ts", "utf8")
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(text).not.toMatch(/intelligence artificielle|\bIA\b|Claude|GPT/)
  })
})

describe("L137 — plan enregistré", () => {
  let pg: PGlite
  beforeAll(async () => {
    pg = new PGlite()
    await pg.exec(`CREATE TABLE companies (id serial PRIMARY KEY); CREATE TABLE services (id serial PRIMARY KEY);
      INSERT INTO companies DEFAULT VALUES; INSERT INTO companies DEFAULT VALUES;`)
    await pg.exec(readFileSync("scripts/flow-agent-migration.sql", "utf8"))
    holder.db = drizzle(pg)
  })
  afterAll(async () => {
    await pg.close()
  })
  beforeEach(async () => {
    await pg.exec(`DELETE FROM flow_week_plans`)
  })

  const week = "2026-12-07"
  const make = (companyId: number) => ensureWeekPlan(companyId, week, () => Promise.resolve(buildPlan([], ctx, pack)))

  it("un seul plan par semaine et par entreprise", async () => {
    const a = await make(1)
    const again = await make(1)
    expect(again!.id).toBe(a!.id)
    expect((await listPlans(1)).length).toBe(1)
  })

  it("validation, retrait d'une action, puis plus aucune modification", async () => {
    const a = (await make(1))!
    const removed = a.data.actions[0].angle
    expect(await validatePlan(1, a.id, [removed])).toBe(true)
    const v = (await getWeekPlan(1, week))!
    expect(v.status).toBe("validated")
    expect(v.data.actions.find((x) => x.angle === removed)!.removed).toBe(true)
    expect(await validatePlan(1, a.id, [])).toBe(false)
    expect(await skipPlan(1, a.id)).toBe(false)
  })

  it("« Pas cette semaine » : plan écarté", async () => {
    const a = (await make(1))!
    expect(await skipPlan(1, a.id)).toBe(true)
    expect((await getWeekPlan(1, week))!.status).toBe("skipped")
  })

  it("le tenant B ne voit ni ne modifie le plan du tenant A", async () => {
    const a = (await make(1))!
    expect(await getWeekPlan(2, week)).toBeNull()
    expect(await listPlans(2)).toEqual([])
    expect(await validatePlan(2, a.id, [])).toBe(false)
    expect(await skipPlan(2, a.id)).toBe(false)
    expect(await markOutcome(2, a.id, a.data.actions[0].angle, "client")).toBe(false)
    await markExecuted(2, a.id, a.data.actions[0].angle, new Date())
    expect((await getWeekPlan(1, week))!.status).toBe("proposed")
    expect((await getWeekPlan(1, week))!.data.actions[0].executedAt).toBeNull()
  })

  it("le résultat noté par le pro ne rétrograde jamais", async () => {
    const a = (await make(1))!
    const angle = a.data.actions[0].angle
    await validatePlan(1, a.id, [])
    expect(await markOutcome(1, a.id, angle, "client")).toBe(true)
    await markOutcome(1, a.id, angle, "reply")
    expect((await getWeekPlan(1, week))!.data.actions[0].outcome).toBe("client")
  })
})
