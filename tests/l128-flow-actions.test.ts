import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L128 — actions /admin/flow et cron : propriétaire seulement, companyId de
 * session (jamais du formulaire), passe Flow isolée dans le cron.
 */
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

const h = vi.hoisted(() => ({
  role: "OWNER" as "OWNER" | "ADMIN" | "EMPLOYEE",
  ready: true,
  each: true,
  saved: [] as Array<{ companyId: number; s: Record<string, unknown> }>,
  visits: [] as Array<{ companyId: number; bookingId: number }>,
  flowCalls: vi.fn(async () => ({ ran: true })),
  notifications: vi.fn(async () => ({ ran: true })),
}))

vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async (roles?: string[]) => {
    if (roles && !roles.includes(h.role)) throw new Error("NEXT_NOT_FOUND")
    return { tenant: { id: 1 }, role: h.role }
  },
}))
vi.mock("@/lib/flow/calls-store", () => {
  const base = { enabled: false, mode: "daily", callTime: "18:30", inviteAnswered: false, retired: [], autoAnswers: {} }
  return {
    flowSchemaReady: async () => h.ready,
    eachModeAvailable: async () => h.each,
    getFlowSettings: async () => ({ ...base }),
    saveFlowSettings: async (companyId: number, s: Record<string, unknown>) => void h.saved.push({ companyId, s }),
    processFlowCalls: h.flowCalls,
    flowAnswerDeps: {
      visit: async (companyId: number, bookingId: number) => (h.visits.push({ companyId, bookingId }), null),
      settings: async () => ({ ...base }),
      saveSettings: async (companyId: number, s: Record<string, unknown>) => void h.saved.push({ companyId, s }),
    },
  }
})
vi.mock("@/lib/notifications/outbox", () => ({ processDueNotifications: h.notifications }))
vi.mock("@/lib/cron/auth", () => ({
  rejectUnauthorizedCron: (req: Request) => (req.headers.get("authorization") === "Bearer ok" ? null : new Response(null, { status: 401 })),
}))

import {
  answerFlowAllYesAction,
  answerFlowInviteAction,
  answerFlowQuestionAction,
  requestFlowFollowUpAction,
  saveFlowSettingsAction,
  setFlowQuestionRetiredAction,
} from "@/app/admin/(dashboard)/flow/actions"
import { GET } from "@/app/api/cron/notifications/route"

const form = (o: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(o)) f.set(k, v)
  return f
}

beforeEach(() => {
  h.role = "OWNER"
  h.ready = true
  h.each = true
  h.saved.length = 0
  h.visits.length = 0
  h.flowCalls.mockReset().mockImplementation(async () => ({ ran: true }))
  h.notifications.mockReset().mockImplementation(async () => ({ ran: true }))
})

describe("L128 — actions réservées au propriétaire", () => {
  it.each(["ADMIN", "EMPLOYEE"] as const)("%s refusé partout", async (role) => {
    h.role = role
    await expect(saveFlowSettingsAction(form({ enabled: "on", callTime: "18:30" }))).rejects.toThrow()
    await expect(answerFlowInviteAction(true)).rejects.toThrow()
    await expect(answerFlowQuestionAction({ bookingId: 10, question: "review", answer: "yes" })).rejects.toThrow()
    await expect(answerFlowAllYesAction(10)).rejects.toThrow()
    await expect(setFlowQuestionRetiredAction("review", true)).rejects.toThrow()
    await expect(requestFlowFollowUpAction(10)).rejects.toThrow()
    expect(h.saved).toHaveLength(0)
  })
  it("activation et désactivation, companyId de session (le formulaire est ignoré)", async () => {
    expect(await saveFlowSettingsAction(form({ enabled: "on", mode: "each", callTime: "19:00", companyId: "2" }))).toMatchObject({ ok: true })
    expect(h.saved[0]).toEqual({ companyId: 1, s: expect.objectContaining({ enabled: true, mode: "each", callTime: "19:00", inviteAnswered: true }) })
    await saveFlowSettingsAction(form({ callTime: "18:30" }))
    expect(h.saved[1].s).toMatchObject({ enabled: false, mode: "daily" })
  })
  it("« après chaque prestation » sans la colonne completed_at : refusé, rien d'écrit", async () => {
    h.each = false
    expect(await saveFlowSettingsAction(form({ enabled: "on", mode: "each", callTime: "18:30" }))).toMatchObject({ ok: false, error: expect.stringContaining("pas encore disponible") })
    expect(h.saved).toHaveLength(0)
    expect(await saveFlowSettingsAction(form({ enabled: "on", mode: "daily", callTime: "18:30" }))).toMatchObject({ ok: true })
  })
  it("heure invalide refusée", async () => {
    expect(await saveFlowSettingsAction(form({ enabled: "on", callTime: "7h" }))).toMatchObject({ ok: false })
    expect(h.saved).toHaveLength(0)
  })
  it("encart : « Non merci » ne l'active pas", async () => {
    await answerFlowInviteAction(false)
    expect(h.saved[0].s).toMatchObject({ enabled: false, inviteAnswered: true })
    await answerFlowInviteAction(true)
    expect(h.saved[1].s).toMatchObject({ enabled: true, inviteAnswered: true })
  })
  it("réservation d'un autre tenant : refusée, cherchée seulement dans le tenant de session", async () => {
    expect(await answerFlowQuestionAction({ bookingId: 20, question: "review", answer: "yes" })).toMatchObject({ ok: false })
    expect(await requestFlowFollowUpAction(20)).toMatchObject({ ok: false })
    expect(h.visits).toEqual([{ companyId: 1, bookingId: 20 }, { companyId: 1, bookingId: 20 }])
  })
  it("question inconnue refusée", async () => {
    expect(await setFlowQuestionRetiredAction("photos", true)).toMatchObject({ ok: false })
    expect(h.saved).toHaveLength(0)
  })
  it("migration absente : message clair, rien d'écrit", async () => {
    h.ready = false
    expect(await saveFlowSettingsAction(form({ enabled: "on", callTime: "18:30" }))).toMatchObject({ ok: false, error: expect.stringContaining("pas encore disponible") })
    expect(h.saved).toHaveLength(0)
  })
})

describe("L128 — cron /api/cron/notifications", () => {
  const req = (auth = "Bearer ok") => new Request("https://x/api/cron/notifications", { headers: { authorization: auth } })
  it("jeton faux : ni Flow ni notifications", async () => {
    expect((await GET(req("Bearer non"))).status).toBe(401)
    expect(h.flowCalls).not.toHaveBeenCalled()
    expect(h.notifications).not.toHaveBeenCalled()
  })
  it("panne de Flow : les notifications passent quand même", async () => {
    h.flowCalls.mockRejectedValueOnce(new Error("boom"))
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, ran: true, flow: { ran: false, error: "flow_error" } })
    expect(h.notifications).toHaveBeenCalledTimes(1)
  })
  it("passe Flow lancée à chaque passage autorisé", async () => {
    expect(await (await GET(req())).json()).toMatchObject({ ok: true, flow: { ran: true } })
    expect(h.flowCalls).toHaveBeenCalledTimes(1)
  })
})
