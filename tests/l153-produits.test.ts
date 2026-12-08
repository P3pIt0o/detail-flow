import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { describe, expect, it, vi } from "vitest"
import { measuredSavingCents } from "@/lib/flow/conso"
import { loadMeasuredSavingCents } from "@/lib/flow/conso-store"

/** L153 — économie de produits MESURÉE : consommation réelle avant et après l'alerte, sinon rien. */
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: {} }))

const buy = (date: string, ml = 5000) => ({ date, ml, priceCents: 4000, containerMl: 5000 })
const jobs = (date: string, n: number) => ({ date, jobs: n })
const purchases = [buy("2026-10-01"), buy("2026-10-11"), buy("2026-11-01"), buy("2026-11-21")]
// Avant : 5000 ml pour 10 prestations (500). Après : 5000 ml pour 20 prestations (250).
const usages = [jobs("2026-10-05", 10), jobs("2026-11-10", 20)]

describe("L153 — économie mesurée", () => {
  it("baisse réelle × prestations après l'alerte × prix d'un bidon, en centimes", () => {
    // 250 ml × 20 = 5000 ml, au prix d'un bidon de 5000 ml.
    expect(measuredSavingCents(purchases, usages, "2026-10-20")).toBe(4000)
  })
  it("plusieurs bidons par achat : le prix reste celui d'UN bidon", () => {
    // Avant 1500 par prestation, après 750 : 750 × 20 = 15 000 ml, soit 3 bidons à 40 €.
    expect(measuredSavingCents(purchases.map((p) => ({ ...p, ml: 15000 })), usages, "2026-10-20")).toBe(12000)
  })
  it("seules les prestations de la période demandée comptent", () => {
    const two = [jobs("2026-10-05", 10), jobs("2026-11-05", 10), jobs("2026-11-15", 10)]
    expect(measuredSavingCents(purchases, two, "2026-10-20", "2026-11-10")).toBe(2000)
    expect(measuredSavingCents(purchases, two, "2026-10-20", "2026-12-01")).toBeNull()
  })
  it("moins de 2 achats d'un côté : rien", () => {
    expect(measuredSavingCents(purchases.slice(1), usages, "2026-10-20")).toBeNull()
    expect(measuredSavingCents(purchases.slice(0, 3), usages, "2026-10-20")).toBeNull()
  })
  it("moins de 5 prestations ou aucune baisse : rien", () => {
    expect(measuredSavingCents(purchases, [jobs("2026-10-05", 10), jobs("2026-11-10", 4)], "2026-10-20")).toBeNull()
    expect(measuredSavingCents(purchases, [jobs("2026-10-05", 20), jobs("2026-11-10", 20)], "2026-10-20")).toBeNull()
  })
})

describe("L153 — économie lue en base", () => {
  it("par entreprise, plusieurs bidons, 30 derniers jours seulement ; B ne voit rien de A", async () => {
    const pg = new PGlite()
    await pg.exec(`
      CREATE TABLE products (id serial PRIMARY KEY, "companyId" int, name text, "priceCents" int, "purchaseDate" date, quantity int, note text,
        "createdAt" timestamp DEFAULT now(), "containerMl" int, "isConcentrate" boolean DEFAULT false, "dilutionParts" int, "usagePerJobMl" int,
        "stockMl" double precision, "alertJobs" int DEFAULT 10, "serviceIds" jsonb, "jobsSincePurchase" int DEFAULT 0);
      CREATE TABLE flow_product_usages (id serial PRIMARY KEY, "companyId" int, "productId" int, "bookingId" int, jobs int, "usedMl" double precision DEFAULT 0, "createdAt" timestamp);
      CREATE TABLE flow_product_alerts (id serial PRIMARY KEY, "companyId" int, "productKey" text, kind text, period text, message text, "createdAt" timestamp);
      INSERT INTO products ("companyId", name, "priceCents", "purchaseDate", quantity, "containerMl") VALUES
        (1, 'Shampoing', 4000, '2026-10-01', 3, 5000), (1, 'Shampoing', 4000, '2026-10-11', 3, 5000),
        (1, 'Shampoing', 4000, '2026-11-01', 3, 5000), (1, 'Shampoing', 4000, '2026-11-21', 3, 5000);
      INSERT INTO flow_product_usages ("companyId", "productId", "bookingId", jobs, "createdAt") VALUES
        (1, 1, 1, 10, '2026-10-05'), (1, 3, 2, 20, '2026-11-10');
      INSERT INTO flow_product_alerts ("companyId", "productKey", kind, period, message, "createdAt") VALUES
        (1, 'shampoing', 'saving', '2026-10', 'm', '2026-10-20');
    `)
    const exec = drizzle(pg) as never
    expect(await loadMeasuredSavingCents(1, new Date("2026-11-07T10:00:00Z"), exec)).toBe(12000)
    expect(await loadMeasuredSavingCents(1, new Date("2026-11-15T10:00:00Z"), exec)).toBe(0)
    expect(await loadMeasuredSavingCents(2, new Date("2026-11-07T10:00:00Z"), exec)).toBe(0)
    await pg.close()
  })
})
