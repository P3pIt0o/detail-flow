import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L141 — sur une VRAIE base PostgreSQL en mémoire : migration rejouable, appliquer
 * après confirmation, historique, annulation, isolation entre entreprises, droits,
 * médiane régionale anonyme, tables absentes.
 */
const { holder } = vi.hoisted(() => ({ holder: { db: null as unknown, companyId: 1, role: "OWNER", superAdmin: false, flow: true } }))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/admin", () => ({
  ALL_ROLES: ["OWNER", "ADMIN", "EMPLOYEE"],
  requireCompanyMember: async (roles?: string[]) => {
    if (roles && !roles.includes(holder.role)) throw new Error("forbidden")
    return { tenant: { id: holder.companyId, timezone: "Europe/Paris", customSiteKey: null }, role: holder.role, isSuperAdmin: holder.superAdmin }
  },
}))
vi.mock("@/lib/admin/nav", () => ({ showFlow: () => true }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => holder.flow }))
vi.mock("@vercel/blob", () => ({ del: async () => {} }))
vi.mock("@/app/admin/(dashboard)/actions", () => ({ updateBookingStatus: async () => ({ ok: true }) }))
vi.mock("@/lib/invoice/actions", () => ({ addInvoicePayment: vi.fn(), createInvoiceFromBooking: vi.fn(), issueInvoice: vi.fn() }))

import * as schema from "@/lib/db/schema"
import { loadBilans } from "@/lib/flow/bilans/facts"
import { getBilanState, listPriceChanges } from "@/lib/flow/bilans/store"
import { reviewFindings } from "@/lib/flow/bilans/model"
import { loadFacts, recentReviewBookings } from "@/lib/flow/daily/facts"
import { getVisitMinutes } from "@/lib/flow/debrief/store"
import { getFlowDailyPack } from "@/lib/flow/packs"
import {
  applyBilanChangeAction,
  markBilanSeenAction,
  muteBilanAction,
  refuseFindingAction,
  undoBilanChangeAction,
} from "@/app/admin/(dashboard)/flow/bilan-actions"
import { saveDebriefAction } from "@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions"

const A = 1
const B = 2
const NOW = new Date()
const TODAY = NOW.toISOString().slice(0, 10)
const day = (offset: number) => new Date(NOW.getTime() + offset * 86_400_000).toISOString().slice(0, 10)
const sql = (f: string) => readFileSync(join(process.cwd(), f), "utf8")
const MIGRATION = sql("scripts/flow-bilans-migration.sql")
let pg: PGlite

const BASE = `
  CREATE TABLE companies (id serial PRIMARY KEY, name text, "postalCode" text, country text NOT NULL DEFAULT 'FR',
    status text NOT NULL DEFAULT 'ACTIVE', "bookingMode" text NOT NULL DEFAULT 'LIVE');
  CREATE TABLE leads (id serial PRIMARY KEY, "companyId" int NOT NULL);
  CREATE TABLE settings ("companyId" int, "businessName" text, workshop_city text, "depositType" text NOT NULL DEFAULT 'none', "depositValue" int NOT NULL DEFAULT 0);
  CREATE TABLE services (id serial PRIMARY KEY, "companyId" int, name text, description text, image text, visible boolean DEFAULT true,
    "basePriceCents" int NOT NULL DEFAULT 0, "durationMin" int NOT NULL DEFAULT 60);
  CREATE TABLE vehicle_types (id serial PRIMARY KEY, "companyId" int, name text);
  CREATE TABLE service_prices (id serial PRIMARY KEY, "serviceId" int NOT NULL, "vehicleTypeId" int NOT NULL, "priceCents" int NOT NULL, "durationMin" int NOT NULL);
  CREATE TABLE business_hours (id serial PRIMARY KEY, "companyId" int, "dayOfWeek" int, "isOpen" boolean);
  CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" int, "isDemoData" boolean DEFAULT false, "customerName" text,
    "customerEmail" text, "customerPhone" text, date date, status text, "createdAt" timestamp NOT NULL DEFAULT now());
  CREATE TABLE booking_items (id serial PRIMARY KEY, "bookingId" int, "serviceId" int, "serviceName" text, "vehicleTypeId" int, "priceCents" int NOT NULL DEFAULT 0);
  CREATE TABLE booking_item_options (id serial PRIMARY KEY, "bookingItemId" int, "priceCents" int NOT NULL DEFAULT 0, "durationMin" int NOT NULL DEFAULT 0);
  CREATE TABLE payments (id serial PRIMARY KEY, "companyId" int, "bookingId" int, status text, "createdAt" timestamp NOT NULL DEFAULT now());
  CREATE TABLE notification_outbox (id serial PRIMARY KEY, "companyId" int, "bookingId" int, type text,
    recipient text, status text, updated_at timestamptz NOT NULL DEFAULT now());
`

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(BASE)
  await pg.exec(sql("scripts/flow-profiles-migration.sql"))
  await pg.exec(sql("scripts/flow-memoire-migration.sql"))
  await pg.exec(MIGRATION)
  await pg.exec(MIGRATION) // rejouable
  holder.db = drizzle(pg, { schema })
})

