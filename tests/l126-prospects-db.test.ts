import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { sql } from "drizzle-orm"

/**
 * L126 — prospection Flow sur une VRAIE base PostgreSQL en mémoire (vraies
 * migrations L125 + L126). Google simulé par un fetch global : aucun appel réseau.
 */
const h = vi.hoisted(() => ({ db: null as unknown, companyId: 1, flow: true }))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return h.db
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({
    user: { id: "u1", email: "x", name: "Léo Martin" },
    tenant: { id: h.companyId, timezone: "Europe/Paris", name: `Ent ${h.companyId}`, customSiteKey: null },
    role: "MEMBER",
    isSuperAdmin: false,
  }),
}))
vi.mock("@/lib/licensing/enforce", () => ({
  canUseFeature: async (_id: number, key: string) => (key === "flow" ? h.flow : true),
}))

import * as schema from "@/lib/db/schema"
import { markProspectAction, searchProspectsAction } from "@/app/admin/(dashboard)/flow/prospects/actions"
import {
  listFlowProspects,
  loadProspectSetup,
  prospectCounts,
  prospectsReady,
  remainingSearches,
  reserveProspectSearch,
} from "@/lib/flow/prospects-store"
import { prospectDaysSql, prospectFollowupsSql } from "@/lib/flow/query"

const A = 1
const B = 2
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
const L125 = read("scripts/flow-profiles-migration.sql")
const L126 = read("scripts/flow-prospects-migration.sql")
let pg: PGlite

const body = (n: number, prefix = "p") => ({
  places: Array.from({ length: n }, (_, i) => ({
    id: `${prefix}${i}_abcdefghijkl`,
    displayName: { text: `Entreprise ${prefix}${i}` },
    formattedAddress: `${i} rue Haute, 31700 Blagnac, France`,
    location: { latitude: 43.6 + 0.01 * i, longitude: 1.44 },
    nationalPhoneNumber: `05 61 00 ${prefix === "p" ? "00" : "11"} ${String(i).padStart(2, "0")}`,
    websiteUri: `https://site${i}.fr`,
  })),
})
const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body(3)), { status: 200 }))

