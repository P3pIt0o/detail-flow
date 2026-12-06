import { beforeEach, describe, expect, it, vi } from "vitest"
import { PgDialect } from "drizzle-orm/pg-core"

/**
 * L90 — un désinscrit d'une campagne ne reçoit pas la proposition de prochain
 * rendez-vous du même professionnel. La demande d'avis reste inchangée.
 */
vi.mock("server-only", () => ({}))

const h = vi.hoisted(() => ({
  table: true,
  readFails: false,
  unsubscribed: [] as Array<{ companyId: number; contact: string }>,
  skips: [] as unknown[][],
  review: vi.fn(async () => ({ state: "sent" as const, providerMessageId: "m1" })),
  offer: vi.fn(async () => ({ state: "sent" as const, providerMessageId: "m2" })),
}))
const dialect = new PgDialect()

vi.mock("@/lib/db", () => ({
  db: {
    execute: async (q: Parameters<PgDialect["sqlToQuery"]>[0]) => {
      const { sql, params } = dialect.sqlToQuery(q)
      if (sql.includes("FROM bookings")) return { rows: [{ email: "Marie@X.fr" }] }
      if (sql.includes("to_regclass('client_campaign_unsubscribes')")) return { rows: [{ ok: h.table }] }
      if (sql.includes("FROM client_campaign_unsubscribes")) {
        if (h.readFails) throw new Error("lecture impossible")
        const [companyId, contact] = params as [number, string]
        return { rows: h.unsubscribed.filter((u) => u.companyId === companyId && u.contact === contact) }
      }
      if (sql.includes("INSERT INTO notification_outbox")) {
        h.skips.push(params)
        return { rows: [{ id: 1 }] }
      }
      return { rows: [] }
    },
  },
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/notifications/settings-store", () => ({ notificationsSchemaReady: async () => true }))
vi.mock("@/lib/notifications/review-resolver", () => ({ resolveTenantReviewLink: async () => "https://g.page/r/avis" }))
vi.mock("@/lib/notifications/opt-out-store", () => ({ checkReviewOptOut: async () => "not_opted_out" }))
vi.mock("@/lib/notifications/opt-out-url", () => ({ buildReviewOptOutUrl: () => "https://www.exemple.fr/d?t=x" }))
vi.mock("@/lib/email/notifications", () => ({
  sendReviewRequestEmail: h.review,
  sendNextBookingOfferEmail: h.offer,
  sendProReminderEmail: vi.fn(),
}))

import { offerNextBookingNow, requestReviewNow } from "@/lib/notifications/outbox"
import { getFlowPack } from "@/lib/flow/pack"

const texts = getFlowPack().calls.email
const A = 1
const B = 2

beforeEach(() => {
  process.env.NOTIFICATIONS_ENABLED = "true"
  h.table = true
  h.readFails = false
  h.unsubscribed = []
  h.skips = []
  h.review.mockClear()
  h.offer.mockClear()
})

describe("L90 — proposition de prochain rendez-vous et désinscription des campagnes", () => {
  it("désinscrit d'une campagne : aucun envoi, « opted_out » enregistré", async () => {
    h.unsubscribed = [{ companyId: A, contact: "marie@x.fr" }]
    expect(await offerNextBookingNow(A, 10, texts)).toBe("opted_out")
    expect(h.offer).not.toHaveBeenCalled()
    expect(h.skips.flat()).toContain("opted_out")
  })
  it("désinscription chez le tenant B : rien n'est empêché chez le tenant A", async () => {
    h.unsubscribed = [{ companyId: B, contact: "marie@x.fr" }]
    expect(await offerNextBookingNow(A, 10, texts)).toBe("sent")
  })
  it("table des campagnes absente : inchangé", async () => {
    h.table = false
    h.readFails = true
    expect(await offerNextBookingNow(A, 10, texts)).toBe("sent")
  })
  it("lecture en échec : aucun envoi", async () => {
    h.readFails = true
    expect(await offerNextBookingNow(A, 10, texts)).toBe("unavailable")
    expect(h.offer).not.toHaveBeenCalled()
  })
  it("demande d'avis (non promotionnelle) inchangée", async () => {
    h.unsubscribed = [{ companyId: A, contact: "marie@x.fr" }]
    expect(await requestReviewNow(A, 10)).toBe("sent")
  })
})
