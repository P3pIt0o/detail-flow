import { describe, expect, it, vi } from "vitest"

/** L156 — notification du matin : une par jour au plus, gérants, rien en pause ou à zéro. Sans base. */
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: { execute: async () => ({ rows: [] }) } }))
vi.mock("@/lib/flow/proposals", () => ({ listProposals: async () => [] }))

import { morningText, runMorningPush, type MorningDeps } from "@/lib/flow/morning-push"
import { PUSH_EVENT_TYPES } from "@/lib/push/types"

// 10 h à Paris.
const MORNING = new Date("2026-12-07T09:00:00Z")

function world(over: Partial<MorningDeps> = {}) {
  const sent: Array<{ payload: unknown; endpoint: string }> = []
  const claimed = new Set<string>()
  const deps: MorningDeps = {
    enabled: () => true,
    vapid: () => ({}) as never,
    companies: async () => [{ id: 1, timezone: "Europe/Paris" }],
    allowed: async () => true,
    paused: async () => false,
    recipients: async () => [{ id: 5, endpoint: "e1", p256dh: "p", auth: "a", disabledTypes: [] } as never],
    alreadySent: async (id, key) => claimed.has(`${id}:${key}`),
    claim: async (id, key) => (claimed.has(`${id}:${key}`) ? false : (claimed.add(`${id}:${key}`), true)),
    count: async () => 2,
    send: async (r, payload) => (sent.push({ payload, endpoint: r.endpoint }), { status: 201 }),
    remove: async () => {},
    ...over,
  }
  return { deps, sent }
}

describe("L156 — notification du matin", () => {
  it("une seule par jour, et elle ouvre Flow sans donnée de client", async () => {
    const w = world()
    await runMorningPush(MORNING, Infinity, w.deps)
    await runMorningPush(new Date("2026-12-07T10:00:00Z"), Infinity, w.deps)
    expect(w.sent).toHaveLength(1)
    expect(w.sent[0].payload).toMatchObject({ title: "2 propositions de Flow à valider", url: "/admin/flow" })
    expect(morningText(1)).toBe("1 proposition de Flow à valider")
  })

  it.each([
    ["en pause", { paused: async () => true }],
    ["sans proposition", { count: async () => 0 }],
    ["sans le droit Flow", { allowed: async () => false }],
    ["type coupé sur l'appareil", { recipients: async () => [{ id: 5, endpoint: "e", disabledTypes: ["flow_proposals"] } as never] }],
    ["notifications coupées", { enabled: () => false }],
  ])("rien %s", async (_label, over) => {
    const w = world(over as Partial<MorningDeps>)
    await runMorningPush(MORNING, Infinity, w.deps)
    expect(w.sent).toEqual([])
  })

  it("rien pour une entreprise qui n'a pas Flow dans son espace", async () => {
    const w = world({ companies: async () => [{ id: 1, timezone: "Europe/Paris", customSiteKey: "spirit-acs" }] })
    await runMorningPush(MORNING, Infinity, w.deps)
    expect(w.sent).toEqual([])
    const { readFileSync } = await import("node:fs")
    expect(readFileSync("lib/flow/morning-push.ts", "utf8")).toContain('c."customSiteKey"')
  })

  it("rien avant 9 h ni à partir de 12 h, heure de l'entreprise", async () => {
    const w = world()
    await runMorningPush(new Date("2026-12-07T07:30:00Z"), Infinity, w.deps)
    await runMorningPush(new Date("2026-12-07T11:00:00Z"), Infinity, w.deps)
    expect(w.sent).toEqual([])
  })

  it("type désactivable ; destinataires gérants de la seule entreprise", async () => {
    expect(PUSH_EVENT_TYPES).toContain("flow_proposals")
    const { readFileSync } = await import("node:fs")
    const store = readFileSync("lib/push/store.ts", "utf8")
    const fn = store.slice(store.indexOf("export async function listManagerRecipients"))
    const body = fn.slice(0, fn.indexOf("\n}"))
    expect(body).toContain("companyId")
    expect(body).toMatch(/OWNER/)
    expect(body).toMatch(/ADMIN/)
    expect(body).not.toMatch(/EMPLOYEE/)
  })
})
