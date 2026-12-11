import { beforeEach, describe, expect, it, vi } from "vitest"
import { bookings, companies } from "@/lib/db/schema"

/**
 * L160 — les envois réels (fin de prestation, demande d'avis) ajoutent le lien des
 * photos, et l'omettent quand il n'y en a pas. Base et fournisseur d'e-mails simulés.
 */
const h = vi.hoisted(() => ({
  send: vi.fn(async (_mail: { html: string }) => ({ ok: true, id: "m1" })),
  link: vi.fn(async (_c: number, _b: number, _s: string | null): Promise<string | null> => null),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({
      from: (table: unknown) => {
        const rows =
          table === bookings
            ? [{ id: 10, companyId: 1, date: "2026-12-01", customerName: "Marie", customerEmail: "marie@x.fr", totalDurationMin: 60, startTime: "10:00", endTime: "11:00", servicesCents: 0, optionsCents: 0, travelFeeCents: 0, totalCents: 0, depositCents: 0 }]
            : table === companies
              ? [{ name: "Atelier A", slug: "atelier-a", logoUrl: null }]
              : []
        const result = Object.assign(Promise.resolve(rows), { limit: async () => rows })
        return { where: () => result }
      },
    }),
  },
}))
vi.mock("@/lib/booking/location", () => ({ getBookingLocationType: async () => "workshop" }))
vi.mock("@/lib/email/send", () => ({ sendEmail: h.send }))
vi.mock("@/lib/visits/share", () => ({ visitShareLink: h.link }))
vi.mock("@/lib/gift-cards/queries", () => ({ getBookingGiftSummary: async () => ({ cents: 0, items: [] }) }))

import { sendReviewRequestEmail, sendStatusChangeEmail } from "@/lib/email/notifications"

const url = "https://atelier-a.exemple.fr/photos-visite?t=jeton"
const review = () => sendReviewRequestEmail(10, { reviewUrl: "https://g.page/r/avis", optOutUrl: "https://x.fr/stop" })
const html = () => h.send.mock.calls[0][0].html

beforeEach(() => {
  process.env.NOTIFICATIONS_ENABLED = "true"
  h.send.mockClear()
  h.link.mockReset()
})

describe("L160 — lien des photos dans les envois", () => {
  for (const [name, send] of [
    ["fin de prestation", () => sendStatusChangeEmail(10, "completed")],
    ["demande d'avis", review],
  ] as const) {
    it(`${name} : lien ajouté pour la visite et l'entreprise de la réservation`, async () => {
      h.link.mockResolvedValue(url)
      await send()
      expect(h.link).toHaveBeenCalledWith(1, 10, "atelier-a")
      expect(html()).toContain(url)
    })
    it(`${name} : envoi non activé, aucun lien`, async () => {
      h.link.mockResolvedValue(null)
      await send()
      expect(h.send).toHaveBeenCalledTimes(1)
      expect(html()).not.toContain("photos-visite")
    })
  }
  it("confirmation de rendez-vous : le lien n'est même pas cherché", async () => {
    await sendStatusChangeEmail(10, "confirmed")
    expect(h.link).not.toHaveBeenCalled()
  })
})
