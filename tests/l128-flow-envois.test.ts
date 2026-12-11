import { beforeEach, describe, expect, it, vi } from "vitest"
import { PgDialect } from "drizzle-orm/pg-core"

/**
 * L128 — envois immédiats au client (demande d'avis, prochain rendez-vous) via
 * la MÊME outbox que l'envoi automatique : anti-doublon, désinscription, droit.
 * Base, fournisseur d'e-mails et licences simulés.
 */
vi.mock("server-only", () => ({}))

const h = vi.hoisted(() => ({
  claimed: new Set<string>(),
  skipped: new Map<string, { status: "skipped" | "invalid"; reason: string }>(),
  bookings: [{ id: 10, companyId: 1, email: "marie@x.fr" }],
  optOut: "not_opted_out" as "opted_out" | "not_opted_out" | "unavailable",
  allowed: true,
  sql: [] as Array<{ sql: string; params: unknown[] }>,
  review: vi.fn(async () => ({ state: "sent" as const, providerMessageId: "m1" })),
  offer: vi.fn(async () => ({ state: "sent" as const, providerMessageId: "m2" })),
}))
const dialect = new PgDialect()

vi.mock("@/lib/db", () => ({
  db: {
    execute: async (q: Parameters<PgDialect["sqlToQuery"]>[0]) => {
      const { sql, params } = dialect.sqlToQuery(q)
      h.sql.push({ sql, params })
      if (sql.includes("FROM bookings")) {
        const [bookingId, companyId] = params as number[]
        const b = h.bookings.find((x) => x.id === bookingId && x.companyId === companyId)
        return { rows: b ? [{ email: b.email }] : [] }
      }
      if (sql.trim().startsWith("SELECT status") && sql.includes("notification_outbox")) {
        const key = `${params[0]}:${params[1]}:${params[2]}`
        const s = h.skipped.get(key)
        return { rows: s ? [s] : h.claimed.has(key) ? [{ status: "sent", reason: null }] : [] }
      }
      if (sql.includes("'sending'")) {
        const key = `${params[0]}:${params[1]}:${params[2]}`
        const s = h.skipped.get(key)
        if (s) {
          // Ligne terminale sans envoi : reprise seulement si la requête l'autorise (hors désinscription).
          if (!(sql.includes("IN ('skipped', 'invalid')") && s.reason !== "opted_out")) return { rows: [] }
          h.skipped.delete(key)
        }
        if (h.claimed.has(key)) return { rows: [] }
        h.claimed.add(key)
        return { rows: [{ id: h.claimed.size }] }
      }
      return { rows: [] }
    },
  },
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => h.allowed }))
vi.mock("@/lib/notifications/settings-store", () => ({ notificationsSchemaReady: async () => true }))
vi.mock("@/lib/notifications/review-resolver", () => ({ resolveTenantReviewLink: async () => "https://g.page/r/avis" }))
vi.mock("@/lib/notifications/opt-out-store", () => ({ checkReviewOptOut: async () => h.optOut }))
vi.mock("@/lib/notifications/opt-out-url", () => ({ buildReviewOptOutUrl: () => "https://www.exemple.fr/desinscription?t=x" }))
vi.mock("@/lib/email/notifications", () => ({
  sendReviewRequestEmail: h.review,
  sendNextBookingOfferEmail: h.offer,
  sendProReminderEmail: vi.fn(),
}))

import { offerNextBookingNow, requestReviewNow } from "@/lib/notifications/outbox"
import { getFlowPack } from "@/lib/flow/pack"

const texts = getFlowPack().calls.email

beforeEach(() => {
  process.env.NOTIFICATIONS_ENABLED = "true"
  h.claimed.clear()
  h.skipped.clear()
  h.optOut = "not_opted_out"
  h.allowed = true
  h.sql.length = 0
  h.review.mockClear()
  h.offer.mockClear()
})

