import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import * as schema from "@/lib/db/schema"

const h = vi.hoisted(() => ({
  db: null as unknown,
  tenantId: 0,
  features: true,
}))

vi.mock("@/lib/db", () => ({
  get db() {
    return h.db
  },
}))
vi.mock("@/lib/admin", () => ({ requireCompanyMember: async () => ({ tenant: { id: h.tenantId } }) }))
vi.mock("@/lib/licensing/enforce", () => ({
  canUseFeature: async (_id: number, key: string) => (key === "expense_management" ? h.features : true),
  FEATURE_LOCKED_MESSAGE: "Fonctionnalité non incluse.",
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

import { rebuyProductAction, saveTrackedProductAction } from "@/app/admin/(dashboard)/produits/flow-actions"
import { consumeForCompletedBooking, listTrackedProducts, loadDayBrief, reserveRouteCall } from "@/lib/flow/store"

const migration = readFileSync(join(process.cwd(), "scripts/flow-produits-migration.sql"), "utf8")
let pg: PGlite
let A: number
let B: number
let serviceA: number
let serviceB: number

const rows = async (q: string) => (await pg.query(q)).rows as Record<string, unknown>[]
const as = (id: number) => {
  h.tenantId = id
}

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text);
    CREATE TABLE products (id serial PRIMARY KEY, "companyId" integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name text NOT NULL, "priceCents" integer NOT NULL DEFAULT 0, "purchaseDate" date NOT NULL,
      quantity integer NOT NULL DEFAULT 1, note text, "createdAt" timestamp NOT NULL DEFAULT now());
    CREATE TABLE services (id serial PRIMARY KEY, "companyId" integer NOT NULL, name text NOT NULL DEFAULT 's');
    CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" integer NOT NULL, status text NOT NULL,
      "isDemoData" boolean NOT NULL DEFAULT false, date date NOT NULL DEFAULT '2026-12-01',
      "customerName" text NOT NULL DEFAULT 'Client', "startTime" text NOT NULL DEFAULT '09:00', "addressLat" numeric, "addressLng" numeric);
    CREATE TABLE settings (id serial PRIMARY KEY, "companyId" integer NOT NULL, "businessLat" numeric, "businessLng" numeric);
    INSERT INTO settings ("companyId", "businessLat", "businessLng") VALUES (1, 48.85, 2.3);
    CREATE TABLE booking_items (id serial PRIMARY KEY, "bookingId" integer NOT NULL, "serviceId" integer);
    INSERT INTO companies (name) VALUES ('A'), ('B');
    INSERT INTO services ("companyId") VALUES (1), (2);
    INSERT INTO products ("companyId", name, "priceCents", "purchaseDate", quantity, note)
      VALUES (1, 'Microfibres', 1200, '2026-10-01', 3, 'lot de 10');
  `)
  A = 1
  B = 2
  serviceA = 1
  serviceB = 2
  h.db = drizzle(pg, { schema })
})

beforeEach(() => {
  h.features = true
})

const shampoo = {
  name: "Shampooing",
  priceCents: 2500,
  purchaseDate: "2026-11-20",
  quantity: 1,
  containerMl: 5000,
  isConcentrate: true,
  dilutionParts: 10,
  usagePerJobMl: 1100,
  alertJobs: 10,
}

describe("L131 — migration", () => {
  it("rejouée deux fois sans erreur ; achats existants inchangés", async () => {
    const before = await rows(`SELECT id, "companyId", name, "priceCents", "purchaseDate", quantity, note FROM products`)
    await pg.exec(migration)
    await pg.exec(migration)
    const after = await rows(`SELECT id, "companyId", name, "priceCents", "purchaseDate", quantity, note, "containerMl", "jobsSincePurchase", "alertJobs" FROM products`)
    expect(after.map(({ containerMl, jobsSincePurchase, alertJobs, ...r }) => r)).toEqual(before)
    expect(after[0]).toMatchObject({ containerMl: null, jobsSincePurchase: 0, alertJobs: 10 })
    expect(migration.replace(/--.*$/gm, "")).not.toMatch(/\bDROP\b|\bRENAME\b|ALTER COLUMN/i)
  })
})

describe("L131 — suivi produits et tenants", () => {
  let productA: number

  it("sans expense_management : rien n'est écrit", async () => {
    h.features = false
    as(A)
    const r = await saveTrackedProductAction({ ...shampoo, serviceIds: [] })
    expect(r.ok).toBe(false)
    expect(await rows(`SELECT id FROM products WHERE name = 'Shampooing'`)).toHaveLength(0)
  })

  it("création : stock = bidons achetés ; service d'un autre tenant écarté", async () => {
    as(A)
    const r = await saveTrackedProductAction({ ...shampoo, serviceIds: [serviceA, serviceB] })
    expect(r.ok).toBe(true)
    const list = await listTrackedProducts(A)
    expect(list).toHaveLength(1)
    productA = list[0].id
    expect(list[0]).toMatchObject({ stockMl: 5000, serviceIds: [serviceA], remainingJobs: 50, costPerJobCents: 50 })
  })

  it("date d'achat impossible refusée ; prix plafonné ; seuil conservé à la modification", async () => {
    as(A)
    const bad = await saveTrackedProductAction({ ...shampoo, name: "Cire", purchaseDate: "2026-13-45", serviceIds: [] })
    expect(bad.ok).toBe(false)
    expect((await rebuyProductAction({ productId: productA, priceCents: 1, purchaseDate: "2026-02-30", quantity: 1, finished: false })).ok).toBe(false)
    await saveTrackedProductAction({ ...shampoo, name: "Cire", priceCents: 9e12, serviceIds: [] })
    const [cire] = await rows(`SELECT id, "priceCents" FROM products WHERE name = 'Cire'`)
    expect(cire.priceCents).toBe(10_000_000)
    await saveTrackedProductAction({ ...shampoo, id: Number(cire.id), name: "Cire", alertJobs: 4, serviceIds: [] })
    const [after] = await rows(`SELECT "alertJobs" FROM products WHERE id = ${cire.id}`)
    expect(after.alertJobs).toBe(4)
    await pg.exec(`DELETE FROM products WHERE id = ${cire.id}`)
  })

  it("le tenant B ne voit ni ne modifie le produit de A", async () => {
    as(B)
    expect(await listTrackedProducts(B)).toEqual([])
    const upd = await saveTrackedProductAction({ ...shampoo, id: productA, usagePerJobMl: 1, serviceIds: [] })
    expect(upd.ok).toBe(false)
    const rebuy = await rebuyProductAction({ productId: productA, priceCents: 1, purchaseDate: "2026-11-25", quantity: 1, finished: true })
    expect(rebuy.ok).toBe(false)
    const [p] = await rows(`SELECT "usagePerJobMl", "containerMl" FROM products WHERE id = ${productA}`)
    expect(p).toEqual({ usagePerJobMl: 1100, containerMl: 5000 })
    expect(await rows(`SELECT id FROM products WHERE "companyId" = ${B}`)).toHaveLength(0)
  })

  it("décompte à la prestation terminée, une seule fois par réservation", async () => {
    await pg.exec(`INSERT INTO bookings ("companyId", status) VALUES (${A}, 'completed')`)
    const [{ id: bookingId }] = await rows(`SELECT max(id) AS id FROM bookings`)
    await pg.exec(`INSERT INTO booking_items ("bookingId", "serviceId") VALUES (${bookingId}, ${serviceA}), (${bookingId}, ${serviceA}), (${bookingId}, 999)`)
    await consumeForCompletedBooking(A, Number(bookingId))
    await consumeForCompletedBooking(A, Number(bookingId))
    const [p] = await listTrackedProducts(A)
    // 2 véhicules avec la prestation liée × 100 ml pur
    expect(p).toMatchObject({ stockMl: 4800, jobsSincePurchase: 2, remainingJobs: 48 })
    expect(await rows(`SELECT id FROM flow_product_usages`)).toHaveLength(1)
  })

  it("le tenant B ne décompte pas une réservation de A ; démo et non terminée ignorées", async () => {
    await pg.exec(`INSERT INTO bookings ("companyId", status) VALUES (${A}, 'completed'), (${A}, 'confirmed')`)
    await pg.exec(`INSERT INTO bookings ("companyId", status, "isDemoData") VALUES (${A}, 'completed', true)`)
    const ids = (await rows(`SELECT id FROM bookings ORDER BY id DESC LIMIT 3`)).map((r) => Number(r.id))
    for (const id of ids) await pg.exec(`INSERT INTO booking_items ("bookingId", "serviceId") VALUES (${id}, ${serviceA})`)
    const [demo, confirmed, completed] = ids
    await consumeForCompletedBooking(B, completed)
    await consumeForCompletedBooking(A, confirmed)
    await consumeForCompletedBooking(A, demo)
    expect((await listTrackedProducts(A))[0].stockMl).toBe(4800)
  })

  it("sans expense_management : aucun décompte", async () => {
    h.features = false
    await pg.exec(`INSERT INTO bookings ("companyId", status) VALUES (${A}, 'completed')`)
    const [{ id }] = await rows(`SELECT max(id) AS id FROM bookings`)
    await pg.exec(`INSERT INTO booking_items ("bookingId", "serviceId") VALUES (${id}, ${serviceA})`)
    await consumeForCompletedBooking(A, Number(id))
    h.features = true
    expect((await listTrackedProducts(A))[0].stockMl).toBe(4800)
  })

  it("stock jamais négatif", async () => {
    await pg.exec(`UPDATE products SET "stockMl" = 50 WHERE id = ${productA}`)
    await pg.exec(`INSERT INTO bookings ("companyId", status) VALUES (${A}, 'completed')`)
    const [{ id }] = await rows(`SELECT max(id) AS id FROM bookings`)
    await pg.exec(`INSERT INTO booking_items ("bookingId", "serviceId") VALUES (${id}, ${serviceA})`)
    await consumeForCompletedBooking(A, Number(id))
    expect((await listTrackedProducts(A))[0].stockMl).toBe(0)
    await pg.exec(`UPDATE products SET "stockMl" = 4000, "jobsSincePurchase" = 3 WHERE id = ${productA}`)
  })

  it("rachat : nouvelle ligne d'achat, suivi reporté, ancienne arrêtée ; moins de 5 prestations → quantité inchangée", async () => {
    as(A)
    const r = await rebuyProductAction({ productId: productA, priceCents: 2600, purchaseDate: "2026-11-28", quantity: 2, finished: true })
    expect(r.ok).toBe(true)
    const list = await listTrackedProducts(A)
    expect(list).toHaveLength(1)
    expect(list[0].id).not.toBe(productA)
    // Bidon précédent fini : stock = 2 bidons neufs.
    expect(list[0]).toMatchObject({ stockMl: 10000, usagePerJobMl: 1100, jobsSincePurchase: 0, priceCents: 2600, quantity: 2 })
    const [old] = await rows(`SELECT "containerMl", "priceCents" FROM products WHERE id = ${productA}`)
    expect(old).toEqual({ containerMl: null, priceCents: 2500 })
    productA = list[0].id
  })

  it("rachat : bidon fini avec au moins 5 prestations → quantité réajustée ; « Non » garde le reste", async () => {
    await pg.exec(`UPDATE products SET "stockMl" = 1000, "jobsSincePurchase" = 20, quantity = 1 WHERE id = ${productA}`)
    as(A)
    await rebuyProductAction({ productId: productA, priceCents: 2600, purchaseDate: "2026-11-29", quantity: 1, finished: true })
    let [p] = await listTrackedProducts(A)
    expect(p).toMatchObject({ usagePerJobMl: 1650, stockMl: 5000 })
    await pg.exec(`UPDATE products SET "stockMl" = 700 WHERE id = ${p.id}`)
    await rebuyProductAction({ productId: p.id, priceCents: 2600, purchaseDate: "2026-11-29", quantity: 1, finished: false })
    ;[p] = await listTrackedProducts(A)
    expect(p).toMatchObject({ usagePerJobMl: 1650, stockMl: 5700 })
  })
})

describe("L131 — quota d'itinéraire", () => {
  it("atomique : une seule place par jour et par entreprise", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => reserveRouteCall(A, "2026-12-01", 1)))
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await reserveRouteCall(B, "2026-12-01", 1)).toBe(true)
    expect(await reserveRouteCall(A, "2026-12-02", 1)).toBe(true)
    expect(await reserveRouteCall(A, "2026-12-03", 0)).toBe(false)
    const [r] = await rows(`SELECT calls FROM flow_route_days WHERE "companyId" = ${A} AND day = '2026-12-01'`)
    expect(r.calls).toBe(1)
  })
})

describe("L131 — point du jour", () => {
  const day = "2026-12-05"
  const google = vi.fn(async (url: string) => {
    const n = (new URL(url).searchParams.get("waypoints") ?? "").split("|").length - 1
    return new Response(
      JSON.stringify({
        status: "OK",
        routes: [
          {
            waypoint_order: Array.from({ length: n }, (_, i) => n - 1 - i),
            legs: Array.from({ length: n + 1 }, () => ({ duration: { value: 600 } })),
          },
        ],
      }),
    )
  })
  const insert = (rows: string) =>
    pg.exec(`INSERT INTO bookings ("companyId", status, date, "customerName", "startTime", "addressLat", "addressLng") VALUES ${rows}`)

  it("tournée Google une fois, gardée pour la journée ; rendez-vous modifiés → repli local", async () => {
    vi.stubEnv("GOOGLE_MAPS_API_KEY", "test")
    vi.stubEnv("FLOW_ROUTES_MAX_PER_DAY", "1")
    await insert(`(${A}, 'confirmed', '${day}', 'Karim', '09:00', 48.85, 2.4),
      (${A}, 'pending_deposit', '${day}', 'Julie', '14:00', 48.85, 2.35),
      (${A}, 'cancelled', '${day}', 'Annulé', '10:00', 48.85, 2.5),
      (${B}, 'confirmed', '${day}', 'Autre', '11:00', 48.85, 2.45)`)
    const o = { day, companyCreatedAt: null, canProducts: true, fetchImpl: google }
    const first = await loadDayBrief(A, o)
    expect(first.tour).toMatchObject({ approximate: false, minutes: 30, differsFromSchedule: true })
    expect(first.tour?.stops.map((s) => s.name)).toEqual(["Julie", "Karim"])
    expect(first.tour?.url).toContain("waypoints=48.85%2C2.35%7C48.85%2C2.4")
    expect(await loadDayBrief(A, o)).toEqual(first)
    expect(google).toHaveBeenCalledTimes(1)

    await insert(`(${A}, 'confirmed', '${day}', 'Léa', '16:00', 48.85, 2.32)`)
    const changed = await loadDayBrief(A, o)
    expect(changed.tour?.approximate).toBe(true)
    expect(changed.tour?.stops).toHaveLength(3)
    expect(google).toHaveBeenCalledTimes(1)
    vi.unstubAllEnvs()
  })

  it("réservations de démonstration exclues de la tournée", async () => {
    const d2 = "2026-12-06"
    await pg.exec(`INSERT INTO bookings ("companyId", status, date, "customerName", "startTime", "addressLat", "addressLng", "isDemoData") VALUES
      (${A}, 'confirmed', '${d2}', 'Vrai', '09:00', 48.85, 2.4, false),
      (${A}, 'confirmed', '${d2}', 'Démo', '10:00', 48.85, 2.35, true)`)
    expect((await loadDayBrief(A, { day: d2, companyCreatedAt: null, canProducts: true })).tour).toBeNull()
  })

  it("le tenant B ne voit pas la tournée de A", async () => {
    expect((await loadDayBrief(B, { day, companyCreatedAt: null, canProducts: true })).tour).toBeNull()
  })

  it("alerte produits sous le seuil ; invitation la première semaine sans produit suivi", async () => {
    const now = new Date("2026-12-05T08:00:00Z")
    await pg.exec(`UPDATE products SET "stockMl" = 500 WHERE "companyId" = ${A} AND "containerMl" IS NOT NULL`)
    const a = await loadDayBrief(A, { day, companyCreatedAt: new Date("2026-12-01"), canProducts: true, now })
    expect(a.lowProducts).toEqual([{ name: "Shampooing", remainingJobs: 3 }])
    expect(a.invite).toBe(false)
    const b = await loadDayBrief(B, { day, companyCreatedAt: new Date("2026-12-01"), canProducts: true, now })
    expect(b).toMatchObject({ lowProducts: [], invite: true })
    expect((await loadDayBrief(B, { day, companyCreatedAt: new Date("2026-11-20"), canProducts: true, now })).invite).toBe(false)
    expect((await loadDayBrief(A, { day, companyCreatedAt: null, canProducts: false, now })).lowProducts).toEqual([])
  })
})
