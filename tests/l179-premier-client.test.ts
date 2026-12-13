import { beforeEach, describe, expect, it, vi } from "vitest"

/** L179 — façon de démarcher, campagne, célébrations. Base simulée : on observe ce qui lui est demandé. */
const state = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; name: string },
  rows: [] as Array<{ userId: string; key: string; value: unknown }>,
  done: [] as Array<{ userId: string; stepKey: string }>,
}))

vi.mock("server-only", () => ({}))
vi.mock("drizzle-orm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("drizzle-orm")>()),
  eq: (column: { name: string }, value: unknown) => ({ name: column.name, value }),
}))
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: async (p: { name: string; value: unknown }) =>
          [...state.rows, ...state.done].filter((r) => (r as Record<string, unknown>)[p.name] === p.value),
      }),
    }),
    insert: () => ({
      values: (v: { userId: string; key?: string; stepKey?: string; value?: unknown }) => {
        const add = () => {
          if (v.stepKey) {
            if (state.done.some((r) => r.userId === v.userId && r.stepKey === v.stepKey)) return []
            state.done.push({ userId: v.userId, stepKey: v.stepKey })
          } else {
            if (state.rows.some((r) => r.userId === v.userId && r.key === v.key)) return []
            state.rows.push({ userId: v.userId, key: v.key!, value: v.value })
          }
          return [{ id: 1 }]
        }
        return {
          onConflictDoNothing: () => ({
            returning: async () => add(),
            then: (ok: (x: unknown) => unknown) => Promise.resolve(add()).then(ok),
          }),
          onConflictDoUpdate: async () => {
            const found = state.rows.find((r) => r.userId === v.userId && r.key === v.key)
            if (found) found.value = v.value
            else add()
          },
        }
      },
    }),
  },
  pool: { query: async () => ({ rows: [] }) },
}))
vi.mock("@/lib/formation/session", () => ({ getFormationUser: async () => state.user, requestMagicLink: async () => {} }))
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`)
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("@/lib/admin", () => ({ requireCompanyMember: async () => ({ tenant: { id: 1 } }) }))

import { completeStepAction, firstClientAction, saveAnswerAction } from "@/app/marketing/formation/actions"
import { FIRST_CLIENT, bestSubject, companiesOfSubject, companyLines } from "@/lib/formation/first-client"
import { buildDossier, parseAnswer } from "@/lib/formation/progress"
import { getAnswers } from "@/lib/formation/store"

const A = { id: "a", email: "a@exemple.fr", name: "A" }
const B = { id: "b", email: "b@exemple.fr", name: "B" }

beforeEach(() => {
  state.user = A
  state.rows = []
  state.done = []
})

describe("L179 — demarchage et campagne : liste blanche et bornes", () => {
  it("trois façons de démarcher, rien d'autre", () => {
    for (const v of ["personne", "email", "telephone"]) expect(parseAnswer("demarchage", v)).not.toBeNull()
    for (const v of ["sms", "", 1, null]) expect(parseAnswer("demarchage", v)).toBeNull()
  })
  it("20 noms au plus, aucune adresse e-mail, 3 compteurs entiers bornés", () => {
    const ok = { entreprises: ["Garage Martin", "  Loueur  Sud "], reponses: [2, 0, 1] }
    expect(parseAnswer("campagne", ok)?.value).toEqual({ entreprises: ["Garage Martin", "Loueur Sud"], reponses: [2, 0, 1] })
    const bad = [
      { ...ok, entreprises: Array.from({ length: 21 }, (_, i) => `E${i}`) },
      { ...ok, entreprises: ["contact@garage.fr"] },
      { ...ok, entreprises: ["x".repeat(81)] },
      { ...ok, entreprises: [""] },
      { ...ok, reponses: [1, 2] },
      { ...ok, reponses: [-1, 0, 0] },
      { ...ok, reponses: [21, 0, 0] },
      { ...ok, reponses: [1.5, 0, 0] },
    ]
    for (const v of bad) expect(parseAnswer("campagne", v), JSON.stringify(v).slice(0, 60)).toBeNull()
  })
})

describe("L179 — écrits sous l'utilisateur de la session", () => {
  it("B ne lit ni ne modifie les réponses de A", async () => {
    await saveAnswerAction("demarchage", "email")
    state.user = B
    expect((await getAnswers("b")).demarchage).toBeUndefined()
    await saveAnswerAction("demarchage", "telephone")
    expect((await getAnswers("a")).demarchage).toBe("email")
  })
  it("sans session : refus, rien n'est écrit", async () => {
    state.user = null
    expect(await saveAnswerAction("demarchage", "email")).toEqual({ ok: false })
    expect(await firstClientAction(true)).toEqual({ ok: false })
    expect(state.rows).toEqual([])
  })
})

describe("L179 — célébrations : une seule fois par compte", () => {
  it("premier client : fêté une fois, annulable, jamais rejoué", async () => {
    expect((await firstClientAction(true)).fete).toBe(true)
    expect((await firstClientAction(false)).fete).toBe(false)
    expect((await getAnswers("a"))["premier-client"]).toBe("non")
    expect((await firstClientAction(true)).fete).toBe(false)
    state.user = B
    expect((await firstClientAction(true)).fete).toBe(true)
  })
  it("le navigateur ne peut pas écrire un marqueur fete:*", async () => {
    expect(await saveAnswerAction("fete:premier-client", true)).toEqual({ ok: false })
    expect(state.rows).toEqual([])
  })
  it("étape clé : fêtée à la première fois, puis redirection", async () => {
    const fete = await completeStepAction("taux-horaire", "/formation/etape/formules")
    expect(fete?.type).toBe("etape")
    await expect(completeStepAction("taux-horaire", "/formation/etape/formules")).rejects.toThrow("redirect:/formation/etape/formules")
  })
  it("étape ordinaire : redirection directe ; fin de parcours : récapitulatif du dossier", async () => {
    await expect(completeStepAction("statut", "/formation")).rejects.toThrow("redirect:/formation")
    for (const k of ["obligations", "materiel", "taux-horaire", "formules"]) await completeStepAction(k, "/formation").catch(() => {})
    const fete = await completeStepAction("page-reservation", "/formation")
    expect(fete?.type).toBe("parcours")
    expect(fete?.titre).toBe("Parcours Démarrer terminé")
    expect(fete?.dossier?.length).toBeGreaterThan(0)
    expect(fete?.suite).toContain("Lancer")
  })
})

describe("L179 — campagne e-mail", () => {
  it("3 objets honnêtes : ni « URGENT » ni fausse collaboration ni « Re: »", () => {
    expect(FIRST_CLIENT.email.objets).toHaveLength(3)
    for (const o of FIRST_CLIENT.email.objets) expect(o).not.toMatch(/urgent|partenariat|collaboration|^(re|tr|fwd)\s*:/i)
  })
  it("identification, « répondez stop » et rythme J0 / J+3 / J+7", () => {
    expect(FIRST_CLIENT.email.message).toMatch(/\[ton entreprise\]/)
    expect(FIRST_CLIENT.email.message).toMatch(/répondez « stop »/i)
    expect(FIRST_CLIENT.email.rythme.map((r) => r.jour)).toEqual(["J0", "J+3", "J+7"])
  })
  it("répartition par tiers : entreprise n° i → objet i modulo 3", () => {
    const list = companyLines("a\n\nb\n c \nd\ne")
    expect(list).toEqual(["a", "b", "c", "d", "e"])
    expect([0, 1, 2].map((s) => companiesOfSubject(list, s))).toEqual([["a", "d"], ["b", "e"], ["c"]])
  })
  it("meilleur objet : le plus de réponses ; aucun si zéro ou égalité", () => {
    expect(bestSubject([2, 0, 1])).toBe(0)
    expect(bestSubject([0, 0, 3])).toBe(2)
    expect(bestSubject([0, 0, 0])).toBeNull()
    expect(bestSubject([2, 2, 1])).toBeNull()
  })
})

describe("L179 — dossier", () => {
  it("premier client « oui » : « Réservé » et cochée, même étape non passée", () => {
    const line = buildDossier({ "premier-client": "oui" }, new Set()).find((l) => l.id === "client")!
    expect(line).toMatchObject({ value: "Réservé", done: true })
  })
  it("« non » : jamais cochée", () => {
    const line = buildDossier({ "premier-client": "non" }, new Set(["premiers-clients"])).find((l) => l.id === "client")!
    expect(line.done).toBe(false)
  })
})
