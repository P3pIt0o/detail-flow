import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { isValidElement, type ReactNode } from "react"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import * as schema from "@/lib/db/schema"

const h = vi.hoisted(() => ({
  db: null as unknown,
  tenantId: 1,
  allowed: true,
  currentTenant: null as null | { id: number; status: string; timezone: string },
  previewer: false,
}))

vi.mock("@/lib/db", () => ({
  get db() {
    return h.db
  },
}))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({ tenant: { id: h.tenantId, timezone: "Europe/Paris", slug: `t${h.tenantId}` } }),
}))
vi.mock("@/lib/licensing/enforce", () => ({
  canUseFeature: async (_id: number, key: string) => (key === "ad_campaigns" ? h.allowed : true),
  FEATURE_LOCKED_MESSAGE: "Cette fonctionnalité n'est pas incluse dans votre licence.",
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/tenant", () => ({
  getCurrentTenant: async () => h.currentTenant,
  isCurrentTenantPreviewer: async () => h.previewer,
}))
vi.mock("@/lib/analytics/queries", () => ({ recordPageView: async () => {}, recordBookingClick: async () => {} }))

import {
  createCampaignAction,
  deleteCampaignAction,
  markLaunchedAction,
  saveSpendAction,
} from "@/app/admin/(dashboard)/campagnes/actions"
import {
  getCampaign,
  getCampaignMeasure,
  listCampaigns,
  loadCampaignSetup,
  recordCampaignBooking,
  recordCampaignClick,
} from "@/lib/ad-campaigns/store"
import { POST as trackPost } from "@/app/api/track/route"
import { resetCampaignClickDedupe } from "@/lib/ad-campaigns/click-dedupe"
import CampaignsPage from "@/app/admin/(dashboard)/campagnes/page"
import NewCampaignPage from "@/app/admin/(dashboard)/campagnes/nouvelle/page"
import CampaignPage from "@/app/admin/(dashboard)/campagnes/[id]/page"
import { CampaignsLocked } from "@/components/admin/ad-campaigns/campaigns-states"

const migration = readFileSync(join(process.cwd(), "scripts/l100-campagnes-pub-migration.sql"), "utf8")
const A = 1
const B = 2
let pg: PGlite

const rows = async (q: string) => (await pg.query(q)).rows as Record<string, unknown>[]
const as = (id: number) => {
  h.tenantId = id
}

const BASE_TABLES = `
  CREATE TABLE companies (id serial PRIMARY KEY, name text, city text, timezone text NOT NULL DEFAULT 'Europe/Paris');
  CREATE TABLE settings (id serial PRIMARY KEY, "companyId" integer NOT NULL, "maxDistanceKm" numeric NOT NULL DEFAULT '50');
  CREATE TABLE public_page_config (id serial PRIMARY KEY, "companyId" integer NOT NULL UNIQUE, "accentPrimary" text);
  CREATE TABLE services (id serial PRIMARY KEY, "companyId" integer NOT NULL, "categoryId" integer, name text NOT NULL,
    slug text NOT NULL, description text, image text, "basePriceCents" integer NOT NULL DEFAULT 0,
    "durationMin" integer NOT NULL DEFAULT 60, "sortOrder" integer NOT NULL DEFAULT 0, visible boolean NOT NULL DEFAULT true,
    "createdAt" timestamp NOT NULL DEFAULT now());
  CREATE TABLE vehicle_types (id serial PRIMARY KEY, "companyId" integer NOT NULL, name text NOT NULL DEFAULT 'v',
    slug text NOT NULL DEFAULT 'v', active boolean NOT NULL DEFAULT true, "sortOrder" integer NOT NULL DEFAULT 0);
  CREATE TABLE service_prices (id serial PRIMARY KEY, "serviceId" integer NOT NULL, "vehicleTypeId" integer NOT NULL,
    "priceCents" integer NOT NULL, "durationMin" integer NOT NULL DEFAULT 60);
  CREATE TABLE "photoGallery" (id serial PRIMARY KEY, "companyId" integer NOT NULL, "imageUrl" text NOT NULL, title text,
    "altText" text, "sortOrder" integer NOT NULL DEFAULT 0, published boolean NOT NULL DEFAULT true);
  CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" integer NOT NULL, status text NOT NULL,
    "createdAt" timestamp NOT NULL DEFAULT now());
`

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(BASE_TABLES)
  await pg.exec(`
    INSERT INTO companies (name, city) VALUES ('A', 'Annecy'), ('B', 'Lyon');
    INSERT INTO settings ("companyId", "maxDistanceKm") VALUES (1, '10'), (2, '30');
    INSERT INTO public_page_config ("companyId", "accentPrimary") VALUES (1, '#112233');
    -- Prestations : 1 (A, gabarits 79 € / 99 €), 2 (A, masquée), 3 (B).
    INSERT INTO services ("companyId", name, slug, "basePriceCents") VALUES (1, 'Lavage Premium', 'lp', 9000),
      (1, 'Cachée', 'c', 1000), (2, 'Lavage B', 'lb', 5000);
    UPDATE services SET visible = false WHERE id = 2;
    INSERT INTO vehicle_types ("companyId") VALUES (1), (1), (2);
    INSERT INTO service_prices ("serviceId", "vehicleTypeId", "priceCents") VALUES (1, 1, 7900), (1, 2, 9900),
      (1, 3, 100);
    -- Photos : 1-4 (A publiées), 5 (A non publiée), 6 (B).
    INSERT INTO "photoGallery" ("companyId", "imageUrl", published) VALUES (1, '/a1.png', true), (1, '/a2.png', true),
      (1, '/a3.png', true), (1, '/a4.png', true), (1, '/a5.png', false), (2, '/b1.png', true);
  `)
  h.db = drizzle(pg, { schema })
})

