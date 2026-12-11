import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  clientReminders: vi.fn(),
  cleanup: vi.fn(),
  customerNotifications: vi.fn(),
  renewal: vi.fn(),
  getStripe: vi.fn(),
}))

vi.mock("@/lib/db", () => ({
  db: { select: () => ({ from: () => ({ where: async () => [] }) }) },
}))
vi.mock("@/lib/cron/auth", () => ({ rejectUnauthorizedCron: () => null }))
vi.mock("@/lib/email/notifications", () => ({ sendReminderEmail: vi.fn() }))
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn() }))
vi.mock("@/lib/sms/send", () => ({ sendSms: vi.fn(), allocateDeltaToTenant: vi.fn() }))
vi.mock("@/lib/sms/allocation-core", () => ({ grantMonthlyAndAllocate: vi.fn() }))
vi.mock("@/lib/sms/credits", () => ({
  reserveSmsReminder: vi.fn(),
  releaseSmsReminder: vi.fn(),
  confirmSmsDebit: vi.fn(),
  ensureMonthlySmsGrant: vi.fn(),
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: vi.fn() }))
vi.mock("@/lib/quote-photos/server", () => ({ cleanupOrphanQuotePhotos: mocks.cleanup }))
vi.mock("@/lib/notifications/client-reminders", () => ({ processClientEmailReminders: mocks.clientReminders }))
vi.mock("@/lib/customer-subscriptions/notifications", () => ({
  processCustomerSubscriptionNotifications: mocks.customerNotifications,
}))
vi.mock("@/lib/billing/renewal-reminder", () => ({ processYearlyRenewalReminders: mocks.renewal }))
vi.mock("@/lib/billing/subscription-server", () => ({ createPgSubscriptionStore: () => ({}) }))
vi.mock("@/lib/payments/stripe-client", () => ({ getStripe: mocks.getStripe }))

import { GET } from "@/app/api/cron/reminders/route"

async function run() {
  const response = await GET(new Request("http://localhost/api/cron/reminders"))
  return { status: response.status, body: await response.json() }
}

describe("L101 — cron quotidien : une panne du rappel annuel reste isolée", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv("STRIPE_PRICE_ALL_IN_YEARLY", "price_year_390")
    vi.spyOn(console, "error").mockImplementation(() => {})
    mocks.clientReminders.mockResolvedValue({ candidates: 2, sent: 2 })
    mocks.cleanup.mockResolvedValue({ deleted: 1 })
    mocks.customerNotifications.mockResolvedValue({ sent: 3 })
    mocks.getStripe.mockReturnValue({})
    mocks.renewal.mockResolvedValue({ candidates: 0, sent: 0, skipped: 0, failed: 0 })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const otherPasses = { ok: true, candidates: 2, sent: 2, orphanPhotosDeleted: 1, customerSubscriptionNotifications: { sent: 3 } }

  it("sans panne : la passe du rappel est exécutée", async () => {
    const { status, body } = await run()
    expect(status).toBe(200)
    expect(mocks.renewal).toHaveBeenCalledTimes(1)
    expect(body.yearlyRenewalReminders).toEqual({ candidates: 0, sent: 0, skipped: 0, failed: 0 })
  })

  it.each([
    ["le rappel lève une erreur", () => mocks.renewal.mockRejectedValue(new Error("boom"))],
    [
      "Stripe n'est pas configuré",
      () =>
        mocks.getStripe.mockImplementation(() => {
          throw new Error("no stripe")
        }),
    ],
  ])("%s : réponse 200, autres passes exécutées", async (_name, breakIt) => {
    breakIt()
    const { status, body } = await run()
    expect(status).toBe(200)
    expect(body).toMatchObject(otherPasses)
    expect(body.yearlyRenewalReminders).toEqual({ ok: false })
    expect(mocks.clientReminders).toHaveBeenCalledTimes(1)
    expect(mocks.cleanup).toHaveBeenCalledTimes(1)
    expect(mocks.customerNotifications).toHaveBeenCalledTimes(1)
  })
})