/** A : prestation 1 prévue 2 h, 6 visites à 2 h 45 ; 76 € contre 110 € pour la prestation 2. */
async function seed() {
  await pg.exec(`
    DELETE FROM flow_price_changes; DELETE FROM flow_bilan_state; DELETE FROM flow_visit_durations; DELETE FROM flow_debriefs;
    DELETE FROM flow_proposals; DELETE FROM service_prices; DELETE FROM booking_item_options; DELETE FROM booking_items; DELETE FROM bookings;
    DELETE FROM services; DELETE FROM settings; DELETE FROM vehicle_types; DELETE FROM companies;
    INSERT INTO companies (id, name, "postalCode") VALUES (1, 'A', '69003'), (2, 'B', '69007');
    INSERT INTO settings ("companyId", "businessName") VALUES (1, 'Ent A'), (2, 'Ent B');
    INSERT INTO vehicle_types (id, "companyId", name) VALUES (7, 1, 'Citadine');
    INSERT INTO services (id, "companyId", name, "basePriceCents", "durationMin") VALUES
      (1, 1, 'Nettoyage intérieur', 7600, 120), (2, 1, 'Polissage', 22000, 165), (3, 2, 'Lavage B', 5000, 60);
    INSERT INTO service_prices ("serviceId", "vehicleTypeId", "priceCents", "durationMin") VALUES (1, 7, 7000, 120);
  `)
  let id = 100
  for (const [serviceId, minutes] of [[1, 165], [2, 165]]) {
    for (let i = 0; i < 6; i++, id++) {
      await pg.query(`INSERT INTO bookings (id, "companyId", "customerName", "customerEmail", date, status) VALUES ($1, 1, 'C', $2, $3, 'completed')`, [id, `c${id}@ex.fr`, day(-3 - i)])
      await pg.query(`INSERT INTO booking_items ("bookingId", "serviceId", "serviceName", "priceCents") VALUES ($1, $2, 'x', 1)`, [id, serviceId])
      await pg.query(`INSERT INTO flow_visit_durations ("companyId", "bookingId", minutes) VALUES (1, $1, $2)`, [id, minutes])
    }
  }
}

beforeEach(async () => {
  Object.assign(holder, { companyId: A, role: "OWNER", superAdmin: false, flow: true })
  await seed()
})

const load = (cid = A) => loadBilans(cid, { today: TODAY, now: new Date() })
const findingOf = async (kind: string) => (await load()).prices.findings.find((f) => f.kind === kind)!
const service = async (id: number) =>
  (await pg.query<{ price: number; duration: number }>(`SELECT "basePriceCents" AS price, "durationMin" AS duration FROM services WHERE id = $1`, [id])).rows[0]
const tariff = async () =>
  (await pg.query<{ price: number; duration: number }>(`SELECT "priceCents" AS price, "durationMin" AS duration FROM service_prices WHERE "serviceId" = 1`)).rows[0]

