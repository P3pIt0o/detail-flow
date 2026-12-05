import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/** L137 — décalage d'un rendez-vous menacé par la pluie ou le gel, par un lien à jeton. */
const { holder, mails } = vi.hoisted(() => ({
  holder: { db: null as unknown, slots: ["09:00", "14:00"], busy: [] as Array<{ date: string; startTime: string; endTime: string }>, businessEmail: "pro@example.fr" as string | null },
  mails: vi.fn(),
}))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))
vi.mock("@/lib/booking/availability", () => ({
  getAvailability: async (date: string) => ({ date, available: holder.slots.length > 0, slots: holder.slots }),
  createAvailabilityContext: () => undefined,
  timeToMinutes: (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)),
  minutesToTime: (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`,
}))
vi.mock("@/lib/booking/queries", () => ({
  getSettings: async () => ({ bufferMin: 0, maxVehiclesPerDay: 2, businessEmail: holder.businessEmail }),
  // Pas de lecture via la base ici : PGlite n'a qu'une connexion, occupée par la transaction.
  getActiveBookingsForDate: async (date: string) => holder.busy.filter((b) => b.date === date),
  countVehiclesForDate: async () => 0,
}))
vi.mock("@/lib/calendar-sync/store", () => ({ getExternalBusyForDate: async () => ({ fullDay: false, ranges: [] }) }))
vi.mock("@/lib/email/send", () => ({ sendEmail: mails }))
vi.mock("@/lib/email/notifications", () => ({ sendBookingUpdatedEmail: vi.fn(async () => {}) }))

import { chooseRescheduleSlot, loadReschedule, proposeReschedule } from "@/lib/booking/reschedule"

const A = 1
const B = 2
const NOW = new Date("2026-12-08T08:00:00Z")
let pg: PGlite

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text, timezone text, email text);
    CREATE TABLE services (id serial PRIMARY KEY);
    CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" integer, status text, location_type text, date date, "startTime" text, "endTime" text,
      "totalDurationMin" integer, "totalCents" integer, "depositCents" integer, "customerName" text, "reminderSentAt" timestamp, "updatedAt" timestamp);
    CREATE TABLE booking_items (id serial PRIMARY KEY, "bookingId" integer);
    CREATE TABLE notification_outbox (id serial PRIMARY KEY, "companyId" integer, "bookingId" integer, type text);
    INSERT INTO companies (name, timezone, email) VALUES ('A', 'Europe/Paris', 'owner-a@example.fr'), ('B', 'Europe/Paris', 'owner-b@example.fr');`)
  await pg.exec(readFileSync("scripts/flow-agent-migration.sql", "utf8"))
  holder.db = drizzle(pg)
})
afterAll(async () => {
  await pg.close()
})
beforeEach(async () => {
  holder.slots = ["09:00", "14:00"]
  holder.busy = []
  holder.businessEmail = "pro@example.fr"
  mails.mockReset().mockResolvedValue({ ok: true })
  await pg.exec(`DELETE FROM flow_reschedules; DELETE FROM bookings; DELETE FROM booking_items; DELETE FROM notification_outbox;
    INSERT INTO bookings (id, "companyId", status, location_type, date, "startTime", "endTime", "totalDurationMin", "totalCents", "depositCents", "customerName", "reminderSentAt")
    VALUES (10, 1, 'confirmed', 'client', '2026-12-09', '10:00', '12:00', 120, 12000, 3000, 'Léa', now());
    INSERT INTO booking_items ("bookingId") VALUES (10);
    INSERT INTO notification_outbox ("companyId", "bookingId", type) VALUES (1, 10, 'pro_reminder'), (1, 10, 'review_request')`)
})

const booking = async () => (await pg.query<Record<string, unknown>>(`SELECT date::text AS date, "startTime", "endTime", "totalCents", "depositCents", "reminderSentAt" FROM bookings WHERE id = 10`)).rows[0]
const propose = async () => (await proposeReschedule(A, 10, NOW, 3))!

