import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L175 — comportement (sans base) : une base simulée qui ÉVALUE les filtres `eq` / `and` / `inArray` de Drizzle.
 * Un filtre `userId` ou `companyId` oublié fait donc échouer ces tests. Deux utilisateurs A et B, deux entreprises.
 */
type Row = Record<string, unknown>
type Pred = (row: Row, table: object) => boolean

const state = vi.hoisted(() => ({
  tables: new Map<object, Row[]>(),
  session: null as null | { user: { id: string; email: string; name: string } },
}))

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>()
  const keyOf = (table: object, column: unknown) => Object.entries(table).find(([, c]) => c === column)?.[0]
  // Colonne inconnue de la table lue (jointure, expression SQL) : `lower(email)` pour le Ticket, sinon aucune ligne.
  const read = (row: Row, table: object, column: unknown) => {
    const key = keyOf(table, column)
    if (key) return row[key]
    return typeof row.email === "string" && (column as { queryChunks?: unknown }).queryChunks ? row.email.toLowerCase() : Symbol("absent")
  }
  return {
    ...actual,
    eq: (column: unknown, value: unknown): Pred => (row, table) => read(row, table, column) === value,
    and: (...preds: Array<Pred | undefined>): Pred => (row, table) => preds.every((p) => !p || p(row, table)),
    inArray: (column: unknown, values: unknown[]): Pred => (row, table) => values.includes(read(row, table, column)),
  }
})