describe("L141 — lecture", () => {
  it("L153 : un client sollicité depuis moins de 90 jours n'est plus candidat aux avis ; la demande de B ne compte pas", async () => {
    const asked = (cid: number, email: string, ago: number) =>
      pg.query(`INSERT INTO notification_outbox ("companyId", "bookingId", type, recipient, status, updated_at)
        VALUES ($1, 999, 'review_request', $2, 'sent', now() - $3 * interval '1 day')`, [cid, email, ago])
    await pg.exec(`DELETE FROM notification_outbox`)
    await asked(1, "C100@ex.fr", 10)
    await asked(2, "c106@ex.fr", 10)
    await asked(1, "c101@ex.fr", 120)
    expect((await load()).others.reviews).toEqual(reviewFindings(11))
    expect(await recentReviewBookings(A, TODAY)).toEqual([106])
    await pg.exec(`DELETE FROM notification_outbox`)
  })

  it("constats tirés des visites du tenant ; B n'a rien et le dit", async () => {
    const a = await load()
    expect(a.prices.findings.map((f) => f.key).sort()).toEqual(["duration:1", "rate:1"])
    expect(a.ready).toBe(true)
    const b = await load(B)
    expect(b.prices.findings).toEqual([])
    expect(b.prices.enough).toBe(false)
  })

  it("le tenant B ne lit pas les durées réelles de A, même en visant ses réservations", async () => {
    await pg.exec(`UPDATE flow_visit_durations SET "companyId" = 2`)
    expect((await load()).prices.findings).toEqual([])
    expect(await getVisitMinutes(B, 999)).toBeNull()
    await pg.exec(`UPDATE flow_visit_durations SET "companyId" = 1`)
    expect(await getVisitMinutes(A, 100)).toBe(165)
    expect(await getVisitMinutes(B, 100)).toBeNull()
  })

  it("comparaison régionale : absente sous 5 autres entreprises, puis médiane en tranche, jamais un prix individuel", async () => {
    const prices = [7990, 8730, 9340, 11200, 12450]
    const add = async (i: number) => {
      await pg.query(`INSERT INTO companies (id, name, "postalCode") VALUES ($1, 'Pair secret', '69001')`, [200 + i])
      await pg.query(`INSERT INTO services (id, "companyId", name, "basePriceCents") VALUES ($1, $1, 'Nettoyage intérieur', $2)`, [200 + i, prices[i]])
    }
    for (let i = 0; i < 4; i++) await add(i)
    // B (2) n'a pas de prestation « intérieur » : 4 pairs comparables seulement.
    expect((await load()).prices.findings.some((f) => f.kind === "region")).toBe(false)
    await add(4)
    await pg.exec(`DELETE FROM flow_visit_durations`)
    const a = await load()
    const region = a.prices.findings.find((f) => f.kind === "region")
    expect(region).toMatchObject({ medianCents: 9500, mineCents: 7600, change: null })
    const out = JSON.stringify(a)
    expect(out).not.toContain("Pair secret")
    for (const p of prices) expect(out).not.toContain(String(p))
  })
})

