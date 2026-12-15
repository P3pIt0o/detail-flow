import { beforeEach, describe, expect, it, vi } from "vitest"

/** L178 — comportement : base simulée qui filtre vraiment sur les colonnes demandées par la requête. */
type Cond = { c?: { name: string }; v?: unknown; and?: Cond[] }
type Row = Record<string, unknown>
const matches = (row: Row, cond: Cond): boolean =>
  cond.and ? cond.and.every((x) => matches(row, x)) : row[cond.c!.name] === cond.v

const state = vi.hoisted(() => ({ rows: new Map<string, Record<string, unknown>[]>() }))

vi.mock("drizzle-orm", async (original) => ({
  ...(await original<typeof import("drizzle-orm")>()),
  eq: (c: unknown, v: unknown) => ({ c, v }),
  and: (...and: unknown[]) => ({ and }),
}))
vi.mock("@/lib/db", async () => {
  const { getTableName } = await import("drizzle-orm")
  const table = (t: never) => {
    const name = getTableName(t)
    if (!state.rows.has(name)) state.rows.set(name, [])
    return state.rows.get(name)!
  }
  const db: Record<string, unknown> = {
      // L179 : la reprise par Flow passe dans une transaction ; la base simulée l'exécute sur elle-même.
      transaction: async (fn: (tx: unknown) => unknown) => fn(db),
      select: () => ({
        from: (t: never) => ({
          where: (cond: Cond) => {
            const found = table(t).filter((r) => matches(r, cond))
            return Object.assign(Promise.resolve(found), { limit: async () => found })
          },
        }),
      }),
      insert: (t: never) => ({
        values: (value: Row) => ({
          onConflictDoNothing: () => {
            // Seule unicité simulée : (companyId, slug) des prestations.
            const clash = value.slug !== undefined && table(t).some((r) => r.companyId === value.companyId && r.slug === value.slug)
            if (!clash) table(t).push({ ...value })
            return Object.assign(Promise.resolve(), { returning: async () => (clash ? [] : [{ id: 1 }]) })
          },
        }),
      }),
  }
  return { db }
})

import { confirmFlowImport } from "@/lib/formation/flow-import"
import { isFormationLinkRateLimited } from "@/lib/formation/rate-limit"
import { getAnswers } from "@/lib/formation/store"

const formules = (...noms: string[]) => noms.map((nom) => ({ nom, contenu: "", prixCents: 100, dureeMin: 60 }))

beforeEach(() => {
  state.rows = new Map<string, Row[]>([
    ["company_members", [{ id: 1, userId: "a", companyId: 1 }, { id: 2, userId: "b", companyId: 2 }]],
    ["formation_answers", [{ userId: "a", key: "formules", value: formules("Éclat", "Eclat") }]],
    ["services", []],
  ])
})

describe("L178 — isolation de la formation (comportement)", () => {
  it("B ne lit pas les réponses de A", async () => {
    expect((await getAnswers("a")).formules).toHaveLength(2)
    expect(await getAnswers("b")).toEqual({})
  })
  it("A ne peut rien écrire chez l'entreprise B", async () => {
    expect(await confirmFlowImport("a", 2)).toEqual({ ok: false, created: 0 })
    expect(state.rows.get("services")).toEqual([])
  })
  it("deux formules de même slug : la seconde est suffixée, aucune n'est perdue", async () => {
    expect(await confirmFlowImport("a", 1)).toEqual({ ok: true, created: 2 })
    expect(state.rows.get("services")!.map((r) => [r.companyId, r.slug])).toEqual([[1, "eclat-formation"], [1, "eclat-formation-2"]])
  })
})

describe("L178 — limite du lien de connexion", () => {
  const headers = new Headers({ "x-real-ip": "1.2.3.4" })
  const prod = { NODE_ENV: "production", VERCEL_ENV: "production" }

  it("une clé IP et une clé e-mail ; l'une des deux suffit à bloquer", async () => {
    const keys: string[] = []
    const check = async (id: string, o: { rateLimitKey?: string }) => {
      keys.push(`${id} ${o.rateLimitKey}`)
      return { rateLimited: o.rateLimitKey!.startsWith("email|") }
    }
    expect(await isFormationLinkRateLimited(headers, "x@y.fr", { check, env: prod })).toBe(true)
    expect(keys).toEqual(["formation-link ip|1.2.3.4", "formation-link email|x@y.fr"])
  })
  it("panne ou règle absente : fermé en production réelle, ouvert ailleurs", async () => {
    const absente = async () => ({ rateLimited: false, error: "not-found" })
    const panne = async (): Promise<{ rateLimited: boolean }> => {
      throw new Error("panne")
    }
    for (const check of [absente, panne]) {
      expect(await isFormationLinkRateLimited(headers, "x@y.fr", { check, env: prod })).toBe(true)
      expect(await isFormationLinkRateLimited(headers, "x@y.fr", { check, env: {} })).toBe(false)
    }
  })
})