describe("L137 — décalage météo", () => {
  it("2 ou 3 créneaux, après le jour menacé ; seul le jeton haché est enregistré", async () => {
    const p = await propose()
    expect(p.slots.length).toBeGreaterThanOrEqual(2)
    expect(p.slots.length).toBeLessThanOrEqual(3)
    expect(p.slots.every((s) => s.date > "2026-12-09" && s.date <= "2026-12-22")).toBe(true)
    expect(JSON.stringify((await pg.query(`SELECT * FROM flow_reschedules`)).rows)).not.toContain(p.token)
  })

  it("une seule proposition par rendez-vous ; jamais pour l'atelier, ni pour une autre entreprise", async () => {
    expect(await proposeReschedule(B, 10, NOW, 3)).toBeNull()
    await pg.exec(`UPDATE bookings SET location_type = 'workshop' WHERE id = 10`)
    expect(await proposeReschedule(A, 10, NOW, 3)).toBeNull()
    await pg.exec(`UPDATE bookings SET location_type = 'client' WHERE id = 10`)
    expect(await propose()).not.toBeNull()
    expect(await proposeReschedule(A, 10, NOW, 3)).toBeNull()
  })

  it("aucun créneau libre : aucune proposition", async () => {
    holder.slots = []
    expect(await proposeReschedule(A, 10, NOW, 3)).toBeNull()
  })

  it("le choix déplace le rendez-vous, sans toucher aux montants, relance le rappel et prévient le pro", async () => {
    const p = await propose()
    expect((await loadReschedule(A, p.token, NOW))!.slots).toEqual(p.slots)
    expect((await booking()).date).toBe("2026-12-09") // lecture sans écriture
    const r = await chooseRescheduleSlot(A, p.token, 1, NOW)
    expect(r.ok).toBe(true)
    expect(await booking()).toMatchObject({ date: p.slots[1].date, startTime: p.slots[1].time, totalCents: 12000, depositCents: 3000, reminderSentAt: null })
    expect((await pg.query(`SELECT type FROM notification_outbox`)).rows).toEqual([{ type: "review_request" }])
    expect(mails).toHaveBeenCalledWith(expect.objectContaining({ to: "pro@example.fr" }))
  })

  it("M5 : sans e-mail professionnel, le pro est prévenu à l'e-mail du propriétaire de SON entreprise", async () => {
    holder.businessEmail = null
    const p = await propose()
    expect((await chooseRescheduleSlot(A, p.token, 0, NOW)).ok).toBe(true)
    expect(mails).toHaveBeenCalledTimes(1)
    expect(mails).toHaveBeenCalledWith(expect.objectContaining({ to: "owner-a@example.fr" }))
  })

  it("jeton faux, d'un autre tenant, rejoué ou expiré : rien ne bouge", async () => {
    const p = await propose()
    expect(await loadReschedule(B, p.token, NOW)).toBeNull()
    expect((await chooseRescheduleSlot(B, p.token, 0, NOW)).ok).toBe(false)
    expect((await chooseRescheduleSlot(A, "x".repeat(43), 0, NOW)).ok).toBe(false)
    expect((await chooseRescheduleSlot(A, p.token, 9, NOW)).ok).toBe(false)
    expect((await chooseRescheduleSlot(A, p.token, 0, new Date("2026-12-09T09:30:00Z"))).ok).toBe(false)
    expect((await booking()).date).toBe("2026-12-09")
    expect((await chooseRescheduleSlot(A, p.token, 0, NOW)).ok).toBe(true)
    expect((await chooseRescheduleSlot(A, p.token, 1, NOW)).ok).toBe(false)
    expect((await booking()).date).toBe(p.slots[0].date)
  })

  it("créneau pris entre-temps, rendez-vous déjà déplacé ou annulé : refus", async () => {
    const p = await propose()
    holder.busy = [{ date: p.slots[0].date, startTime: p.slots[0].time, endTime: "23:00" }]
    expect((await chooseRescheduleSlot(A, p.token, 0, NOW)).ok).toBe(false)
    await pg.exec(`UPDATE bookings SET "startTime" = '11:00' WHERE id = 10`)
    expect((await chooseRescheduleSlot(A, p.token, 1, NOW)).ok).toBe(false)
    await pg.exec(`UPDATE bookings SET "startTime" = '10:00', status = 'cancelled' WHERE id = 10`)
    expect((await chooseRescheduleSlot(A, p.token, 1, NOW)).ok).toBe(false)
    expect((await booking()).date).toBe("2026-12-09")
  })
})