describe("L141 — appliquer et annuler", () => {
  it("sans confirmation : refusé, rien ne change", async () => {
    const f = await findingOf("rate")
    for (const confirmed of [undefined, false, "true"]) {
      const r = await applyBilanChangeAction({ key: f.key, scope: "all", fingerprint: f.fingerprint, confirmed })
      expect(r.ok).toBe(false)
    }
    expect((await service(1)).price).toBe(7600)
    expect(await listPriceChanges(A)).toEqual([])
  })

  it("applique l'écart recalculé par le serveur, garde l'historique, puis « Annuler » restaure", async () => {
    const f = await findingOf("rate")
    const delta = f.change!.delta
    const r = await applyBilanChangeAction({ key: f.key, scope: "all", fingerprint: f.fingerprint, confirmed: true, delta: 999999 } as never)
    expect(r).toMatchObject({ ok: true })
    expect((await service(1)).price).toBe(7600 + delta)
    expect((await tariff()).price).toBe(7000 + delta)
    expect((await service(2)).price).toBe(22000)
    const [change] = await listPriceChanges(A)
    expect(change).toMatchObject({ serviceName: "Nettoyage intérieur", field: "price", before: { base: 7600 }, after: { base: 7600 + delta } })
    expect((await load()).prices.findings.map((x) => x.key)).not.toContain(f.key)
    expect((await getBilanState(A)).answers[f.key]?.answer).toBe("accepted")

    expect(await undoBilanChangeAction(change.id)).toMatchObject({ ok: true })
    expect((await service(1)).price).toBe(7600)
    expect((await tariff()).price).toBe(7000)
    expect((await undoBilanChangeAction(change.id)).ok).toBe(false)
  })

  it("un seul gabarit : la base et la durée des autres restent", async () => {
    const f = await findingOf("duration")
    expect(await applyBilanChangeAction({ key: f.key, scope: 7, fingerprint: f.fingerprint, confirmed: true })).toMatchObject({ ok: true })
    expect((await tariff()).duration).toBe(165)
    expect((await service(1)).duration).toBe(120)
  })

  it("grille modifiée depuis l'affichage, clé ou gabarit inconnus : refus", async () => {
    const f = await findingOf("rate")
    await pg.exec(`UPDATE services SET "basePriceCents" = 8000 WHERE id = 1`)
    expect((await applyBilanChangeAction({ key: f.key, scope: "all", fingerprint: f.fingerprint, confirmed: true })).ok).toBe(false)
    expect((await service(1)).price).toBe(8000)
    const g = await findingOf("rate")
    for (const bad of [{ key: "rate:3" }, { scope: 99 }, { scope: "7" }, { fingerprint: 1 }]) {
      expect((await applyBilanChangeAction({ key: g.key, scope: "all", fingerprint: g.fingerprint, confirmed: true, ...bad } as never)).ok).toBe(false)
    }
    expect(await listPriceChanges(A)).toEqual([])
  })

  it("« Annuler » n'écrase jamais une correction manuelle", async () => {
    const f = await findingOf("rate")
    await applyBilanChangeAction({ key: f.key, scope: "all", fingerprint: f.fingerprint, confirmed: true })
    await pg.exec(`UPDATE service_prices SET "priceCents" = 9999 WHERE "serviceId" = 1`)
    const [change] = await listPriceChanges(A)
    expect((await undoBilanChangeAction(change.id)).ok).toBe(false)
    expect((await tariff()).price).toBe(9999)
    expect((await service(1)).price).toBe(7600 + f.change!.delta)
  })

  it("le tenant B ne modifie ni les prix, ni l'historique, ni l'état des bilans de A", async () => {
    const f = await findingOf("rate")
    holder.companyId = B
    expect((await applyBilanChangeAction({ key: f.key, scope: "all", fingerprint: f.fingerprint, confirmed: true })).ok).toBe(false)
    holder.companyId = A
    await applyBilanChangeAction({ key: f.key, scope: "all", fingerprint: f.fingerprint, confirmed: true })
    const [change] = await listPriceChanges(A)
    holder.companyId = B
    expect((await undoBilanChangeAction(change.id)).ok).toBe(false)
    await muteBilanAction("prices", true)
    await refuseFindingAction("duration:1")
    expect(await listPriceChanges(B)).toEqual([])
    expect((await service(1)).price).toBe(7600 + f.change!.delta)
    const a = await getBilanState(A)
    expect(a.muted).toEqual([])
    expect(a.answers["duration:1"]).toBeUndefined()
  })

  it("droit « flow », rôle et assistance super-admin vérifiés dans chaque action", async () => {
    const f = await findingOf("rate")
    const input = { key: f.key, scope: "all" as const, fingerprint: f.fingerprint, confirmed: true }
    for (const deny of [{ flow: false }, { superAdmin: true }]) {
      Object.assign(holder, deny)
      for (const r of [applyBilanChangeAction(input), undoBilanChangeAction(1), muteBilanAction("prices", true), refuseFindingAction(f.key), markBilanSeenAction("prices")]) {
        expect((await r).ok).toBe(false)
      }
      Object.assign(holder, { flow: true, superAdmin: false })
    }
    holder.role = "STAFF"
    await expect(applyBilanChangeAction(input)).rejects.toThrow()
    expect((await service(1)).price).toBe(7600)
  })

  it("couper un bilan, refuser un constat, valeurs inconnues rejetées", async () => {
    expect(await muteBilanAction("prices", true)).toMatchObject({ ok: true })
    expect((await getBilanState(A)).muted).toEqual(["prices"])
    await muteBilanAction("prices", false)
    expect((await getBilanState(A)).muted).toEqual([])
    await refuseFindingAction("duration:1")
    expect((await load()).prices.findings.map((x) => x.key)).toEqual(["rate:1"])
    expect((await muteBilanAction("autre", true)).ok).toBe(false)
    expect((await muteBilanAction("prices", "oui")).ok).toBe(false)
    expect((await refuseFindingAction("x".repeat(200))).ok).toBe(false)
    expect((await markBilanSeenAction("autre")).ok).toBe(false)
  })
})

