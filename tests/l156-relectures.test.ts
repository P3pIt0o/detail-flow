import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

/** L156 — dernières relectures : pas de double rappel (L91 puis Flow), journal conforme à l'aperçu. Sans base. */
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("@/app/admin/(dashboard)/flow/actions", () => ({ markFlowShownAction: async () => ({ ok: true }) }))
vi.mock("@/components/flow/flow-home", () => ({ FlowHomeActions: () => null }))

type Send = { companyId: number; contact: string; type: string; status: string; at: string }

const m = vi.hoisted(() => ({
  table: true,
  sends: [] as Array<{ companyId: number; contact: string; type: string; status: string; at: string }>,
  queries: [] as Array<{ sql: string; params: unknown[] }>,
}))

vi.mock("@/lib/db", () => ({
  db: {
    async execute(query: unknown) {
      const { PgDialect } = await import("drizzle-orm/pg-core")
      const q = new PgDialect().sqlToQuery(query as never)
      m.queries.push(q)
      if (q.sql.includes("to_regclass('automation_sends')")) return { rows: [{ ok: m.table }] }
      if (!q.sql.includes("FROM automation_sends")) return { rows: [] }
      if (!m.table) throw new Error("relation automation_sends does not exist")
      const [companyId, contact] = q.params
      const since = String(q.params.find((p) => String(p).endsWith("Z")))
      const queued = q.sql.includes("'queued'")
      const hit = m.sends.some(
        (s) =>
          s.companyId === companyId &&
          s.contact === contact &&
          q.sql.includes(`'${s.type}'`) &&
          ((s.status === "sent" && s.at >= since) || s.status === "sending" || (queued && s.status === "queued" && s.at >= since)),
      )
      return { rows: hit ? [{}] : [] }
    },
  },
}))

import { hasRecentFollowup, hasRecentFollowupSent } from "@/lib/flow/automation/store"
import { buildDone } from "@/lib/flow/done-journal"
import { DoneJournal } from "@/components/flow/today-view"

const NOW = new Date("2026-12-07T12:00:00Z")
const send = (patch: Partial<Send> = {}): Send => ({ companyId: 1, contact: "a@x.fr", type: "maintenance", status: "sent", at: "2026-12-06T09:00:00.000Z", ...patch })

const prepared = (companyId = 1) => hasRecentFollowup(companyId, "a@x.fr", NOW, 30)
const sending = (companyId = 1) => hasRecentFollowupSent(companyId, "a@x.fr", NOW, 30, 5)

beforeEach(() => {
  m.table = true
  m.sends = []
  m.queries = []
})

describe("L156 — un rappel L91 compte aussi pour Flow", () => {
  it.each(["maintenance", "inactive"])("rappel « %s » parti hier : ni nouvelle proposition ni envoi", async (type) => {
    m.sends = [send({ type })]
    expect(await prepared()).toBe(true)
    expect(await sending()).toBe(true)
  })

  it("rappel L91 en file : rien de plus n'est préparé", async () => {
    m.sends = [send({ status: "queued" })]
    expect(await prepared()).toBe(true)
  })

  it("rappel classé sans envoi, trop ancien, devis ou remerciement : aucun blocage", async () => {
    m.sends = [send({ status: "dismissed" }), send({ at: "2026-10-01T09:00:00.000Z" }), send({ type: "quote" }), send({ type: "thanks" })]
    expect(await prepared()).toBe(false)
    expect(await sending()).toBe(false)
  })

  it("le rappel de l'entreprise A ne bloque pas l'entreprise B", async () => {
    m.sends = [send()]
    expect(await prepared(2)).toBe(false)
    expect(await sending(2)).toBe(false)
    for (const q of m.queries.filter((x) => x.sql.includes("FROM automation_sends"))) expect(q.sql).toContain('"companyId" =')
  })

  it("migration L91 absente : la table n'est pas lue", async () => {
    m.table = false
    expect(await prepared()).toBe(false)
    expect(await sending()).toBe(false)
  })
})

describe("L156 — journal : la date sous le texte, comme l'aperçu", () => {
  const lines = (iso: string) => buildDone([], [], [{ at: new Date(iso), text: "Avis demandé à Marc" }], NOW, "Europe/Paris")

  it.each([
    ["2026-12-07T08:00:00Z", "Aujourd'hui, 9 h"],
    ["2026-12-06T09:00:00Z", "Hier, 10 h"],
    ["2026-12-06T09:05:00Z", "Hier, 10 h 05"],
    ["2026-12-04T09:00:00Z", "Vendredi"],
    ["2026-11-27T09:00:00Z", "27 nov."],
  ])("%s", (iso, label) => {
    expect(lines(iso)[0].time).toBe(label)
  })

  it("le texte d'abord, puis la date et le résultat sur la même ligne dessous", () => {
    const html = renderToStaticMarkup(
      createElement(DoneJournal, { lines: [{ key: "1", time: "Hier, 10 h", text: "Rappel envoyé à Sophie", result: "a réservé jeudi" }] }),
    )
    expect(html.indexOf("Rappel envoyé à Sophie")).toBeLessThan(html.indexOf("Hier, 10 h"))
    expect(html).toMatch(/<span class="block[^"]*">Hier, 10 h<span[^>]*> · a réservé jeudi<\/span><\/span>/)
  })
})
