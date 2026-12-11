import { beforeAll, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { PgDialect } from "drizzle-orm/pg-core"
import type { SQL } from "drizzle-orm"

/**
 * L105 — ajouts à la requête groupée de l'accueil (VRAIE base en mémoire) :
 * visites à terminer (30 derniers jours, confirmées, hors démonstration), positions
 * des rendez-vous et frais de déplacement, toujours filtrés par `companyId`.
 */
vi.mock("server-only", () => ({}))
const { holder } = vi.hoisted(() => ({
  holder: { calls: 0, pg: null as null | { query: (q: string, p: unknown[]) => Promise<{ rows: unknown[] }> } },
}))
vi.mock("@/lib/db", () => {
  const dialect = new PgDialect()
  return {
    db: {
      execute: async (q: SQL) => {
        holder.calls++
        const r = dialect.sqlToQuery(q)
        return holder.pg!.query(r.sql, r.params as unknown[])
      },
    },
  }
})

import { loadTodayData } from "@/lib/admin/today-query"

const A = 1
const B = 2
const opts = { timezone: "Europe/Paris", canStats: false, canLeads: false, now: new Date("2026-11-29T10:00:00Z") }
let pg: PGlite

const SCHEMA = `
  CREATE TABLE settings ("companyId" int, "businessName" text, "businessPhone" text, "businessAddress" text, "billingProfileConfirmedAt" timestamp,
    "businessLat" numeric, "businessLng" numeric, "pricePerKmCents" int DEFAULT 0, "freeDistanceKm" numeric DEFAULT 0);
  CREATE TABLE services (id serial, "companyId" int, visible boolean DEFAULT true);
  CREATE TABLE vehicle_types (id serial, "companyId" int, active boolean DEFAULT true);
  CREATE TABLE business_hours (id serial, "companyId" int, "isOpen" boolean);
  CREATE TABLE public_page_config (id serial, "companyId" int, "publishedAt" timestamp);
  CREATE TABLE bookings (id int PRIMARY KEY, "companyId" int, "isDemoData" boolean DEFAULT false, "customerName" text, "customerEmail" text,
    "customerPhone" text, address text, date date, "startTime" text, status text, "totalCents" int DEFAULT 0, "depositCents" int DEFAULT 0,
    "manageToken" text, "createdAt" timestamp DEFAULT '2026-01-01', "addressLat" numeric, "addressLng" numeric);
  CREATE TABLE booking_items (id serial, "bookingId" int, "serviceName" text, "vehicleTypeName" text, "vehicleBrand" text, "vehicleModel" text);
  CREATE TABLE invoices (id int PRIMARY KEY, "companyId" int, "bookingId" int, "originalInvoiceId" int, "documentType" text DEFAULT 'invoice',
    status text, "currencyCode" text, "serviceDate" date, "issueDate" date, "createdAt" timestamp DEFAULT now(), "totalCents" int, "balanceCents" int DEFAULT 0);
  CREATE TABLE payments (id serial, "companyId" int, "bookingId" int, status text, "grossAmountCents" int, "refundedAmountCents" int DEFAULT 0, "paidAt" timestamp, "refundedAt" timestamp);
  CREATE TABLE gift_card_redemptions (id serial, "companyId" int, "bookingId" int, "amountCents" int, status text);
  CREATE TABLE custom_requests (id int PRIMARY KEY, "companyId" int, status text, "createdAt" timestamp DEFAULT now());
  CREATE TABLE leads (id serial, "companyId" int, status text, "nextFollowUpAt" timestamp);
  CREATE TABLE maintenance_subscription_requests (id serial, "companyId" int, status text, "expiresAt" timestamp, "createdAt" timestamp DEFAULT now());
  CREATE TABLE maintenance_cancellation_requests (id serial, "companyId" int, status text, "createdAt" timestamp DEFAULT now());
  CREATE TABLE tenant_analytics_daily (id serial, "companyId" int, date text, "uniqueVisitors" int);
`

function seed(c: number) {
  const id = (n: number) => c * 1000 + n
  return `
    INSERT INTO settings VALUES (${c}, 'Ent ${c}', '06', 'rue ${c}', now(), 43.6, 1.44, ${c * 50}, ${c * 5});
    INSERT INTO bookings(id, "companyId", "isDemoData", "customerName", address, date, "startTime", status, "totalCents", "addressLat", "addressLng") VALUES
      (${id(1)}, ${c}, false, 'Jour ${c}', '1 rue, 31000 Toulouse', '2026-11-29', '09:00', 'confirmed', 9000, 43.61, 1.45),
      (${id(2)}, ${c}, false, 'Hier ${c}', 'a', '2026-11-28', '09:00', 'confirmed', 100, null, null),
      (${id(3)}, ${c}, false, 'Vieux ${c}', 'a', '2026-10-20', '09:00', 'confirmed', 100, null, null),
      (${id(4)}, ${c}, true, 'Demo ${c}', 'a', '2026-11-27', '09:00', 'confirmed', 100, null, null),
      (${id(5)}, ${c}, false, 'Fini ${c}', 'a', '2026-11-26', '09:00', 'completed', 100, null, null),
      (${id(6)}, ${c}, false, 'Limite ${c}', 'a', '2026-10-30', '10:00', 'confirmed', 100, null, null),
      (${id(7)}, ${c}, false, 'Hors ${c}', 'a', '2026-10-29', '10:00', 'confirmed', 100, null, null);
    INSERT INTO booking_items("bookingId", "serviceName", "vehicleTypeName", "vehicleBrand", "vehicleModel") VALUES
      (${id(2)}, 'Lavage', 'SUV', null, null), (${id(6)}, 'Lavage', 'Citadine', 'Renault', 'Clio');
  `
}

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(SCHEMA)
  await pg.exec(seed(A))
  await pg.exec(seed(B))
  holder.pg = pg as never
})

describe("L105 — requête de l'accueil", () => {
  it("visites à terminer : confirmées, passées, 30 derniers jours, hors démonstration, du seul tenant", async () => {
    for (const [c, other] of [[A, B], [B, A]]) {
      holder.calls = 0
      const d = await loadTodayData(c, opts)
      expect(holder.calls).toBe(1)
      expect(d.toFinish?.total).toBe(2)
      expect(d.toFinish?.items.map((i) => i.customerName)).toEqual([`Hier ${c}`, `Limite ${c}`])
      expect(d.toFinish?.items.map((i) => i.vehicle)).toEqual(["SUV", "Renault Clio"])
      expect(d.toFinish?.items[0].date).toBe("2026-11-28")
      expect(JSON.stringify(d.toFinish)).not.toMatch(new RegExp(`(Hier|Limite|Vieux|Demo) ${other}`))
    }
  })

  it("positions des rendez-vous du jour, point de départ et frais de déplacement du tenant", async () => {
    const d = await loadTodayData(B, opts)
    expect(d.todayBookings.map((b) => [b.customerName, b.lat, b.lng])).toEqual([["Jour 2", 43.61, 1.45]])
    expect(d.settings).toMatchObject({ pricePerKmCents: 100, freeDistanceKm: 10, baseLat: 43.6, baseLng: 1.44 })
  })

  it("colonnes absentes (base ancienne) : valeurs neutres", async () => {
    await pg.exec(`ALTER TABLE settings DROP COLUMN "pricePerKmCents"; ALTER TABLE bookings DROP COLUMN "addressLat"`)
    const d = await loadTodayData(A, opts)
    expect(d.settings.pricePerKmCents).toBe(0)
    expect(d.todayBookings[0].lat).toBeNull()
  })
})
