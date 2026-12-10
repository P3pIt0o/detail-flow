import { beforeEach, describe, expect, it, vi } from "vitest"

/** L156 — la mise en route remplace l'ancienne présentation : le questionnaire peut s'ouvrir ensuite. Sans base. */
vi.mock("server-only", () => ({}))

const m = vi.hoisted(() => ({ remembered: [] as unknown[][], done: false, errors: [] as string[], revalidated: [] as string[] }))

vi.mock("next/cache", () => ({ revalidatePath: (p: string) => void m.revalidated.push(p) }))
vi.mock("@/lib/admin", () => ({ requireCompanyMember: async () => ({ tenant: { id: 7, customSiteKey: null }, isSuperAdmin: false }) }))
vi.mock("@/lib/admin/nav", () => ({ showFlow: () => true }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/flow/agent/settings-store", () => ({ agentSchemaReady: async () => true }))
vi.mock("@/lib/flow/automation/store", () => ({ flowSchemaReady: async () => true }))
vi.mock("@/lib/flow/lines-store", () => ({ loadLines: async () => ({ setupDone: m.done }), finishSetup: async () => ({ ok: true, errors: m.errors }) }))
vi.mock("@/lib/flow/server", () => ({ rememberFlowEntry: async (...args: unknown[]) => (m.remembered.push(args), true) }))

import { finishSetupAction } from "@/app/admin/(dashboard)/flow/mise-en-route-actions"
import { FLOW_INTRO_KEY } from "@/lib/flow/home"

beforeEach(() => {
  m.remembered = []
  m.done = false
  m.errors = []
  m.revalidated = []
})

describe("L156 — fin de la mise en route", () => {
  it.each([
    ["réponses données", { pros: "no", clients: "ask", instagram: "ask" }],
    ["« Passer »", null],
  ])("%s : la présentation de Flow est notée comme vue pour cette entreprise", async (_label, raw) => {
    expect((await finishSetupAction(raw)).ok).toBe(true)
    expect(m.remembered).toEqual([[7, FLOW_INTRO_KEY, "done"]])
  })

  it("réglage refusé : la page n'est pas rechargée, le message reste lisible", async () => {
    m.errors = ["Demandes d'avis : ajoutez votre lien d'avis."]
    expect(await finishSetupAction({ pros: "no", clients: "auto", instagram: "ask" })).toEqual({ ok: true, errors: m.errors })
    expect(m.revalidated).toEqual([])
  })

  it("tout appliqué : la page est mise à jour", async () => {
    await finishSetupAction({ pros: "no", clients: "ask", instagram: "ask" })
    expect(m.revalidated).toEqual(["/admin/flow", "/admin/flow/reglages"])
  })

  it("choix inventé : rien n'est noté", async () => {
    expect((await finishSetupAction({ pros: "oui" })).ok).toBe(false)
    expect(m.remembered).toEqual([])
  })
})
