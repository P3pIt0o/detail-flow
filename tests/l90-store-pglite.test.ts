import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L90 — le SQL réel de lib/campaigns/store.ts exécuté sur un PostgreSQL en mémoire
 * (PGlite), migration L90 appliquée : le tenant B ne lit, n'annule, ne réclame ni
 * ne désinscrit rien du tenant A. Aucune connexion réseau, jamais Neon.
 */
vi.mock("server-only", () => ({}))
const { holder } = vi.hoisted(() => ({ holder: { db: null as unknown as Record<string, (...a: unknown[]) => unknown> } }))
vi.mock("@/lib/db", () => ({
  db: new Proxy({}, { get: (_t, key: string) => holder.db[key].bind(holder.db) }),
}))
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn(async () => ({ ok: true })) }))
vi.mock("@/lib/sms/send", () => ({ sendSms: vi.fn(async () => ({ ok: true })) }))

import { campaignsSchemaReady, cancelScheduledCampaign, createPorts, listCampaigns, passPorts, recordClickSigned, unsubscribeSigned } from "@/lib/campaigns/store"
import { makeCampaignToken, newRecipientRef } from "@/lib/campaigns/tokens"

const A = 1
const B = 2
const SECRET = "secret-de-test-pglite-".repeat(3)
let pg: PGlite

beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = SECRET
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text, slug text, timezone text DEFAULT 'Europe/Paris', email text, status text DEFAULT 'ACTIVE');
    CREATE TABLE sms_credits (id serial PRIMARY KEY, "companyId" int UNIQUE, balance int NOT NULL DEFAULT 0, "updatedAt" timestamp DEFAULT now());
    CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" int, "customerEmail" text, "customerPhone" text, "customerName" text,
      date date, status text, "isDemoData" boolean DEFAULT false, "createdAt" timestamp DEFAULT now());
    CREATE TABLE booking_items (id serial PRIMARY KEY, "bookingId" int, "serviceId" int);
    INSERT INTO companies (name, slug) VALUES ('A', 'a'), ('B', 'b');
    INSERT INTO sms_credits ("companyId", balance) VALUES (1, 10), (2, 10);
  `)
  await pg.exec(readFileSync(join(process.cwd(), "scripts/l90-campagnes-migration.sql"), "utf8"))
  holder.db = drizzle(pg) as never
})

const rows = async <T>(q: string) => (await pg.query<T>(q)).rows
const balanceOf = async (id: number) => (await rows<{ balance: number }>(`SELECT balance FROM sms_credits WHERE "companyId" = ${id}`))[0].balance
const statusesOf = async (id: number) =>
  (await rows<{ status: string }>(`SELECT status FROM client_campaign_recipients WHERE "campaignId" = ${id} ORDER BY id`)).map((r) => r.status)

/** Création par le vrai port `persist` : `n` SMS, un crédit chacun. */
let serial = 0
async function create(companyId: number, n: number, scheduledAt: Date, body = `Bonjour ${++serial}`) {
  const refs = Array.from({ length: n }, () => newRecipientRef())
  const res = await createPorts().persist({
    companyId,
    draft: { segment: "all", serviceId: null, channel: "sms", subject: null, body, scheduledAt },
    serviceName: null,
    createdByUserId: null,
    creditsNeeded: n,
    recipients: refs.map((ref, i) => ({
      ref,
      contactKey: `sms:3361234000${i}`,
      email: null,
      phone: `3361234000${i}`,
      name: "Camille",
      smsText: "Bonjour",
      creditsHeld: 1,
    })),
  } as never)
  if (!res.ok) throw new Error(res.reason)
  return { id: res.campaignId, refs }
}

const tomorrow = () => new Date(Date.now() + 86_400_000)

describe("L90 — stockage des campagnes sur base réelle (PGlite)", () => {
  it("la migration appliquée est reconnue", async () => {
    expect(await campaignsSchemaReady()).toBe(true)
  })

  it("historique et annulation : B ne voit ni n'annule ; A est recrédité une seule fois", async () => {
    const c = await create(A, 3, tomorrow())
    expect(await balanceOf(A)).toBe(7)
    expect((await listCampaigns(A)).map((x) => x.id)).toContain(c.id)
    expect(await listCampaigns(B)).toEqual([])

    expect(await cancelScheduledCampaign(B, c.id)).toBe(false)
    expect(await statusesOf(c.id)).toEqual(["pending", "pending", "pending"])
    expect(await cancelScheduledCampaign(A, c.id)).toBe(true)
    expect(await cancelScheduledCampaign(A, c.id)).toBe(false)
    expect(await balanceOf(A)).toBe(10)
    expect(await balanceOf(B)).toBe(10)
  })

  it("solde insuffisant : rien n'est écrit", async () => {
    const before = (await listCampaigns(A)).length
    await expect(create(A, 11, tomorrow())).rejects.toThrow("insufficient_credits")
    expect((await listCampaigns(A)).length).toBe(before)
    expect(await balanceOf(A)).toBe(10)
  })

  it("double validation : la même campagne n'est ni recréée ni redébitée", async () => {
    const at = new Date(Date.now() + 2 * 86_400_000)
    const c = await create(B, 2, at, "Identique")
    await expect(create(B, 2, at, "Identique")).rejects.toThrow("duplicate")
    expect(await balanceOf(B)).toBe(8)
    expect(await cancelScheduledCampaign(B, c.id)).toBe(true)
    expect(await balanceOf(B)).toBe(10)
  })

  it("campagne en cours arrêtée : crédits rendus, y compris un envoi réservé puis remis en attente", async () => {
    const c = await create(B, 3, new Date())
    const ports = passPorts()
    const [claimed] = await ports.claim(B, c.id, new Date(), () => 1)
    expect(await cancelScheduledCampaign(B, c.id)).toBe(true)
    expect(await balanceOf(B)).toBe(9)
    await ports.finish(B, claimed.id, "retry", new Date())
    await ports.finish(B, claimed.id, "retry", new Date())
    expect(await balanceOf(B)).toBe(10)
    expect(await statusesOf(c.id)).toEqual(["cancelled", "cancelled", "cancelled"])
  })

  it("passe : B ne réclame rien de A ; limite respectée ; échec recrédité une fois", async () => {
    const c = await create(A, 6, new Date())
    const ports = passPorts()
    expect(await ports.claim(B, c.id, new Date(), () => 100)).toEqual([])
    const first = await ports.claim(A, c.id, new Date(), (sent) => Math.max(0, 4 - sent))
    const second = await ports.claim(A, c.id, new Date(), (sent) => Math.max(0, 4 - sent))
    expect(first).toHaveLength(4)
    expect(second).toEqual([])

    await ports.finish(B, first[0].id, "failed", new Date())
    expect(await balanceOf(A)).toBe(4)
    await ports.finish(A, first[0].id, "failed", new Date())
    await ports.finish(A, first[0].id, "failed", new Date())
    expect(await balanceOf(A)).toBe(5)
    expect(await balanceOf(B)).toBe(10)
  })

  it("limite horaire : la passe située une heure plus tard n'est pas repoussée par un léger décalage", async () => {
    await pg.exec(`UPDATE client_campaign_recipients SET "attemptAt" = NULL`)
    const c = await create(A, 2, new Date())
    const ports = passPorts()
    const one = (sent: number) => Math.max(0, 1 - sent)
    const start = Date.now()
    expect(await ports.claim(A, c.id, new Date(start), one)).toHaveLength(1)
    expect(await ports.claim(A, c.id, new Date(start + 30 * 60_000), one)).toEqual([])
    expect(await ports.claim(A, c.id, new Date(start + 59 * 60_000), one)).toHaveLength(1)
  })

  it("e-mails : un seul plafond horaire pour toutes les entreprises ; les SMS n'en dépendent pas", async () => {
    await pg.exec(`UPDATE client_campaign_recipients SET "attemptAt" = NULL`)
    const a = await create(A, 2, new Date())
    const b = await create(B, 2, new Date())
    await pg.exec(`UPDATE client_campaigns SET channel = 'email' WHERE id IN (${a.id}, ${b.id})`)
    process.env.CAMPAIGNS_EMAIL_HOURLY_LIMIT = "3"
    try {
      const ports = passPorts()
      expect(await ports.claim(A, a.id, new Date(), () => 100)).toHaveLength(2)
      expect(await ports.claim(B, b.id, new Date(), () => 100)).toHaveLength(1)
      expect(await ports.claim(B, b.id, new Date(), () => 100)).toEqual([])
      const sms = await create(B, 1, new Date())
      expect(await ports.claim(B, sms.id, new Date(), () => 100)).toHaveLength(1)
    } finally {
      delete process.env.CAMPAIGNS_EMAIL_HOURLY_LIMIT
    }
    await cancelScheduledCampaign(A, a.id)
    await cancelScheduledCampaign(B, b.id)
  })

  it("passe : aucune entreprise n'est écartée, les moins récemment servies passent d'abord", async () => {
    await pg.exec(`UPDATE client_campaigns SET status = 'done'; UPDATE client_campaign_recipients SET "attemptAt" = NULL`)
    await pg.exec(`UPDATE sms_credits SET balance = 10`)
    const old =await create(A, 2, new Date())
    for (let i = 0; i < 50; i++) await create(A, 0, new Date())
    const recent = await create(B, 1, new Date())
    const ports = passPorts()
    await ports.claim(A, old.id, new Date(), () => 1)
    const due = await ports.sendingCampaigns()
    expect(due).toHaveLength(52)
    expect(due.map((c) => c.id)).toContain(recent.id)
    expect(due.at(-1)?.id).toBe(old.id)
    expect(due.at(-1)).toMatchObject({ segment: "all" })
    await pg.exec(`UPDATE client_campaigns SET status = 'done'; UPDATE client_campaign_recipients SET "attemptAt" = NULL`)
    await pg.exec(`UPDATE sms_credits SET balance = 10`)
  })

  it("passe : la campagne neuve d'une entreprise déjà servie ne passe pas devant les autres", async () => {
    const first = await create(A, 2, new Date())
    const waiting = await create(B, 1, new Date())
    const ports = passPorts()
    await ports.claim(A, first.id, new Date(), () => 1)
    const fresh = await create(A, 1, new Date())
    const order = (await ports.sendingCampaigns()).map((c) => c.id)
    expect(order.indexOf(waiting.id)).toBeLessThan(order.indexOf(fresh.id))
    await pg.exec(`UPDATE client_campaigns SET status = 'done'; UPDATE client_campaign_recipients SET "attemptAt" = NULL`)
    await pg.exec(`UPDATE sms_credits SET balance = 10`)
  })

  it("historique : un client non relancé est compté et son crédit rendu", async () => {
    const c = await create(A, 2, new Date())
    const ports = passPorts()
    const [claimed] = await ports.claim(A, c.id, new Date(), () => 1)
    await ports.finish(A, claimed.id, "cancelled", new Date(), "no_longer_inactive")
    expect((await listCampaigns(A)).find((x) => x.id === c.id)?.notRelaunched).toBe(1)
    expect(await balanceOf(A)).toBe(9)
    await cancelScheduledCampaign(A, c.id)
    expect(await balanceOf(A)).toBe(10)
  })

  it("SMS : une réservation après clic est attribuée par le téléphone, chez le seul tenant A", async () => {
    const c = await create(A, 1, new Date())
    expect(await recordClickSigned(c.refs[0], makeCampaignToken("c", A, c.refs[0], SECRET))).not.toBeUndefined()
    await pg.exec(`
      INSERT INTO bookings ("companyId", "customerEmail", "customerPhone", status, "createdAt")
      VALUES (1, 'x@ex.fr', '06 12 34 00 00', 'confirmed', now() + interval '1 minute'),
             (2, 'x@ex.fr', '06 12 34 00 00', 'confirmed', now() + interval '1 minute')`)
    expect((await listCampaigns(A)).find((x) => x.id === c.id)?.bookingsFromLink).toBe(1)
    expect((await listCampaigns(B)).find((x) => x.id === c.id)).toBeUndefined()
  })

  it("liens signés : jeton d'un autre tenant refusé ; clic et désinscription limités à A", async () => {
    const c = await create(A, 1, new Date())
    const ref = c.refs[0]
    expect(await unsubscribeSigned(ref, makeCampaignToken("u", B, ref, SECRET))).toEqual({ ok: false })
    expect(await recordClickSigned(ref, makeCampaignToken("c", B, ref, SECRET))).toBeNull()
    expect(await rows(`SELECT 1 FROM client_campaign_unsubscribes`)).toEqual([])

    expect(await unsubscribeSigned(ref, makeCampaignToken("u", A, ref, SECRET))).toMatchObject({ ok: true })
    expect(await rows(`SELECT "companyId" FROM client_campaign_unsubscribes`)).toEqual([{ companyId: A }])
    expect(await passPorts().isUnsubscribed(A, null, "33612340000")).toBe(true)
    expect(await passPorts().isUnsubscribed(B, null, "33612340000")).toBe(false)
  })
})
