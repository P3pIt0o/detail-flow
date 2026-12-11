import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

/** L156 — « Oui à tout » ne répond qu'aux questions affichées ; avis « Arrêté » = aucun envoi. Sans base. */
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

const h = vi.hoisted(() => ({
  chosen: {} as Record<string, string>,
  unreadable: false,
  autoAnswers: {} as Record<string, "yes" | "no">,
  gateCalls: [] as number[],
  sent: [] as string[],
  claimed: [] as string[],
  saved: 0,
}))

vi.mock("@/lib/admin", () => ({ requireCompanyMember: async () => ({ tenant: { id: 1 }, role: "OWNER" }) }))
vi.mock("@/lib/flow/agent/settings-store", () => ({
  agentGate: async (companyId: number) => {
    h.gateCalls.push(companyId)
    if (h.unreadable) throw new Error("illisible")
    return { paused: false, chosen: h.chosen }
  },
}))
vi.mock("@/lib/flow/calls-store", () => ({
  flowSchemaReady: async () => true,
  eachModeAvailable: async () => true,
  getFlowSettings: async () => ({}),
  saveFlowSettings: async () => {},
  flowAnswerDeps: {
    settings: async () => ({ enabled: true, mode: "daily", callTime: "18:30", inviteAnswered: true, retired: [], autoAnswers: { ...h.autoAnswers } }),
    saveSettings: async () => void h.saved++,
    visit: async (_c: number, id: number) => ({ id, customerName: "Camille", customerEmail: "c@x.fr", customerPhone: "", label: "Lavage", completed: true }),
    claimAnswer: async (_c: number, _b: number, question: string) => (h.claimed.push(question), h.claimed.length),
    setOutcome: async () => {},
    releaseAnswer: async () => {},
    recentManual: async () => [],
    requestReview: async () => (h.sent.push("review"), "sent"),
    offerNextBooking: async () => (h.sent.push("next_booking"), "sent"),
  },
}))

import { answerFlowAllYesAction, answerFlowQuestionAction } from "@/app/admin/(dashboard)/flow/actions"

beforeEach(() => {
  h.chosen = {}
  h.unreadable = false
  h.autoAnswers = {}
  h.gateCalls.length = 0
  h.sent.length = 0
  h.claimed.length = 0
  h.saved = 0
})

describe("avis sur « Arrêté »", () => {
  it("« Oui à tout » n'envoie aucune demande d'avis", async () => {
    h.chosen = { reviews: "off" }
    expect(await answerFlowAllYesAction(10)).toMatchObject({ ok: true })
    expect(h.sent).toEqual(["next_booking"])
    expect(h.claimed).toEqual(["next_booking"])
    expect(h.gateCalls).toEqual([1])
    expect(h.saved).toBe(0)
  })
  it("« oui » à la question seule : refusé, rien d'écrit ni d'envoyé", async () => {
    h.chosen = { reviews: "off" }
    expect(await answerFlowQuestionAction({ bookingId: 10, question: "review", answer: "yes" })).toMatchObject({ ok: false, error: expect.stringContaining("arrêtées") })
    expect(h.sent).toEqual([])
    expect(h.claimed).toEqual([])
  })
  it("« non » reste accepté et les autres questions ne sont pas touchées", async () => {
    h.chosen = { reviews: "off" }
    expect(await answerFlowQuestionAction({ bookingId: 10, question: "review", answer: "no" })).toMatchObject({ ok: true })
    expect(await answerFlowQuestionAction({ bookingId: 10, question: "next_booking", answer: "yes" })).toMatchObject({ ok: true })
    expect(h.sent).toEqual(["next_booking"])
  })
})

describe("avis sur « Me demande » avec un ancien « oui » automatique", () => {
  it("la question affichée est bien répondue, sans réenregistrer les réglages", async () => {
    h.chosen = { reviews: "ask" }
    h.autoAnswers = { review: "yes" }
    await answerFlowAllYesAction(10)
    expect(h.sent).toEqual(["review", "next_booking"])
    expect(h.saved).toBe(0)
  })
  it("sans choix du pro, le « oui » automatique reste hors de « Oui à tout »", async () => {
    h.autoAnswers = { review: "yes" }
    await answerFlowAllYesAction(10)
    expect(h.sent).toEqual(["next_booking"])
  })
  it("réglage illisible : seules des questions affichées reçoivent une réponse, comme à l'écran", async () => {
    h.unreadable = true
    h.autoAnswers = { review: "yes" }
    await answerFlowAllYesAction(10)
    expect(h.sent).toEqual(["review", "next_booking"])
  })
})

describe("dernier bouton du questionnaire", () => {
  it("« Voir mes propositions », sans « plan »", () => {
    const source = readFileSync("components/flow/flow-questionnaire.tsx", "utf8")
    expect(source).toContain('"Voir mes propositions"')
    expect(source).not.toMatch(/mon plan/i)
  })
})