const rows = async <T = Record<string, unknown>>(q: string) => (await pg.query<T>(q)).rows

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text);
    INSERT INTO companies (id, name) VALUES (1, 'A'), (2, 'B');
    CREATE TABLE leads (id serial PRIMARY KEY, "companyId" int NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      status text NOT NULL DEFAULT 'NEW', source text NOT NULL DEFAULT 'MANUAL', "contactName" text NOT NULL,
      email text, "emailNormalized" text, phone text, "phoneNormalized" text, "vehicleType" text, "vehicleBrand" text,
      "vehicleModel" text, "vehiclePlate" text, "serviceInterest" text, "internalSummary" text, "lostReason" text,
      "nextFollowUpAt" timestamp, "contactedAt" timestamp, "appointmentBookedAt" timestamp, "convertedAt" timestamp,
      "lostAt" timestamp, "linkedBookingId" int, "sourceExternalId" text, "sourceChannel" text, "campaignExternalId" text,
      "campaignName" text, "formExternalId" text, "adExternalId" text, "sourceMetadata" jsonb,
      "createdAt" timestamp NOT NULL DEFAULT now(), "updatedAt" timestamp NOT NULL DEFAULT now());
    CREATE UNIQUE INDEX leads_company_source_external_key ON leads ("companyId", source, "sourceExternalId")
      WHERE "sourceExternalId" IS NOT NULL;
    CREATE TABLE lead_activities (id serial PRIMARY KEY, "companyId" int NOT NULL, "leadId" int NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      type text NOT NULL, message text, metadata jsonb, "createdByUserId" text, "createdAt" timestamp NOT NULL DEFAULT now());
    CREATE TABLE settings (id serial PRIMARY KEY, "companyId" int NOT NULL, "businessName" text, "businessAddress" text,
      "businessLat" numeric, "businessLng" numeric, workshop_city text, mobile_service_enabled boolean);
    INSERT INTO settings ("companyId", "businessName", "businessAddress", "businessLat", "businessLng", workshop_city)
      VALUES (1, 'Brillance Auto', '12 rue des Lilas, Toulouse', 43.6, 1.44, 'Toulouse'), (2, 'Ent B', null, null, null, null);
    CREATE TABLE services (id serial PRIMARY KEY, "companyId" int NOT NULL, name text NOT NULL, "basePriceCents" int NOT NULL DEFAULT 0,
      visible boolean NOT NULL DEFAULT true, "sortOrder" int NOT NULL DEFAULT 0);
    CREATE TABLE service_prices (id serial PRIMARY KEY, "serviceId" int NOT NULL, "vehicleTypeId" int NOT NULL DEFAULT 1,
      "priceCents" int NOT NULL DEFAULT 0, "durationMin" int NOT NULL DEFAULT 60);
    INSERT INTO services ("companyId", name, "basePriceCents") VALUES (1, 'Nettoyage complet', 8900), (1, 'Céramique', 39000),
      (2, 'Nettoyage complet B', 5000);
    INSERT INTO services ("companyId", name, "basePriceCents", visible) VALUES (1, 'Caché', 100, false);
    INSERT INTO service_prices ("serviceId", "priceCents") VALUES (2, 45000);
  `)
  h.db = drizzle(pg, { schema })
  vi.stubGlobal("fetch", fetchMock)
})

afterAll(() => {
  vi.unstubAllGlobals()
})

beforeEach(() => {
  h.companyId = A
  h.flow = true
  process.env.GOOGLE_MAPS_API_KEY = "test-key"
  delete process.env.FLOW_PLACES_MAX_PER_DAY
  delete process.env.FLOW_PLACES_MAX_RESULTS
  fetchMock.mockClear()
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body(3)), { status: 200 }))
})

describe("L126 — avant migration", () => {
  it("migration absente : message « en cours d'installation », aucun appel Google", async () => {
    expect(await prospectsReady()).toBe(false)
    const r = await searchProspectsAction({ category: "repair_shops", radiusKm: 20 })
    expect(r).toEqual({ ok: false, error: "Flow est en cours d'installation. Réessayez dans quelques minutes.", needsAddress: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("revue : panne de la base ≠ quota (réservation « error », lecture du quota inconnue)", async () => {
    expect(await reserveProspectSearch(A, "2026-11-30", 3)).toBe("error")
    expect(await remainingSearches(A, "2026-11-30", 3)).toBeNull()
  })

  it("migrations L125 + L126 rejouables", async () => {
    await pg.exec(L125)
    await pg.exec(L126)
    await pg.exec(L125)
    await pg.exec(L126)
    expect(await prospectsReady()).toBe(true)
    expect(await rows(`SELECT * FROM flow_prospect_days`)).toEqual([])
  })
})

describe("L126 — recherche et ajout au CRM", () => {
  it("catalogue réel : prix visibles seulement, « à partir de » si plusieurs prix", async () => {
    const s = await loadProspectSetup(A, "x")
    expect(s.center).toEqual({ lat: 43.6, lng: 1.44 })
    expect(s.business).toBe("Brillance Auto")
    expect(s.businessCity).toBe("Toulouse")
    expect(s.mobile).toBe(true)
    expect(s.catalog).toEqual([
      { name: "Nettoyage complet", priceCents: 8900, fromPrice: false },
      { name: "Céramique", priceCents: 39000, fromPrice: true },
    ])
  })

  it("résultats ajoutés : pro, source Flow, statut Nouveau, activité « Créé » ; fiche avec angle et messages", async () => {
    // Un prospect manuel existant avec le même téléphone que le 3e résultat : non recréé.
    await pg.exec(`INSERT INTO leads ("companyId", "contactName", phone, "phoneNormalized") VALUES (1, 'Déjà là', '05 61 00 00 02', '0561000002')`)
    const r = await searchProspectsAction({ category: "repair_shops", radiusKm: 20 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r).toMatchObject({ added: 2, existing: 1, plural: "garages", remaining: 2 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const leads = await rows<Record<string, unknown>>(
      `SELECT "contactName", kind, source, status, "sourceChannel", "sourceExternalId", "sourceMetadata" FROM leads WHERE source = 'FLOW' AND "companyId" = 1 ORDER BY id`,
    )
    expect(leads).toHaveLength(2)
    for (const l of leads) expect(l).toMatchObject({ kind: "pro", source: "FLOW", status: "NEW", sourceChannel: "google_places" })
    expect(leads[0].sourceMetadata).toMatchObject({ category: "repair_shops", city: "Blagnac", website: "https://site0.fr/" })
    const acts = await rows(`SELECT type FROM lead_activities WHERE "companyId" = 1`)
    expect(acts.map((a) => a.type)).toEqual(["CREATED", "CREATED"])
    expect(r.prospects).toHaveLength(2)
    // Décision du 30/11 : total mensuel pour le garage seulement (aperçu validé).
    expect(r.prospects[0].angle?.formula).toContain("4 × votre prix « Nettoyage complet » (89 €) = 356 € par mois.")
    // Prénom du membre connecté (session), jamais du navigateur.
    expect(r.prospects[0].messages?.visit).toContain("je suis Léo de Brillance Auto")
  })

  it("même recherche rejouée : aucun doublon (même place_id)", async () => {
    const r = await searchProspectsAction({ category: "repair_shops", radiusKm: 20 })
    expect(r).toMatchObject({ ok: true, added: 0, existing: 3 })
    expect((await rows(`SELECT count(*)::int AS n FROM leads WHERE source = 'FLOW'`))[0].n).toBe(2)
  })

  it("3 recherches par jour : la 4e est refusée sans appel Google", async () => {
    expect(await searchProspectsAction({ category: "rentals", radiusKm: 20 })).toMatchObject({ ok: true, remaining: 0 })
    fetchMock.mockClear()
    const r = await searchProspectsAction({ category: "rentals", radiusKm: 20 })
    expect(r).toEqual({ ok: false, error: "Vous avez fait vos 3 recherches du jour. Revenez demain.", needsAddress: false })
    expect(fetchMock).not.toHaveBeenCalled()
    // Le quota est par entreprise : B n'est pas bloqué par A (mais B n'a pas d'adresse).
    h.companyId = B
    expect(await searchProspectsAction({ category: "rentals", radiusKm: 20 })).toMatchObject({ ok: false, needsAddress: true })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("sans clé Google : aucune requête", async () => {
    await pg.exec(`DELETE FROM flow_prospect_days`)
    delete process.env.GOOGLE_MAPS_API_KEY
    expect(await searchProspectsAction({ category: "rentals", radiusKm: 20 })).toMatchObject({
      ok: false,
      error: "La recherche de prospects n'est pas encore activée.",
    })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await rows(`SELECT * FROM flow_prospect_days`)).toEqual([])
  })

  it("droit flow absent ou type d'entreprise inconnu : refus, aucune requête", async () => {
    h.flow = false
    expect(await searchProspectsAction({ category: "rentals", radiusKm: 20 })).toMatchObject({ ok: false, error: "Flow n'est pas disponible avec votre formule." })
    expect(await markProspectAction(1, "CONTACTED")).toMatchObject({ ok: false })
    h.flow = true
    expect(await searchProspectsAction({ category: "nope", radiusKm: 20 })).toMatchObject({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("L126 — suivi et relance J+3", () => {
  it("« Contacté » : date enregistrée, relance à J+3, activités", async () => {
    const [p] = await rows<{ id: number }>(`SELECT id FROM leads WHERE source = 'FLOW' AND "companyId" = 1 ORDER BY id LIMIT 1`)
    const before = Date.now()
    const r = await markProspectAction(p.id, "CONTACTED")
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.message).toMatch(/^Relance prévue (lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\.$/)
    const [l] = await rows<{ status: string; contactedAt: Date; nextFollowUpAt: Date }>(
      `SELECT status, "contactedAt", "nextFollowUpAt" FROM leads WHERE id = ${p.id}`,
    )
    expect(l.status).toBe("CONTACTED")
    const gap = new Date(l.nextFollowUpAt).getTime() - new Date(l.contactedAt).getTime()
    expect(gap).toBe(3 * 86_400_000)
    // Horodatage UTC (comme le reste du CRM) : « maintenant » à la minute près.
    const [d] = await rows<{ s: number }>(
      `SELECT abs(extract(epoch from ("contactedAt" - (now() at time zone 'utc'))))::float AS s FROM leads WHERE id = ${p.id}`,
    )
    expect(d.s).toBeLessThan(60)
    expect(before).toBeGreaterThan(0)
    const acts = await rows(`SELECT type FROM lead_activities WHERE "leadId" = ${p.id} ORDER BY id`)
    expect(acts.map((a) => a.type)).toEqual(["CREATED", "STATUS_CHANGED", "FOLLOW_UP_SET"])
  })

  it("relance due : comptée pour le plan (Aujourd'hui) et listée en premier", async () => {
    const q = async (cid: number) =>
      ((await (h.db as { execute: (s: unknown) => Promise<{ rows: { n: number }[] }> }).execute(sql`select ${prospectFollowupsSql(cid)} as n`)).rows[0].n)
    expect(await q(A)).toBe(0)
    const [p] = await rows<{ id: number }>(`SELECT id FROM leads WHERE status = 'CONTACTED' AND "companyId" = 1`)
    await pg.exec(`UPDATE leads SET "nextFollowUpAt" = now() - interval '1 hour' WHERE id = ${p.id}`)
    expect(await q(A)).toBe(1)
    expect(await q(B)).toBe(0)
    // Décision du 30/11 : « il y a N jours », N réel (jours entiers écoulés depuis « Contacté »).
    const days = async (cid: number) =>
      ((await (h.db as { execute: (s: unknown) => Promise<{ rows: { d: unknown }[] }> }).execute(sql`select ${prospectDaysSql(cid)} as d`)).rows[0].d)
    await pg.exec(`UPDATE leads SET "contactedAt" = (now() at time zone 'utc') - interval '4 days 2 hours' WHERE id = ${p.id}`)
    expect(await days(A)).toEqual([4, 4])
    expect(await days(B)).toEqual([null, null])
    const list = await listFlowProspects(A, new Date())
    expect(list[0]).toMatchObject({ id: p.id, due: true })
    expect(await prospectCounts(A, new Date())).toEqual({ total: 2, due: 1 })
  })

  it("statut final : relance retirée", async () => {
    const [p] = await rows<{ id: number }>(`SELECT id FROM leads WHERE status = 'CONTACTED' AND "companyId" = 1`)
    expect(await markProspectAction(p.id, "APPOINTMENT_BOOKED")).toMatchObject({ ok: true })
    const [l] = await rows(`SELECT status, "nextFollowUpAt", "appointmentBookedAt" FROM leads WHERE id = ${p.id}`)
    expect(l).toMatchObject({ status: "APPOINTMENT_BOOKED", nextFollowUpAt: null })
    expect(l.appointmentBookedAt).not.toBeNull()
    expect(await markProspectAction(p.id, "NEW")).toMatchObject({ ok: false })
    expect(await markProspectAction("1; drop", "LOST")).toMatchObject({ ok: false })
  })
})

describe("L126 — isolation entre entreprises", () => {
  it("B ne voit ni ne modifie les prospects de A ; un prospect hors Flow n'est pas modifiable", async () => {
    const aIds = (await rows<{ id: number }>(`SELECT id FROM leads WHERE "companyId" = 1 AND source = 'FLOW'`)).map((r) => r.id)
    const before = await rows(`SELECT id, status, "nextFollowUpAt" FROM leads ORDER BY id`)
    h.companyId = B
    expect(await listFlowProspects(B, new Date())).toEqual([])
    expect(await prospectCounts(B, new Date())).toEqual({ total: 0, due: 0 })
    for (const id of aIds) expect(await markProspectAction(id, "LOST")).toEqual({ ok: false, error: "Prospect introuvable." })
    h.companyId = A
    const manual = (await rows<{ id: number }>(`SELECT id FROM leads WHERE source = 'MANUAL' AND "companyId" = 1`))[0].id
    expect(await markProspectAction(manual, "CONTACTED")).toMatchObject({ ok: false })
    expect(await rows(`SELECT id, status, "nextFollowUpAt" FROM leads ORDER BY id`)).toEqual(before)
  })

  it("dédoublonnage par entreprise : B peut ajouter le même lieu que A", async () => {
    await pg.exec(`UPDATE settings SET "businessLat" = 43.6, "businessLng" = 1.44 WHERE "companyId" = 2`)
    h.companyId = B
    const r = await searchProspectsAction({ category: "repair_shops", radiusKm: 20 })
    expect(r).toMatchObject({ ok: true, added: 3, existing: 0 })
    expect((await rows(`SELECT count(*)::int AS n FROM leads WHERE "companyId" = 2 AND kind = 'pro'`))[0].n).toBe(3)
    expect((await rows(`SELECT count(*)::int AS n FROM leads WHERE "companyId" = 1 AND source = 'FLOW'`))[0].n).toBe(2)
  })
})

describe("L126 — corrections de revue", () => {
  it("une relance due ancienne reste listée même après plus de 50 prospects plus récents", async () => {
    await pg.exec(`INSERT INTO leads ("companyId", "contactName", source, status, "nextFollowUpAt", "createdAt")
      VALUES (1, 'Vieux à relancer', 'FLOW', 'CONTACTED', now() - interval '2 days', now() - interval '30 days')`)
    await pg.exec(`INSERT INTO leads ("companyId", "contactName", source, "createdAt")
      SELECT 1, 'Récent ' || g, 'FLOW', now() - (g || ' minutes')::interval FROM generate_series(1, 60) g`)
    const list = await listFlowProspects(A, new Date())
    expect(list[0]).toMatchObject({ name: "Vieux à relancer", due: true })
    expect(list.filter((p) => p.due)).toHaveLength((await prospectCounts(A, new Date())).due)
    expect(list.length).toBe(51)
    expect(new Set(list.map((p) => p.id)).size).toBe(list.length)
    // B ne voit toujours rien de A.
    expect((await listFlowProspects(B, new Date())).every((p) => !p.name.startsWith("Récent"))).toBe(true)
  })

  it("autorisation « Prospection » retirée : recherche et suivi refusés, aucune requête", async () => {
    await pg.exec(`INSERT INTO flow_profiles ("companyId", permissions) VALUES (1, '{"prospecting": false}'::jsonb)`)
    const r = await searchProspectsAction({ category: "rentals", radiusKm: 20 })
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("« Prospection »") })
    const [p] = await rows<{ id: number }>(`SELECT id FROM leads WHERE "companyId" = 1 AND source = 'FLOW' LIMIT 1`)
    expect(await markProspectAction(p.id, "CONTACTED")).toMatchObject({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
    await pg.exec(`DELETE FROM flow_profiles`)
  })
})
