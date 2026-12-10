import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import * as schema from "@/lib/db/schema"

const h = vi.hoisted(() => ({ db: null as unknown, tenantId: 0, features: true }))

vi.mock("@/lib/db", () => ({
  get db() {
    return h.db
  },
}))
vi.mock("@/lib/admin", () => ({ requireCompanyMember: async () => ({ tenant: { id: h.tenantId, customSiteKey: null } }) }))
vi.mock("@/lib/licensing/enforce", () => ({
  canUseFeature: async (_id: number, key: string) => (key === "expense_management" ? h.features : true),
  FEATURE_LOCKED_MESSAGE: "Fonctionnalité non incluse.",
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/notifications/settings-store", () => ({ getLotDSettings: async () => ({}) }))
vi.mock("@/app/admin/(dashboard)/parametres/notifications-actions", () => ({ saveReviewRequestAction: async () => ({ ok: true }) }))
vi.mock("@/lib/flow/agent/settings-store", () => ({ agentSchemaReady: async () => true, saveKnob: async () => ({ ok: true }), setPaused: async () => ({ ok: true }) }))
vi.mock("@/lib/flow/agent/apply-mode", () => ({ applyMode: async () => ({ ok: true }) }))

import { rebuyProductAction, saveProductConsoAction } from "@/app/admin/(dashboard)/produits/flow-actions"
import { setProductTrackingAction } from "@/app/admin/(dashboard)/flow/reglages/actions"
import { getConsoFields, getRealConso, isConsoEnabled, refreshProductAlerts } from "@/lib/flow/conso-store"
import { loadDayBrief } from "@/lib/flow/store"

const read = (f: string) => readFileSync(join(process.cwd(), "scripts", f), "utf8")
let pg: PGlite
const A = 1
const B = 2
const now = new Date("2026-12-02T10:00:00Z")
const EMOJI = /\p{Extended_Pictographic}/u

const rows = async (q: string) => (await pg.query(q)).rows as Record<string, unknown>[]
const as = (id: number) => {
  h.tenantId = id
}
const alertsOf = (c: number, kind?: string) => rows(`SELECT kind, period, message FROM flow_product_alerts WHERE "companyId" = ${c}${kind ? ` AND kind = '${kind}'` : ""} ORDER BY id`)

async function product(c: number, o: { name: string; date: string; price?: number; tracked?: boolean; stock?: number }) {
  const [r] = await rows(`INSERT INTO products ("companyId", name, "priceCents", "purchaseDate", quantity, "containerMl", "isConcentrate", "usagePerJobMl", "stockMl", "alertJobs")
    VALUES (${c}, '${o.name}', ${o.price ?? 4000}, '${o.date}', 1, ${o.tracked === false ? "NULL" : 5000}, false, 500, ${o.stock ?? 4000}, 10) RETURNING id`)
  return Number(r.id)
}
async function usages(c: number, productId: number, count: number, from = 13) {
  for (let i = 0; i < count; i++) {
    await pg.exec(`INSERT INTO flow_product_usages ("companyId", "productId", "bookingId", jobs, "usedMl", "createdAt")
      VALUES (${c}, ${productId}, ${productId * 1000 + from + i}, 1, 500, '2026-11-${from + i}T09:00:00Z')`)
  }
}

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text);
    CREATE TABLE products (id serial PRIMARY KEY, "companyId" integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name text NOT NULL, "priceCents" integer NOT NULL DEFAULT 0, "purchaseDate" date NOT NULL,
      quantity integer NOT NULL DEFAULT 1, note text, "createdAt" timestamp NOT NULL DEFAULT now());
    CREATE TABLE services (id serial PRIMARY KEY, "companyId" integer NOT NULL);
    CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" integer NOT NULL, status text NOT NULL,
      "isDemoData" boolean NOT NULL DEFAULT false, date date NOT NULL DEFAULT '2026-12-01',
      "customerName" text NOT NULL DEFAULT 'Client', "startTime" text NOT NULL DEFAULT '09:00', "addressLat" numeric, "addressLng" numeric);
    CREATE TABLE settings (id serial PRIMARY KEY, "companyId" integer NOT NULL, "businessLat" numeric, "businessLng" numeric);
    CREATE TABLE booking_items (id serial PRIMARY KEY, "bookingId" integer NOT NULL, "serviceId" integer);
    INSERT INTO companies (name) VALUES ('A'), ('B');
  `)
  await pg.exec(read("flow-produits-migration.sql"))
  h.db = drizzle(pg, { schema })
})

beforeEach(() => {
  h.features = true
  as(A)
})

describe("L142 — migration", () => {
  it("rejouée deux fois sans erreur, additive, produits existants inchangés", async () => {
    const id = await product(A, { name: "Existant", date: "2026-10-01", stock: 90000 })
    const before = await rows(`SELECT id, name, "priceCents" FROM products WHERE id = ${id}`)
    const sql = read("flow-produits-conso-migration.sql")
    await pg.exec(sql)
    await pg.exec(sql)
    expect(await rows(`SELECT id, name, "priceCents" FROM products WHERE id = ${id}`)).toEqual(before)
    expect((await rows(`SELECT "dilutionFabricant", "doseConseilleeMl", "bankId" FROM products WHERE id = ${id}`))[0]).toEqual({ dilutionFabricant: null, doseConseilleeMl: null, bankId: null })
    expect(sql.replace(/--.*$/gm, "")).not.toMatch(/\bDROP\b|\bRENAME\b|ALTER COLUMN/i)
  })
})

describe("L142 — alertes", () => {
  let old: number
  let cur: number

  it("pas de calcul sous 2 achats ni sous 5 prestations", async () => {
    old = await product(A, { name: "Nettoyant", date: "2026-11-12", tracked: false })
    cur = await product(A, { name: "Nettoyant", date: "2026-11-28", stock: 9000 })
    await pg.exec(`UPDATE products SET "doseConseilleeMl" = 380 WHERE id = ${cur}`)
    await usages(A, old, 4)
    expect((await refreshProductAlerts(A, now))?.alerts).toEqual([])
    const solo = await product(B, { name: "Seul", date: "2026-11-20", stock: 9000 })
    await pg.exec(`UPDATE products SET "doseConseilleeMl" = 10 WHERE id = ${solo}`)
    await usages(B, solo, 8)
    expect((await refreshProductAlerts(B, now))?.alerts).toEqual([])
  })

  it("25 % pile : rien ; au-dessus : une alerte avec écart et économie en euros", async () => {
    await usages(A, old, 6, 17) // 10 prestations : réel = 5000 / 10 = 500 ml par prestation
    await pg.exec(`UPDATE products SET "doseConseilleeMl" = 400 WHERE id = ${cur}`) // 500 = 400 + 25 %
    expect((await refreshProductAlerts(A, now))?.alerts).toEqual([])
    await pg.exec(`UPDATE products SET "doseConseilleeMl" = 380 WHERE id = ${cur}`) // +31,6 %
    const r = await refreshProductAlerts(A, now)
    expect(r?.alerts).toHaveLength(1)
    // 120 ml en trop × 10 prestations × 30/21 × 40 € / 5 L = 14 € par mois
    expect(r?.alerts[0].message).toMatch(/32 % au-dessus de la dose conseillée/)
    expect(r?.alerts[0].message).toContain("14 €")
    expect(EMOJI.test(r!.alerts[0].message)).toBe(false)
  })

  it("une alerte par produit et par mois ; une nouvelle au mois suivant", async () => {
    await refreshProductAlerts(A, now)
    await refreshProductAlerts(A, new Date("2026-12-20T10:00:00Z"))
    expect((await alertsOf(A, "saving")).map((a) => a.period)).toEqual(["2026-12"])
  })

  it("rupture annoncée une seule fois par cycle d'achat", async () => {
    await pg.exec(`UPDATE products SET "stockMl" = 4000 WHERE id = ${cur}`) // 8 prestations < seuil de 10
    const low = await product(A, { name: "Cire", date: "2026-12-01", stock: 2000 }) // 4 prestations
    await refreshProductAlerts(A, now)
    await refreshProductAlerts(A, now)
    const stock = await alertsOf(A, "stock")
    expect(stock).toHaveLength(2) // Nettoyant (8 prestations) et Cire
    expect(stock.map((s) => s.period).sort()).toEqual([String(cur), String(low)].sort())
    expect(String(stock.find((s) => s.period === String(low))?.message)).toContain("environ 4 prestations")
    const next = await product(A, { name: "Cire", date: "2026-12-02", stock: 1000 }) // nouveau cycle
    await pg.exec(`UPDATE products SET "containerMl" = NULL WHERE id = ${low}`)
    await refreshProductAlerts(A, now)
    expect((await alertsOf(A, "stock")).map((s) => s.period)).toContain(String(next))
  })

  it("point du jour : alertes visibles 3 jours, la rupture remplace l'ancienne liste", async () => {
    const brief = await loadDayBrief(A, { day: "2026-12-02", companyCreatedAt: null, canProducts: true, now })
    expect(brief.alerts?.length).toBeGreaterThan(0)
    expect(brief.lowProducts).toEqual([])
    const later = await loadDayBrief(A, { day: "2026-12-07", companyCreatedAt: null, canProducts: true, now: new Date("2026-12-07T10:00:00Z") })
    expect(later.alerts?.some((a) => a.kind === "saving")).toBe(false)
    expect(later.lowProducts).toEqual([]) // rupture déjà annoncée pour ce cycle : pas de rappel L131 quotidien
  })

  it("suivi désactivé : plus aucune alerte produit dans le point du jour (rappel L131 compris)", async () => {
    await setProductTrackingAction(false)
    const brief = await loadDayBrief(A, { day: "2026-12-02", companyCreatedAt: null, canProducts: true, now })
    expect(brief.alerts).toEqual([])
    expect(brief.lowProducts).toEqual([])
    await setProductTrackingAction(true)
  })

  it("désactivation : plus d'alerte ni de calcul, réglage réservé aux droits du produit", async () => {
    expect(await isConsoEnabled(A)).toBe(true)
    h.features = false
    expect((await setProductTrackingAction(false)).ok).toBe(false)
    expect(await isConsoEnabled(A)).toBe(true)
    h.features = true
    expect((await setProductTrackingAction("non")).ok).toBe(false)
    expect((await setProductTrackingAction(false)).ok).toBe(true)
    expect(await isConsoEnabled(A)).toBe(false)
    const before = (await alertsOf(A)).length
    await product(A, { name: "Lustrant", date: "2026-12-02", stock: 100 })
    expect((await refreshProductAlerts(A, new Date("2027-01-15T10:00:00Z")))?.alerts).toEqual([])
    expect((await alertsOf(A)).length).toBe(before)
    expect(await isConsoEnabled(B)).toBe(true) // l'autre tenant n'est pas touché
    await setProductTrackingAction(true)
    expect(await isConsoEnabled(A)).toBe(true)
  })
})

describe("L142 — fiche produit et tenants", () => {
  it("sans expense_management : rien n'est écrit", async () => {
    h.features = false
    const [p] = await rows(`SELECT id FROM products WHERE name = 'Nettoyant' AND "containerMl" IS NOT NULL`)
    expect((await saveProductConsoAction({ productId: Number(p.id), dilutionFabricant: "1:99", doseConseilleeMl: 1 })).ok).toBe(false)
    expect((await rows(`SELECT "dilutionFabricant" FROM products WHERE id = ${p.id}`))[0].dilutionFabricant).toBeNull()
  })

  it("dilution saisie enregistrée ; produit inconnu de la banque : champ à compléter (rien d'inventé)", async () => {
    const [p] = await rows(`SELECT id FROM products WHERE name = 'Nettoyant' AND "containerMl" IS NOT NULL`)
    expect((await saveProductConsoAction({ productId: Number(p.id), dilutionFabricant: " 1:10 ", doseConseilleeMl: 380 })).ok).toBe(true)
    expect((await getConsoFields(A)).get(Number(p.id))).toMatchObject({ dilutionFabricant: "1:10", doseConseilleeMl: 380, bankId: null })
    await saveProductConsoAction({ productId: Number(p.id), dilutionFabricant: "", doseConseilleeMl: -5 })
    expect((await getConsoFields(A)).get(Number(p.id))).toMatchObject({ dilutionFabricant: null, doseConseilleeMl: null })
    await saveProductConsoAction({ productId: Number(p.id), dilutionFabricant: "1:10", doseConseilleeMl: 380 })
  })

  it("le rachat reprend la fiche de l'ancienne ligne", async () => {
    const [p] = await rows(`SELECT id FROM products WHERE name = 'Nettoyant' AND "containerMl" IS NOT NULL`)
    const r = await rebuyProductAction({ productId: Number(p.id), priceCents: 4100, purchaseDate: "2026-12-02", quantity: 1, finished: false })
    expect(r.ok).toBe(true)
    const [fresh] = await rows(`SELECT id, "dilutionFabricant", "doseConseilleeMl" FROM products WHERE name = 'Nettoyant' AND "containerMl" IS NOT NULL`)
    expect(Number(fresh.id)).not.toBe(Number(p.id))
    expect(fresh).toMatchObject({ dilutionFabricant: "1:10", doseConseilleeMl: 380 })
  })

  it("le tenant B ne voit ni ne modifie rien du tenant A", async () => {
    const [p] = await rows(`SELECT id FROM products WHERE name = 'Nettoyant' AND "containerMl" IS NOT NULL`)
    as(B)
    expect((await saveProductConsoAction({ productId: Number(p.id), dilutionFabricant: "1:1", doseConseilleeMl: 1 })).ok).toBe(false)
    expect((await getConsoFields(B)).has(Number(p.id))).toBe(false)
    expect((await rows(`SELECT "dilutionFabricant" FROM products WHERE id = ${p.id}`))[0].dilutionFabricant).toBe("1:10")
    const seen = await refreshProductAlerts(B, now)
    expect(seen?.alerts.every((a) => !a.message.toLowerCase().includes("nettoyant"))).toBe(true)
    expect(await alertsOf(B)).toEqual([])
    await setProductTrackingAction(false)
    expect(await isConsoEnabled(A)).toBe(true)
  })
})

describe("L142 — contenances différentes entre deux achats", () => {
  it("chaque achat compte avec sa propre contenance (1 L puis 5 L : 1000 ml / 10 prestations)", async () => {
    as(B)
    const first = await product(B, { name: "Mixte", date: "2026-11-12", stock: 0 })
    await pg.exec(`UPDATE products SET "containerMl" = 1000 WHERE id = ${first}`)
    const second = await product(B, { name: "Mixte", date: "2026-11-28", stock: 5000 })
    await usages(B, first, 10)
    expect((await getRealConso(B, now)).get(second)).toBe(100)
  })
})
