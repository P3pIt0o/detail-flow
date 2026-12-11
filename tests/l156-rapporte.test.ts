import { beforeEach, describe, expect, it, vi } from "vitest"

/** L156 — « Flow vous a rapporté » et « Ce que Flow a fait » : réservations réelles seulement. Sans base. */
vi.mock("server-only", () => ({}))

const m = vi.hoisted(() => ({ queries: [] as Array<{ sql: string; params: unknown[] }> }))
vi.mock("@/lib/db", () => ({
  db: {
    async execute(query: unknown) {
      const { PgDialect } = await import("drizzle-orm/pg-core")
      m.queries.push(new PgDialect().sqlToQuery(query as never))
      return { rows: [] }
    },
  },
}))

import { buildDone, loadDone } from "@/lib/flow/done-journal"
import { computeEarnings, loadEarnings, monthStartOf, type FlowBooking, type FlowSend } from "@/lib/flow/earnings"

const NOW = new Date("2026-12-20T10:00:00Z")
const MONTH = monthStartOf(NOW, "Europe/Paris")
const send = (over: Partial<FlowSend> = {}): FlowSend => ({
  kind: "followup",
  sentAt: new Date("2026-12-02T09:00:00Z"),
  contact: "sophie@example.fr",
  name: "Sophie",
  promoCodeId: null,
  ...over,
})
const booking = (over: Partial<FlowBooking> = {}): FlowBooking => ({
  id: 1,
  status: "confirmed",
  demo: false,
  createdAt: new Date("2026-12-03T12:00:00Z"),
  date: "2026-12-10",
  totalCents: 9500,
  email: "Sophie@example.fr",
  phone: null,
  name: "Sophie",
  promoCodeId: null,
  ...over,
})

beforeEach(() => {
  m.queries = []
})

describe("L156 — montant rapporté", () => {
  it("compte une réservation réelle du même client après l'envoi", () => {
    expect(computeEarnings([send()], [booking()], MONTH)).toMatchObject({ cents: 9500, count: 1, messages: 1 })
  })

  it.each([
    ["annulée", { status: "cancelled" }],
    ["acompte non payé", { status: "pending_deposit" }],
    ["de démonstration", { demo: true }],
    ["antérieure à l'envoi", { createdAt: new Date("2026-12-01T08:00:00Z") }],
    ["d'un autre client", { email: "marc@example.fr" }],
  ])("exclut une réservation %s", (_label, over) => {
    expect(computeEarnings([send()], [booking(over)], MONTH)).toMatchObject({ cents: 0, count: 0 })
  })

  it("exclut au-delà de 30 jours, sauf avec le code d'une offre jour creux", () => {
    const old = send({ sentAt: new Date("2026-11-01T09:00:00Z") })
    expect(computeEarnings([old], [booking()], MONTH).count).toBe(0)
    const gap = send({ kind: "gap", sentAt: new Date("2026-11-01T09:00:00Z"), promoCodeId: "7", contact: null })
    expect(computeEarnings([gap], [booking({ promoCodeId: "7", email: null })], MONTH).count).toBe(1)
  })

  it("un remerciement ou un message météo ne « rapporte » rien", () => {
    expect(computeEarnings([send({ kind: "thanks" }), send({ kind: "weather" })], [booking()], MONTH).count).toBe(0)
  })

  it("une réservation n'est comptée qu'une fois, même après plusieurs envois", () => {
    const sends = [send(), send({ kind: "season", sentAt: new Date("2026-12-02T15:00:00Z") })]
    expect(computeEarnings(sends, [booking()], MONTH)).toMatchObject({ cents: 9500, count: 1, messages: 2 })
  })

  it("le mois civil suit le fuseau de l'entreprise", () => {
    expect(MONTH.toISOString()).toBe("2026-11-30T23:00:00.000Z")
  })

  it("aucune réservation : zéro, sans chiffre inventé", () => {
    expect(computeEarnings([], [], MONTH)).toEqual({ cents: 0, count: 0, messages: 0, details: [] })
  })
})

describe("L156 — journal", () => {
  it("une ligne par action, complétée par la réservation obtenue, avec le bon accord", () => {
    const lines = buildDone(
      [send({ sentAt: new Date("2026-12-19T09:00:00Z") }), send({ kind: "gap", name: "Marc", contact: null, sentAt: new Date("2026-12-18T09:00:00Z") })],
      [booking({ createdAt: new Date("2026-12-19T12:00:00Z"), date: "2026-12-24" })],
      [],
      NOW,
      "Europe/Paris",
    )
    expect(lines[0]).toMatchObject({ text: "Rappel envoyé à Sophie", result: "a réservé jeudi" })
    expect(lines[1]).toMatchObject({ text: "Offre jour creux envoyée à Marc", result: null })
  })
})

describe("L156 — isolation des entreprises", () => {
  it("chaque lecture du montant et du journal est filtrée par l'entreprise demandée, jamais une autre", async () => {
    await loadEarnings(41, "Europe/Paris", NOW)
    await loadDone(41, "Europe/Paris", NOW)
    expect(m.queries.length).toBeGreaterThanOrEqual(8)
    for (const q of m.queries) {
      expect(q.sql).toMatch(/"companyId" = \$\d/)
      expect(q.params).toContain(41)
    }
  })
})