beforeEach(() => {
  h.allowed = true
  as(A)
})

const valid = {
  serviceId: 1,
  margin: "45",
  zone: { mode: "radius", radiusKm: 10, center: "Annecy" },
  photoIds: [1, 2, 3],
  adText: "Lavage Premium à 10 km autour d'Annecy, dès 79 €. Réservez votre créneau en ligne.",
}

/** Cherche un composant donné dans l'arbre React renvoyé par une page serveur. */
function contains(node: ReactNode, type: unknown): boolean {
  if (Array.isArray(node)) return node.some((n) => contains(n, type))
  if (!isValidElement(node)) return false
  if (node.type === type) return true
  return contains((node.props as { children?: ReactNode }).children, type)
}
const sp = Promise.resolve({})

describe("L100 — sans migration", () => {
  it("la liste affiche l'attente ; clic et attribution ignorés sans erreur", async () => {
    await expect(listCampaigns(A)).rejects.toThrow("CAMPAIGNS_SCHEMA_NOT_READY")
    await pg.exec(`INSERT INTO bookings ("companyId", status) VALUES (1, 'confirmed')`)
    expect(await recordCampaignBooking(A, 1, "df-abcdefgh")).toBe(false)
    expect(await recordCampaignClick(A, "df-abcdefgh", "Europe/Paris")).toBe(false)
    const res = await createCampaignAction(valid)
    expect(res).toEqual({ ok: false, error: expect.stringContaining("installation") })
  })
})

describe("L100 — migration", () => {
  it("rejouée deux fois sans erreur ; additive", async () => {
    await pg.exec(migration)
    await pg.exec(migration)
    const t = await rows(`SELECT table_name FROM information_schema.tables WHERE table_name LIKE 'ad_campaign%' ORDER BY 1`)
    expect(t.map((r) => r.table_name)).toEqual(["ad_campaign_bookings", "ad_campaign_stats", "ad_campaigns"])
    expect(migration.replace(/--.*$/gm, "")).not.toMatch(/\bDROP\b|\bRENAME\b|ALTER\s+TABLE|ALTER COLUMN/i)
  })
})