describe("L141 — débrief : minutes réelles", () => {
  it("enregistrées pour la réservation du tenant ; hors bornes refusées ; B ne les écrit pas", async () => {
    const input = { duration: "longer", issues: [], note: null }
    expect((await saveDebriefAction(100, { ...input, minutes: 2000 })).ok).toBe(false)
    expect(await saveDebriefAction(100, { ...input, minutes: "180" })).toMatchObject({ ok: true })
    expect(await getVisitMinutes(A, 100)).toBe(180)
    // Champ absent : la valeur reste ; champ vidé : elle est retirée.
    await saveDebriefAction(100, input)
    expect(await getVisitMinutes(A, 100)).toBe(180)
    holder.companyId = B
    expect((await saveDebriefAction(100, { ...input, minutes: 5 })).ok).toBe(false)
    holder.companyId = A
    expect(await getVisitMinutes(A, 100)).toBe(180)
    await saveDebriefAction(100, { ...input, minutes: "" })
    expect(await getVisitMinutes(A, 100)).toBeNull()
  })
})

describe("L141 — point du jour : une fois par mois", () => {
  const due = async () =>
    (await loadFacts(A, { today: TODAY, now: new Date(), profile: null, fallbackName: "A", pack: getFlowDailyPack(), surchargeIssues: ["hair"] })).priceCheckDue

  it("dû tant qu'il n'a été ni proposé ni ouvert depuis 30 jours, et pas coupé", async () => {
    expect(await due()).toBe(true)
    await markBilanSeenAction("prices")
    expect(await due()).toBe(false)
    await pg.exec(`DELETE FROM flow_bilan_state`)
    await pg.query(`INSERT INTO flow_proposals ("companyId", day, point) VALUES (1, $1, $2)`, [day(-10), JSON.stringify({ proposals: [{ topic: "price_check" }] })])
    expect(await due()).toBe(false)
    await pg.query(`UPDATE flow_proposals SET day = $1`, [day(-40)])
    expect(await due()).toBe(true)
    await muteBilanAction("prices", true)
    expect(await due()).toBe(false)
  })
})

describe("L141 — migration absente", () => {
  it("la fenêtre se lit, « Appliquer » est refusé avec un message clair", async () => {
    const f = await findingOf("rate")
    await pg.exec(`DROP TABLE flow_price_changes; DROP TABLE flow_bilan_state; DROP TABLE flow_visit_durations;`)
    try {
      const a = await load()
      expect(a.ready).toBe(false)
      const r = await applyBilanChangeAction({ key: f.key, scope: "all", fingerprint: f.fingerprint, confirmed: true })
      expect(r).toEqual({ ok: false, error: "Cette fonction est en cours d'installation. Réessayez dans quelques minutes." })
      expect((await service(1)).price).toBe(7600)
      expect(await listPriceChanges(A)).toEqual([])
      expect(await getVisitMinutes(A, 100)).toBeNull()
    } finally {
      await pg.exec(MIGRATION)
    }
  })
})
