import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/** L153 — demande d'avis : une par visite, une par client sur 90 jours, envoi seul entre 9 h et 19 h. */
const h = vi.hoisted(() => ({ db: null as unknown, send: vi.fn(async () => ({ state: "sent" as const, providerMessageId: "m" })) }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return h.db
  },
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/notifications/settings-store", () => ({ notificationsSchemaReady: async () => true }))
vi.mock("@/lib/notifications/review-resolver", () => ({ resolveTenantReviewLink: async () => "https://g.page/r/avis" }))
vi.mock("@/lib/notifications/opt-out-store", () => ({ checkReviewOptOut: async () => "not_opted_out" }))
vi.mock("@/lib/notifications/opt-out-url", () => ({ buildReviewOptOutUrl: () => "https://www.exemple.fr/d?t=x" }))
vi.mock("@/lib/flow/agent/settings-store", () => ({ isPaused: async () => false, pausedCompanyIds: async () => new Set<number>() }))
vi.mock("@/lib/email/notifications", () => ({ sendReviewRequestEmail: h.send, sendNextBookingOfferEmail: vi.fn(), sendProReminderEmail: vi.fn() }))

import { processDueNotifications, requestReviewNow } from "@/lib/notifications/outbox"

let pg: PGlite
beforeAll(async () => {
  process.env.NOTIFICATIONS_ENABLED = "true"
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, timezone text);
    CREATE TABLE settings (id serial PRIMARY KEY, "companyId" int, "businessEmail" text, pro_reminder_enabled boolean DEFAULT false, pro_reminder_offset_hours int DEFAULT 2, review_request_enabled boolean DEFAULT true, review_request_offset_hours int DEFAULT 2);
    CREATE TABLE bookings (id int PRIMARY KEY, "companyId" int, "customerEmail" text, status text DEFAULT 'completed', completed_at timestamptz, date date, "startTime" text);
    INSERT INTO companies (timezone) VALUES ('Europe/Paris'), ('Europe/Paris');
    INSERT INTO settings ("companyId") VALUES (1), (2);
  `)
  await pg.exec(`CREATE TABLE notification_outbox (id serial PRIMARY KEY, "companyId" int, "bookingId" int, type text, recipient text, status text, send_at timestamptz, attempts int DEFAULT 0, reason text, provider_message_id text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), UNIQUE ("companyId", "bookingId", type))`)
  h.db = drizzle(pg)
})
afterAll(async () => {
  delete process.env.NOTIFICATIONS_ENABLED
  await pg.close()
})
beforeEach(async () => {
  await pg.exec(`TRUNCATE bookings, notification_outbox`)
  h.send.mockClear()
})

const done = (id: number, company: number, email: string, at: string) =>
  pg.exec(`INSERT INTO bookings (id, "companyId", "customerEmail", completed_at) VALUES (${id}, ${company}, '${email}', '${at}')`)
const pass = (iso: string) => processDueNotifications(new Date(iso))

describe("L153 — plage 9 h - 19 h", () => {
  it("prestation terminée le soir : rien la nuit, envoi le lendemain à 9 h, jamais perdu", async () => {
    await done(1, 1, "a@x.fr", "2026-12-07T19:00:00Z") // 20 h à Paris, +2 h = 22 h
    await pass("2026-12-07T21:00:00Z")
    expect(h.send).not.toHaveBeenCalled()
    await pass("2026-12-08T08:00:00Z") // 9 h
    expect(h.send).toHaveBeenCalledTimes(1)
  })
})

describe("L153 — un message par visite, un par client sur 90 jours", () => {
  it("deux visites du même client : une seule demande ; après 90 jours, de nouveau", async () => {
    await done(1, 1, "a@x.fr", "2026-12-07T08:00:00Z")
    await done(2, 1, "A@x.fr", "2026-12-07T08:00:00Z")
    await pass("2026-12-07T10:00:00Z")
    await pass("2026-12-07T10:30:00Z")
    expect(h.send).toHaveBeenCalledTimes(1)
    await done(3, 1, "a@x.fr", "2027-03-15T08:00:00Z")
    await pg.exec(`UPDATE notification_outbox SET updated_at = '2026-12-07T10:00:00Z'`)
    await pass("2027-03-15T10:00:00Z")
    expect(h.send).toHaveBeenCalledTimes(2)
  })

  it("le geste immédiat du pro respecte aussi les 90 jours ; le tenant B n'est pas concerné", async () => {
    await done(1, 1, "a@x.fr", "2026-12-01T08:00:00Z")
    await done(2, 1, "a@x.fr", "2026-12-02T08:00:00Z")
    await done(3, 2, "a@x.fr", "2026-12-02T08:00:00Z")
    expect(await requestReviewNow(1, 1)).toBe("sent")
    expect(await requestReviewNow(1, 2)).toBe("already")
    expect(await requestReviewNow(2, 3)).toBe("sent")
    expect(h.send).toHaveBeenCalledTimes(2)
  })
})