describe("L128 — demande d'avis immédiate", () => {
  it("envoyée une fois ; rejouée : aucun second envoi", async () => {
    expect(await requestReviewNow(1, 10)).toBe("sent")
    expect(await requestReviewNow(1, 10)).toBe("already")
    expect(h.review).toHaveBeenCalledTimes(1)
    expect(h.review).toHaveBeenCalledWith(10, { reviewUrl: "https://g.page/r/avis", optOutUrl: expect.stringMatching(/^https:/) })
  })
  it("même clé que l'envoi automatique : jamais de doublon avec la passe cron", async () => {
    h.claimed.add("1:10:review_request") // déjà réclamé par la passe automatique
    expect(await requestReviewNow(1, 10)).toBe("already")
    expect(h.review).not.toHaveBeenCalled()
  })
  it("client désinscrit : aucun e-mail", async () => {
    h.optOut = "opted_out"
    expect(await requestReviewNow(1, 10)).toBe("opted_out")
    expect(h.review).not.toHaveBeenCalled()
  })
  it.each(["missed_window", "no_recipient"])("ligne sautée par la passe automatique (%s) : rien n'était parti, Flow envoie", async (reason) => {
    h.skipped.set("1:10:review_request", { status: "skipped", reason })
    expect(await requestReviewNow(1, 10)).toBe("sent")
    expect(h.review).toHaveBeenCalledTimes(1)
    expect(await requestReviewNow(1, 10)).toBe("already")
    expect(h.review).toHaveBeenCalledTimes(1)
  })
  it("ligne « destinataire invalide » de la passe automatique, adresse désormais valide : Flow envoie", async () => {
    h.skipped.set("1:10:review_request", { status: "invalid", reason: "invalid_recipient" })
    expect(await requestReviewNow(1, 10)).toBe("sent")
  })
  it("désinscription notée dans l'outbox : jamais « déjà envoyée », jamais renvoyée", async () => {
    h.skipped.set("1:10:review_request", { status: "skipped", reason: "opted_out" })
    expect(await requestReviewNow(1, 10)).toBe("opted_out")
    expect(h.review).not.toHaveBeenCalled()
  })
  it("relecture du statut filtrée par tenant", async () => {
    h.skipped.set("1:10:review_request", { status: "skipped", reason: "opted_out" })
    await requestReviewNow(1, 10)
    const read = h.sql.find((q) => q.sql.trim().startsWith("SELECT status"))
    expect(read?.sql).toMatch(/"companyId" = \$1 AND "bookingId" = \$2 AND type = \$3/)
    expect(read?.params).toEqual([1, 10, "review_request"])
  })
  it("vérification de désinscription indisponible : aucun e-mail", async () => {
    h.optOut = "unavailable"
    expect(await requestReviewNow(1, 10)).toBe("unavailable")
    expect(h.review).not.toHaveBeenCalled()
  })
  it("droit review_requests absent : aucun e-mail", async () => {
    h.allowed = false
    expect(await requestReviewNow(1, 10)).toBe("not_allowed")
    expect(h.review).not.toHaveBeenCalled()
  })
  it("NOTIFICATIONS_ENABLED absent : aucun accès base, aucun e-mail", async () => {
    process.env.NOTIFICATIONS_ENABLED = ""
    expect(await requestReviewNow(1, 10)).toBe("unavailable")
    expect(h.sql).toHaveLength(0)
    expect(h.review).not.toHaveBeenCalled()
  })
  it("tenant B : la réservation de A est introuvable, rien n'est réclamé ni envoyé", async () => {
    expect(await requestReviewNow(2, 10)).toBe("failed")
    expect(h.claimed.size).toBe(0)
    expect(h.review).not.toHaveBeenCalled()
    expect(h.sql[0].sql).toMatch(/"companyId" = \$2 AND status = 'completed'/)
  })
})

describe("L128 — proposition du prochain rendez-vous", () => {
  it("e-mail envoyé une fois, avec les textes du pack et la désinscription", async () => {
    expect(await offerNextBookingNow(1, 10, texts)).toBe("sent")
    expect(await offerNextBookingNow(1, 10, texts)).toBe("already")
    expect(h.offer).toHaveBeenCalledTimes(1)
    expect(h.offer).toHaveBeenCalledWith(10, { optOutUrl: expect.stringMatching(/^https:/), texts })
    expect([...h.claimed]).toEqual(["1:10:next_booking_offer"])
  })
  it("client désinscrit : aucun e-mail", async () => {
    h.optOut = "opted_out"
    expect(await offerNextBookingNow(1, 10, texts)).toBe("opted_out")
    expect(h.offer).not.toHaveBeenCalled()
  })
  it("tenant B : rien", async () => {
    expect(await offerNextBookingNow(2, 10, texts)).toBe("failed")
    expect(h.offer).not.toHaveBeenCalled()
  })
  it("aucun délai chiffré inventé dans le texte", () => {
    expect(texts.body("Marie")).toContain("quand vous le souhaitez")
    expect(texts.body("Marie")).not.toMatch(/\d+\s*(jours|semaines|mois)/)
  })
})