describe("L100 — droits côté serveur", () => {
  it("sans ad_campaigns : actions refusées, rien n'est écrit ; pages verrouillées", async () => {
    h.allowed = false
    expect(await createCampaignAction(valid)).toEqual({ ok: false, error: "Cette fonctionnalité n'est pas incluse dans votre licence." })
    expect((await markLaunchedAction(1)).ok).toBe(false)
    expect((await saveSpendAction(1, "10")).ok).toBe(false)
    expect((await deleteCampaignAction(1)).ok).toBe(false)
    expect(await rows(`SELECT id FROM ad_campaigns`)).toHaveLength(0)
    expect(contains(await CampaignsPage({ searchParams: sp }), CampaignsLocked)).toBe(true)
    expect(contains(await NewCampaignPage({ searchParams: sp }), CampaignsLocked)).toBe(true)
    expect(contains(await CampaignPage({ params: Promise.resolve({ id: "1" }), searchParams: sp }), CampaignsLocked)).toBe(true)
  })

  it("avec ad_campaigns : page de liste servie", async () => {
    expect(contains(await CampaignsPage({ searchParams: sp }), CampaignsLocked)).toBe(false)
  })
})

describe("L100 — préparation et isolation des tenants", () => {
  let idA = 0
  let codeA = ""

  it("données des 4 écrans : prix « dès » réel, photos publiées, zone reprise, couleur", async () => {
    const setup = await loadCampaignSetup(A)
    expect(setup.services).toEqual([{ id: 1, name: "Lavage Premium", fromPriceCents: 7900 }])
    expect(setup.photos.map((p) => p.id)).toEqual([1, 2, 3, 4])
    expect(setup).toMatchObject({ defaultRadiusKm: 10, defaultCenter: "Annecy", accent: "#112233" })
    expect((await loadCampaignSetup(B)).services).toEqual([{ id: 3, name: "Lavage B", fromPriceCents: 5000 }])
  })

  it("création : prix figé, montant en centimes entiers", async () => {
    const res = await createCampaignAction(valid)
    expect(res.ok).toBe(true)
    idA = (res as { id: number }).id
    const [c] = await rows(`SELECT * FROM ad_campaigns WHERE id = ${idA}`)
    expect(c).toMatchObject({ companyId: A, serviceName: "Lavage Premium", fromPriceCents: 7900, marginCents: 4500, radiusKm: 10 })
    expect(c.photoUrls).toEqual(["/a1.png", "/a2.png", "/a3.png"])
    codeA = String(c.code)
    expect(codeA).toMatch(/^df-[a-z0-9]{8}$/)
  })

  it("prestation masquée ou d'un autre tenant, photos d'un autre tenant ou non publiées : refusées", async () => {
    expect((await createCampaignAction({ ...valid, serviceId: 3 })).ok).toBe(false)
    expect((await createCampaignAction({ ...valid, serviceId: 2 })).ok).toBe(false)
    expect((await createCampaignAction({ ...valid, photoIds: [1, 2, 6] })).ok).toBe(false)
    expect((await createCampaignAction({ ...valid, photoIds: [1, 2, 5] })).ok).toBe(false)
    expect((await createCampaignAction({ ...valid, photoIds: [1, 1, 2] })).ok).toBe(false)
    expect((await createCampaignAction({ ...valid, photoIds: [1, 2] })).ok).toBe(false)
    expect(await rows(`SELECT id FROM ad_campaigns`)).toHaveLength(1)
  })

  it("montants négatifs, non entiers ou démesurés refusés", async () => {
    for (const margin of ["-1", "0", "12,345", "abc", "100001"]) {
      expect((await createCampaignAction({ ...valid, margin })).ok, margin).toBe(false)
    }
    await markLaunchedAction(idA)
    for (const spend of ["-1", "1,234", "x", "100001"]) expect((await saveSpendAction(idA, spend)).ok, spend).toBe(false)
  })

  it("le tenant B ne lit, ne modifie, ne mesure ni ne supprime la campagne du tenant A", async () => {
    as(B)
    expect(await getCampaign(B, idA)).toBeNull()
    expect(await listCampaigns(B)).toEqual([])
    expect((await saveSpendAction(idA, "70")).ok).toBe(false)
    expect((await markLaunchedAction(idA)).ok).toBe(false)
    expect((await deleteCampaignAction(idA)).ok).toBe(false)
    const campaign = (await getCampaign(A, idA))!
    expect(await getCampaignMeasure(B, campaign, "Europe/Paris")).toBeNull()
    await expect(CampaignPage({ params: Promise.resolve({ id: String(idA) }), searchParams: sp })).rejects.toThrow()
    expect(await rows(`SELECT id FROM ad_campaigns WHERE id = ${idA}`)).toHaveLength(1)
    expect(await rows(`SELECT id FROM ad_campaign_stats`)).toHaveLength(0)
  })

  it("clic : compté pour le bon tenant, robot ignoré, code du tenant A sur la page du tenant B ignoré", async () => {
    resetCampaignClickDedupe()
    const post = (ua: string, campaign: unknown, ip = "1.1.1.1") =>
      trackPost(
        new Request("https://x.test/api/track", {
          method: "POST",
          headers: { "user-agent": ua, "content-type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({ visitorId: "v1", event: "pageview", campaign }),
        }) as never,
      )
    const ua = "Mozilla/5.0 (iPhone)"
    h.currentTenant = { id: A, status: "ACTIVE", timezone: "Europe/Paris" }
    // Hors production (L120), aucun clic n'est compté.
    vi.stubEnv("VERCEL_ENV", "preview")
    await post(ua, codeA)
    expect(await rows(`SELECT id FROM ad_campaign_stats`)).toHaveLength(0)
    vi.stubEnv("VERCEL_ENV", "production")
    expect((await post(ua, codeA)).status).toBe(204)
    await post(ua, codeA) // même IP, même code dans les 30 min : ignoré (fiche 05/12)
    await post(ua, codeA, "2.2.2.2") // autre IP : compté
    await post("facebookexternalhit/1.1", codeA)
    await post(ua, "df-inconnu12")
    h.currentTenant = { id: B, status: "ACTIVE", timezone: "Europe/Paris" }
    await post(ua, codeA)
    vi.unstubAllEnvs()
    const stats = await rows(`SELECT "companyId", clicks FROM ad_campaign_stats`)
    expect(stats).toEqual([{ companyId: A, clicks: 2 }])
  })

  it("réservation : attribuée pour le bon tenant seulement ; mesure et conseil", async () => {
    await pg.exec(`INSERT INTO bookings ("companyId", status) VALUES (1, 'confirmed'), (2, 'confirmed'), (1, 'pending_deposit')`)
    // bookings : 1 (A, avant migration), 2 (A confirmée), 3 (B), 4 (A en attente d'acompte)
    expect(await recordCampaignBooking(A, 2, codeA)).toBe(true)
    expect(await recordCampaignBooking(A, 2, codeA)).toBe(false) // une seule fois
    expect(await recordCampaignBooking(B, 3, codeA)).toBe(false) // code du tenant A sur la page du tenant B
    expect(await recordCampaignBooking(A, 3, codeA)).toBe(false) // réservation d'un autre tenant
    expect(await recordCampaignBooking(A, 4, codeA)).toBe(true)
    expect(await recordCampaignBooking(A, 1, "df-inconnu12")).toBe(false)
    expect(await rows(`SELECT "companyId", "bookingId" FROM ad_campaign_bookings ORDER BY "bookingId"`)).toEqual([
      { companyId: A, bookingId: 2 },
      { companyId: A, bookingId: 4 },
    ])

    as(A)
    expect((await saveSpendAction(idA, "70")).ok).toBe(true)
    const measure = (await getCampaignMeasure(A, (await getCampaign(A, idA))!, "Europe/Paris"))!
    expect(measure.current).toMatchObject({ week: 1, clicks: 2, bookings: 1, spendCents: 7000, costCents: 7000 })
    // Semaine 1 en cours : pas de conseil avant une semaine complète (correctif revue).
    expect(measure.advice.kind).toBe("wait")
    expect((await listCampaigns(A))[0].bookings).toBe(1)
  })

  it("budget d'une semaine terminée corrigeable ; semaine future, nulle ou non entière refusée ; tenant B refusé", async () => {
    expect((await saveSpendAction(idA, "70", 2)).ok).toBe(false) // semaine 2 pas encore commencée
    expect((await saveSpendAction(idA, "70", 0)).ok).toBe(false)
    expect((await saveSpendAction(idA, "70", 1.5)).ok).toBe(false)
    // Lancement recalé 8 jours plus tôt : la semaine 1 est terminée, la semaine 2 est en cours.
    await pg.exec(`UPDATE ad_campaigns SET "launchedAt" = now() - interval '8 days' WHERE id = ${idA}`)
    await pg.exec(`UPDATE ad_campaign_stats SET day = (now() - interval '8 days')::date WHERE "campaignId" = ${idA}`)
    as(B)
    expect((await saveSpendAction(idA, "10", 1)).ok).toBe(false)
    as(A)
    expect((await saveSpendAction(idA, "50", 1)).ok).toBe(true) // correction de la semaine 1
    expect((await saveSpendAction(idA, "20")).ok).toBe(true) // semaine en cours par défaut
    const m = (await getCampaignMeasure(A, (await getCampaign(A, idA))!, "Europe/Paris"))!
    expect(m.weeks.map((w) => [w.week, w.spendCents])).toEqual([
      [1, 5000],
      [2, 2000],
    ])
    expect(m.advice).toMatchObject({ week: 1 })
    expect(m.advice.kind).not.toBe("wait")
  })

  it("suppression par le tenant A : campagne, mesures et attributions supprimées, réservations intactes", async () => {
    expect((await deleteCampaignAction(idA)).ok).toBe(true)
    expect(await rows(`SELECT id FROM ad_campaign_stats`)).toHaveLength(0)
    expect(await rows(`SELECT id FROM ad_campaign_bookings`)).toHaveLength(0)
    expect(await rows(`SELECT id FROM bookings`)).toHaveLength(4)
  })
})

describe("L100 — correctifs de relecture", () => {
  const create = async () => {
    as(A)
    const res = await createCampaignAction(valid)
    const id = (res as { id: number }).id
    const [c] = await rows(`SELECT code FROM ad_campaigns WHERE id = ${id}`)
    return { id, code: String(c.code) }
  }

  it("le pro connecté qui ouvre son lien n'est pas compté", async () => {
    const { id, code } = await create()
    h.currentTenant = { id: A, status: "ACTIVE", timezone: "Europe/Paris" }
    h.previewer = true
    vi.stubEnv("VERCEL_ENV", "production")
    await trackPost(
      new Request("https://x.test/api/track", {
        method: "POST",
        headers: { "user-agent": "Mozilla/5.0 (iPhone)", "content-type": "application/json" },
        body: JSON.stringify({ visitorId: "v1", event: "pageview", campaign: code }),
      }) as never,
    )
    vi.unstubAllEnvs()
    h.previewer = false
    expect(await rows(`SELECT id FROM ad_campaign_stats WHERE "campaignId" = ${id}`)).toHaveLength(0)
  })

  it("« J'ai lancé » cliqué en retard : les ouvertures et réservations antérieures sont mesurées", async () => {
    const { id, code } = await create()
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000)
    expect(await recordCampaignClick(A, code, "Europe/Paris", threeDaysAgo)).toBe(true)
    await pg.exec(`INSERT INTO bookings ("companyId", status) VALUES (1, 'confirmed')`)
    const [b] = await rows(`SELECT max(id) AS id FROM bookings`)
    expect(await recordCampaignBooking(A, Number(b.id), code)).toBe(true)
    await pg.exec(`UPDATE ad_campaign_bookings SET "createdAt" = now() - interval '2 days' WHERE "campaignId" = ${id}`)
    expect((await markLaunchedAction(id)).ok).toBe(true)
    const m = (await getCampaignMeasure(A, (await getCampaign(A, id))!, "Europe/Paris"))!
    expect(m.current).toMatchObject({ week: 1, clicks: 1, bookings: 1 })
  })

  it("prestation à 0 € : ni proposée ni acceptée", async () => {
    await pg.exec(`INSERT INTO services ("companyId", name, slug, "basePriceCents") VALUES (1, 'Sur devis', 'sd', 0)`)
    const [s] = await rows(`SELECT id FROM services WHERE slug = 'sd'`)
    expect((await loadCampaignSetup(A)).services.map((x) => x.id)).not.toContain(Number(s.id))
    expect((await createCampaignAction({ ...valid, serviceId: Number(s.id) })).ok).toBe(false)
  })
})
