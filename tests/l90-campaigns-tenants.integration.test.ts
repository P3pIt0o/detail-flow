/**
 * L90 — Test d'intégration OPTIONNEL : isolation des tenants sur une VRAIE base
 * PostgreSQL pour les accès en SQL brut de lib/campaigns/store.ts.
 *
 * Ne s'exécute QUE si CUSTOMER_SUBSCRIPTIONS_TEST_DATABASE_URL est défini (même garde
 * que les autres tests BDD : refus prod/main et des hôtes connus du projet). Base
 * jetable, migration scripts/l90-campagnes-migration.sql appliquée MANUELLEMENT.
 * Lancement : node .claude/hooks/dfguard.mjs check L90
 *
 * Prouve : le tenant B ne voit pas (historique), n'annule pas, ne réclame pas, ne
 * désinscrit pas, et ne touche pas aux crédits du tenant A ; le crédit réservé est
 * rendu une seule fois à l'annulation par A ; deux réclamations concurrentes de A
 * ne prennent jamais le même destinataire.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", async () => {
  const { Pool } = await import("pg")
  const { drizzle } = await import("drizzle-orm/node-postgres")
  const url = process.env.CUSTOMER_SUBSCRIPTIONS_TEST_DATABASE_URL
  // La garde (beforeAll) s'exécute avant toute requête : Pool ne se connecte qu'au premier appel.
  const pool = url ? new Pool({ connectionString: url, max: 4 }) : null
  return { db: pool ? drizzle(pool) : {}, __pool: pool }
})
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn(async () => ({ ok: true })) }))
vi.mock("@/lib/sms/send", () => ({ sendSms: vi.fn(async () => ({ ok: true })) }))

import * as dbModule from "@/lib/db"
import { cancelScheduledCampaign, listCampaigns, passPorts, unsubscribeSigned } from "@/lib/campaigns/store"
import { makeCampaignToken, newRecipientRef } from "@/lib/campaigns/tokens"

type Pool = import("pg").Pool
const pool = (dbModule as unknown as { __pool: Pool | null }).__pool

const TEST_URL = process.env.CUSTOMER_SUBSCRIPTIONS_TEST_DATABASE_URL
const KNOWN_PROJECT_URL_VARS = ["DATABASE_URL", "NEON_DATABASE_URL", "NEON_DATABASE_URL_UNPOOLED", "NEON_POSTGRES_URL", "NEON_POSTGRES_URL_NON_POOLING", "NEON_POSTGRES_URL_NO_SSL", "NEON_POSTGRES_PRISMA_URL"]
const KNOWN_PROJECT_HOST_VARS = ["NEON_PGHOST", "NEON_PGHOST_UNPOOLED", "NEON_POSTGRES_HOST"]
const normalizeHost = (host: string) => host.toLowerCase().replace("-pooler.", ".")
const hostOf = (url: string) => {
  try {
    return normalizeHost(new URL(url).hostname)
  } catch {
    return null
  }
}

// Copie de la garde des tests BDD existants (importer ces fichiers relancerait leurs tests).
function assertSafeTestDatabaseUrl(url: string | undefined, env: NodeJS.ProcessEnv = process.env): string {
  if (!url) throw new Error("CUSTOMER_SUBSCRIPTIONS_TEST_DATABASE_URL absent : test refusé.")
  const host = hostOf(url)
  if (!host) throw new Error("CUSTOMER_SUBSCRIPTIONS_TEST_DATABASE_URL invalide.")
  if (/(^|[^a-z])(prod|production|main)([^a-z]|$)/i.test(url)) throw new Error("URL de test refusée : environnement production/main.")
  const forbidden = new Set<string>()
  for (const name of KNOWN_PROJECT_URL_VARS) {
    const h = env[name] ? hostOf(env[name]!) : null
    if (h) forbidden.add(h)
  }
  for (const name of KNOWN_PROJECT_HOST_VARS) if (env[name]) forbidden.add(normalizeHost(env[name]!))
  if (forbidden.has(host)) throw new Error("URL de test refusée : même hôte qu'une base connue du projet.")
  return url
}

const SECRET = "secret-de-test-bdd-".repeat(3)

describe.skipIf(!TEST_URL)("L90 — campagnes : isolation des tenants (vraie base)", () => {
  let p: Pool
  const companyIds: number[] = []

  beforeAll(() => {
    assertSafeTestDatabaseUrl(TEST_URL)
    if (!pool) throw new Error("Pool de test absent.")
    p = pool
    process.env.BETTER_AUTH_SECRET = SECRET
  })

  afterAll(async () => {
    if (p && companyIds.length) await p.query(`DELETE FROM companies WHERE id = ANY($1::int[])`, [companyIds])
    await p?.end()
  })

  async function company(label: string, balance: number): Promise<number> {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const r = await p.query<{ id: number }>(
      `INSERT INTO companies (name, slug, "licensePlan") VALUES ($1, $2, 'BUSINESS') RETURNING id`,
      [`IT L90 ${label} ${suffix}`, `it-l90-${label.toLowerCase()}-${suffix}`],
    )
    const id = r.rows[0].id
    companyIds.push(id)
    await p.query(`INSERT INTO sms_credits ("companyId", balance) VALUES ($1, $2)`, [id, balance])
    return id
  }

  /** Campagne SMS de `n` destinataires, crédits déjà réservés (1 par destinataire). */
  async function campaign(companyId: number, n: number, status: "scheduled" | "sending"): Promise<{ id: number; refs: string[] }> {
    const c = await p.query<{ id: number }>(
      `INSERT INTO client_campaigns ("companyId", segment, channel, body, status, "scheduledAt", "recipientsCount", "creditsReserved")
       VALUES ($1, 'all', 'sms', 'Bonjour', $2, NOW() + INTERVAL '1 day', $3, $3) RETURNING id`,
      [companyId, status, n],
    )
    const id = c.rows[0].id
    const refs: string[] = []
    for (let i = 0; i < n; i++) {
      const ref = newRecipientRef()
      refs.push(ref)
      await p.query(
        `INSERT INTO client_campaign_recipients ("companyId", "campaignId", ref, "contactKey", phone, name, "smsText", "creditsHeld")
         VALUES ($1, $2, $3, $4, $5, 'Camille', 'Bonjour', 1)`,
        [companyId, id, ref, `sms:3361234${String(i).padStart(4, "0")}`, `3361234${String(i).padStart(4, "0")}`],
      )
    }
    return { id, refs }
  }

  const balanceOf = async (companyId: number) =>
    (await p.query<{ balance: number }>(`SELECT balance FROM sms_credits WHERE "companyId" = $1`, [companyId])).rows[0].balance
  const statusesOf = async (campaignId: number) =>
    (await p.query<{ status: string }>(`SELECT status FROM client_campaign_recipients WHERE "campaignId" = $1 ORDER BY id`, [campaignId])).rows.map((r) => r.status)

  it("historique : B ne voit pas les campagnes de A", async () => {
    const a = await company("A", 10)
    const b = await company("B", 10)
    const ca = await campaign(a, 2, "scheduled")
    expect((await listCampaigns(a)).map((c) => c.id)).toContain(ca.id)
    expect((await listCampaigns(b)).map((c) => c.id)).not.toContain(ca.id)
  })

  it("annulation : B ne peut pas annuler la campagne de A ; A l'annule et récupère ses crédits une seule fois", async () => {
    const a = await company("A", 10)
    const b = await company("B", 10)
    const ca = await campaign(a, 3, "scheduled")
    expect(await cancelScheduledCampaign(b, ca.id)).toBe(false)
    expect(await statusesOf(ca.id)).toEqual(["pending", "pending", "pending"])
    expect(await balanceOf(a)).toBe(10)
    expect(await balanceOf(b)).toBe(10)

    expect(await cancelScheduledCampaign(a, ca.id)).toBe(true)
    expect(await cancelScheduledCampaign(a, ca.id)).toBe(false)
    expect(await balanceOf(a)).toBe(13)
    expect(await balanceOf(b)).toBe(10)
  })

  it("passe : B ne réclame aucun destinataire d'une campagne de A", async () => {
    const a = await company("A", 0)
    const b = await company("B", 0)
    const ca = await campaign(a, 2, "sending")
    const got = await passPorts().claim(b, ca.id, new Date(), () => 100)
    expect(got).toEqual([])
    expect(await statusesOf(ca.id)).toEqual(["pending", "pending"])
  })

  it("passe : deux réclamations simultanées de A ne prennent jamais le même destinataire", async () => {
    const a = await company("A", 0)
    const ca = await campaign(a, 6, "sending")
    const ports = passPorts()
    const [x, y] = await Promise.all([
      ports.claim(a, ca.id, new Date(), (sent) => Math.max(0, 4 - sent)),
      ports.claim(a, ca.id, new Date(), (sent) => Math.max(0, 4 - sent)),
    ])
    const ids = [...x, ...y].map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    // Limite horaire stricte sous verrou : 4 au total, pas 8.
    expect(ids.length).toBe(4)
  })

  it("désinscription : un jeton signé pour B sur un destinataire de A n'écrit rien", async () => {
    const a = await company("A", 0)
    const b = await company("B", 0)
    const ca = await campaign(a, 1, "sending")
    const ref = ca.refs[0]
    expect(await unsubscribeSigned(ref, makeCampaignToken("u", b, ref, SECRET))).toEqual({ ok: false })
    const n = await p.query(`SELECT 1 FROM client_campaign_unsubscribes WHERE "companyId" = ANY($1::int[])`, [[a, b]])
    expect(n.rowCount).toBe(0)

    expect(await unsubscribeSigned(ref, makeCampaignToken("u", a, ref, SECRET))).toMatchObject({ ok: true })
    const m = await p.query<{ companyId: number }>(`SELECT "companyId" FROM client_campaign_unsubscribes WHERE "companyId" = ANY($1::int[])`, [[a, b]])
    expect(m.rows.map((r) => r.companyId)).toEqual([a])
  })
})