vi.mock("@/lib/db", () => {
  const rowsOf = (t: object) => state.tables.get(t) ?? state.tables.set(t, []).get(t)!
  const uniques: Record<string, string[]> = {
    formation_progress: ["userId", "stepKey"],
    formation_checks: ["userId", "stepKey", "itemKey"],
    formation_answers: ["userId", "key"],
    formation_imports: ["userId", "companyId"],
    services: ["companyId", "slug"],
  }
  const nameOf = (t: object) => String((t as Record<symbol, unknown>)[Symbol.for("drizzle:Name")])
  const select = (shape?: Record<string, unknown>) => ({
    from(table: object) {
      let pred: Pred | null = null
      const run = () =>
        rowsOf(table)
          .filter((r) => !pred || pred(r, table))
          .map((r) =>
            shape ? Object.fromEntries(Object.entries(shape).map(([k, col]) => [k, r[Object.entries(table).find(([, c]) => c === col)?.[0] ?? k]])) : { ...r },
          )
      const q = {
        where(p: Pred) {
          pred = p
          return q
        },
        innerJoin: () => q,
        leftJoin: () => q,
        orderBy: () => q,
        limit: (n: number) => Promise.resolve(run().slice(0, n)),
        then: (ok: (v: Row[]) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, ko),
      }
      return q
    },
  })
  const insert = (table: object) => ({
    values(v: Row) {
      const keys = uniques[nameOf(table)] ?? []
      const rows = rowsOf(table)
      const existing = keys.length ? rows.find((r) => keys.every((k) => r[k] === v[k])) : undefined
      let inserted: Row[] | null = null
      const add = () => {
        if (!inserted) {
          inserted = existing ? [] : [{ id: rows.length + 1, ...v }]
          rows.push(...inserted)
        }
        return inserted
      }
      const q = {
        onConflictDoNothing: () => q,
        onConflictDoUpdate: ({ set }: { set: Row }) => {
          if (existing) Object.assign(existing, set)
          return q
        },
        returning: () => Promise.resolve(add()),
        then: (ok: (v: Row[]) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(add()).then(ok, ko),
      }
      return q
    },
  })
  const remove = (table: object) => ({
    where(p: Pred) {
      state.tables.set(table, rowsOf(table).filter((r) => !p(r, table)))
      return Promise.resolve()
    },
  })
  const transaction = async (fn: (tx: unknown) => unknown) => fn({ select, insert, delete: remove })
  return { db: { select, insert, delete: remove, transaction }, pool: { query: async () => ({ rows: [] }) } }
})

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }))
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`)
  },
  notFound: () => {
    throw new Error("notFound")
  },
}))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async () => state.session } } }))

import { companyMembers, formationAnswers, formationImports, formationProgress, services, user } from "@/lib/db/schema"
import { getAnswers, listChecks, listDoneSteps, markStepDone, nextStepsForTicket, saveAnswer, setCheck, unmarkStepDone } from "@/lib/formation/store"
import { confirmFlowImport, loadFlowProposal } from "@/lib/formation/flow-import"
import { requireCompanyMember, requireSuperAdmin } from "@/lib/admin"

const rows = (t: object) => state.tables.get(t) ?? []
const formule = (nom: string) => ({ nom, contenu: "Lavage", prixCents: 5000, dureeMin: 90 })

beforeEach(() => {
  state.tables.clear()
  state.session = null
  state.tables.set(companyMembers, [
    { id: 1, userId: "a", companyId: 1, role: "OWNER" },
    { id: 2, userId: "b", companyId: 2, role: "OWNER" },
  ])
  state.tables.set(user, [
    { id: "a", email: "A@exemple.fr" },
    { id: "b", email: "b@exemple.fr" },
    { id: "c", email: "c@exemple.fr" },
  ])
})

describe("L175 — B ne voit ni ne modifie les données de A", () => {
  it("progression, cases et réponses", async () => {
    await markStepDone("a", "statut")
    await setCheck("a", "statut", "choisi", true)
    await saveAnswer("a", "statut", "micro")

    expect(await listDoneSteps("b")).toEqual(new Set())
    expect(await listChecks("b")).toEqual(new Set())
    expect(await getAnswers("b")).toEqual({})

    await unmarkStepDone("b", "statut")
    await setCheck("b", "statut", "choisi", false)
    await saveAnswer("b", "statut", "societe")

    expect(await listDoneSteps("a")).toEqual(new Set(["statut"]))
    expect(await listChecks("a")).toEqual(new Set(["statut/choisi"]))
    expect(await getAnswers("a")).toEqual({ statut: "micro" })
    expect(await getAnswers("b")).toEqual({ statut: "societe" })
  })

  it("reprise par Flow : jamais vers l'entreprise d'un autre, ni avec les réponses d'un autre", async () => {
    await saveAnswer("a", "formules", [formule("Premium")])

    expect(await loadFlowProposal("b", 1)).toBeNull()
    expect(await confirmFlowImport("b", 1)).toEqual({ ok: false, created: 0 })
    expect(await confirmFlowImport("b", 2)).toEqual({ ok: true, created: 0 })
    expect(rows(services)).toEqual([])

    expect(await confirmFlowImport("a", 2)).toEqual({ ok: false, created: 0 })
    expect(await confirmFlowImport("a", 1)).toEqual({ ok: true, created: 1 })
    expect(rows(services).map((s) => [s.companyId, s.visible])).toEqual([[1, false]])
    expect(rows(formationImports).filter((i) => i.userId === "a")).toHaveLength(1)
    expect(await confirmFlowImport("a", 1)).toEqual({ ok: false, created: 0 })
  })

  it("deux formules au même slug sont toutes les deux créées", async () => {
    await saveAnswer("a", "formules", [formule("Premium"), formule("Premium +")])
    expect(await confirmFlowImport("a", 1)).toEqual({ ok: true, created: 2 })
    expect(new Set(rows(services).map((s) => s.slug)).size).toBe(2)
  })

  it("formule de même nom qu'une prestation déjà là : suffixée, pas perdue", async () => {
    state.tables.set(services, [
      { id: 1, companyId: 1, slug: "premium-formation" },
      { id: 2, companyId: 2, slug: "premium-formation-2" },
    ])
    await saveAnswer("a", "formules", [formule("Premium")])
    expect(await confirmFlowImport("a", 1)).toEqual({ ok: true, created: 1 })
    expect(rows(services).at(-1)).toMatchObject({ companyId: 1, slug: "premium-formation-2" })
  })

  it("prix au-delà de l'entier SQL : refusé à l'enregistrement, jamais copié", async () => {
    const trop = { ...formule("Or"), prixCents: 2_147_483_648 }
    expect(await saveAnswer("a", "formules", [trop])).toBe(false)
    state.tables.set(formationAnswers, [{ id: 1, userId: "a", key: "formules", value: [trop] }])
    expect((await getAnswers("a")).formules).toBeUndefined()
    expect(rows(services)).toEqual([])
  })

  it("Ticket : chaque adresse reçoit sa propre étape, rien pour qui n'a pas commencé", async () => {
    await markStepDone("a", "statut")
    await saveAnswer("b", "statut", "micro")
    const out = await nextStepsForTicket(["a@exemple.fr", "b@exemple.fr", "c@exemple.fr"])
    expect(out.get("a@exemple.fr")!.href).toBe("/formation/etape/obligations")
    expect(out.get("b@exemple.fr")!.href).toBe("/formation/etape/statut")
    expect(out.has("c@exemple.fr")).toBe(false)
    expect(rows(formationProgress)).toHaveLength(1)
    expect(rows(formationAnswers)).toHaveLength(1)
  })
})

describe("L175 — un compte formation (sans entreprise) n'entre ni dans /admin ni dans /super-admin", () => {
  beforeEach(() => {
    state.session = { user: { id: "c", email: "c@exemple.fr", name: "C" } }
  })
  it("/admin le renvoie vers la création d'espace", async () => {
    await expect(requireCompanyMember()).rejects.toThrow("redirect:/admin/creer-mon-espace")
  })
  it("/super-admin le refuse", async () => {
    await expect(requireSuperAdmin()).rejects.toThrow(/redirect:|notFound/)
  })
})
