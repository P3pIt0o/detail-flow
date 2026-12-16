import { describe, expect, it, vi } from "vitest"

/** L168 — Le jour d'une relance, seul le gérant perd le conseil par e-mail : les employés le gardent. */

const sendEmail = vi.hoisted(() => vi.fn(async (_mail: { to: string }) => ({ ok: true })))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/notifications/runtime", () => ({
  notificationsRuntimeEnabled: () => true,
  isValidNotificationEmail: () => true,
  resolvePublicBaseUrl: () => "https://detailflow.test",
}))
vi.mock("@/lib/relances/run", () => ({ relanceExpectedToday: async () => true }))
vi.mock("@/lib/coach/unsubscribe", () => ({ buildCoachUnsubscribeUrl: () => "https://detailflow.test/u" }))
vi.mock("@/lib/coach/library", () => ({
  getCoachLibrary: () => [],
  findTip: () => ({ id: "t", theme: "technique", title: "T", lines: ["L."], action: "/admin/prestations", actionLabel: "Voir" }),
}))
vi.mock("@/lib/coach/store", () => {
  const person = { companyId: 1, timezone: "Europe/Paris", hour: 8, channel: "email", level: null, disabledThemes: [] }
  return {
    coachSchemaReady: async () => true,
    listSendRecipients: async () => [
      { ...person, userId: "gerant", role: "OWNER", email: "gerant@garage.fr" },
      { ...person, userId: "employe", role: "EMPLOYEE", email: "employe@garage.fr" },
    ],
    getDayEntry: async () => ({ id: 1, tipId: "t", theme: "technique", day: "2026-12-14", sentAt: null, feedback: null }),
    getSettingsVisibility: async () => ({ customSiteKey: null, onboardingIntent: null }),
    claimSend: async () => true,
    setSentChannel: async () => {},
  }
})

import { runCoachPass } from "@/lib/coach/send"

describe("L168 conseil du jour", () => {
  it("l'employé reçoit son conseil, pas le gérant", async () => {
    await runCoachPass(new Date("2026-12-14T07:30:00Z"), { vapid: () => null, sendPush: vi.fn(), sendEmail: sendEmail as never })
    expect(sendEmail.mock.calls.map((c) => c[0].to)).toEqual(["employe@garage.fr"])
  })
})
