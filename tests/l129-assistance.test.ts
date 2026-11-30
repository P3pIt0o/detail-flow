import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L129 — un super-admin en assistance ne pilote pas le point du jour du detailer
 * (la page l'exclut déjà ; les actions serveur aussi, revue sécurité @bff0d98e).
 */
const member = vi.hoisted(() => ({ isSuperAdmin: true }))
const getMemory = vi.hoisted(() => vi.fn())
const saveMemory = vi.hoisted(() => vi.fn())
const answerDailyProposal = vi.hoisted(() => vi.fn())
const sendFreeText = vi.hoisted(() => vi.fn())

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: vi.fn(async () => ({
    user: { id: "u", email: "a@b.c", name: "A" },
    tenant: { id: 1, customSiteKey: null, timezone: "Europe/Paris" },
    role: "OWNER",
    isSuperAdmin: member.isSuperAdmin,
  })),
}))
vi.mock("@/lib/admin/nav", () => ({ showFlow: () => true }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: vi.fn(async () => true) }))
vi.mock("@/lib/flow/server", () => ({ getFlowProfile: vi.fn(async () => null) }))
vi.mock("@/lib/flow/memory/store", () => ({ getMemory, saveMemory }))
vi.mock("@/lib/flow/daily/service", () => ({ answerDailyProposal, sendFreeText }))

import {
  activateDailyAction,
  answerProposalAction,
  saveNotesAction,
  sendFreeTextAction,
  updateDailySettingsAction,
} from "@/app/admin/(dashboard)/flow/point-actions"

describe("L129 — actions du point du jour refusées en assistance super-admin", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getMemory.mockResolvedValue({ enabled: false, rules: [], topics: {}, notes: "" })
    saveMemory.mockResolvedValue(true)
    answerDailyProposal.mockResolvedValue({ ok: true })
    sendFreeText.mockResolvedValue({ ok: true, reply: "ok" })
  })

  it("super-admin : activation, réglages, réponses, texte libre et notes refusés, rien n'est lu ni écrit", async () => {
    member.isSuperAdmin = true
    expect((await activateDailyAction({ time: "08:00", sms: true })).ok).toBe(false)
    expect((await updateDailySettingsAction({ enabled: true, time: "08:00", sms: false })).ok).toBe(false)
    expect((await answerProposalAction("review_requests", "yes")).ok).toBe(false)
    expect((await sendFreeTextAction("bonjour")).ok).toBe(false)
    expect((await saveNotesAction("note")).ok).toBe(false)
    expect(getMemory).not.toHaveBeenCalled()
    expect(saveMemory).not.toHaveBeenCalled()
    expect(answerDailyProposal).not.toHaveBeenCalled()
    expect(sendFreeText).not.toHaveBeenCalled()
  })

  it("propriétaire (non super-admin) : l'activation passe toujours", async () => {
    member.isSuperAdmin = false
    expect((await activateDailyAction({ time: "08:00", sms: true })).ok).toBe(true)
    expect(saveMemory).toHaveBeenCalledTimes(1)
  })
})
