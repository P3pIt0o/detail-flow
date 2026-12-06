import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L90 — désinscrits des relances Flow exclus des campagnes, et « non relancés » /
 * désinscrits hors quota horaire. SQL réel sur PostgreSQL en mémoire (PGlite).
 */
vi.mock("server-only", () => ({}))
const { holder } = vi.hoisted(() => ({ holder: { db: null as unknown as Record<string, (...a: unknown[]) => unknown> } }))
vi.mock("@/lib/db", () => ({
  db: new Proxy({}, { get: (_t, key: string) => holder.db[key].bind(holder.db) }),
}))
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn(async () => ({ ok: true })) }))
vi.mock("@/lib/sms/send", () => ({ sendSms: vi.fn(async () => ({ ok: true })) }))

import { createPorts, passPorts } from "@/lib/campaigns/store"
import { newRecipientRef } from "@/lib/campaigns/tokens"

const A = 1
const B = 2
let pg: PGlite

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text, slug text, timezone text DEFAULT 'Europe/Paris', email text, status text DEFAULT 'ACTIVE');
    CREATE TABLE sms_credits (id serial PRIMARY KEY, "companyId" int UNIQUE, balance int NOT NULL DEFAULT 0, "updatedAt" timestamp DEFAULT now());
    INSERT INTO companies (name, slug) VALUES ('A', 'a'), ('B', 'b');
    INSERT INTO sms_credits ("companyId", balance) VALUES (1, 10), (2, 10);
  `)
  await pg.exec(readFileSync(join(process.cwd(), "scripts/l90-campagnes-migration.sql"), "utf8"))
  holder.db = drizzle(pg) as never
})

const rows = async <T>(q: string) => (await pg.query<T>(q)).rows

describe("L90 — désinscriptions Flow", () => {
  it("table Flow absente : aucun désinscrit Flow, aucune erreur", async () => {
    expect(await createPorts().unsubscribed(A)).toEqual({ emails: new Set(), phones: new Set() })
    expect(await passPorts().isUnsubscribed(A, "x@ex.fr", "33612345678")).toBe(false)
  })

  it("e-mail et mobile désinscrits chez A exclus chez A, jamais chez B", async () => {
    await pg.exec(`
      CREATE TABLE flow_opt_outs ("companyId" int, contact text);
      INSERT INTO flow_opt_outs VALUES (1, 'stop@ex.fr'), (1, 'tel:33611111111');
    `)
    const a = await createPorts().unsubscribed(A)
    expect([...a.emails]).toEqual(["stop@ex.fr"])
    expect([...a.phones]).toEqual(["33611111111"])
    expect(await createPorts().unsubscribed(B)).toEqual({ emails: new Set(), phones: new Set() })

    const p = passPorts()
    expect(await p.isUnsubscribed(A, "stop@ex.fr", null)).toBe(true)
    expect(await p.isUnsubscribed(A, null, "33611111111")).toBe(true)
    expect(await p.isUnsubscribed(A, "autre@ex.fr", "33622222222")).toBe(false)
    expect(await p.isUnsubscribed(B, "stop@ex.fr", "33611111111")).toBe(false)
  })
})

describe("L90 — quota horaire", () => {
  it("« non relancé » et désinscrit : attemptAt remis à NULL ; envoyé : conservé", async () => {
    const refs = [newRecipientRef(), newRecipientRef(), newRecipientRef()]
    const created = await createPorts().persist({
      companyId: A,
      createdByUserId: null,
      draft: { segment: "all", serviceId: null, channel: "email", subject: "Objet", body: "Bonjour", scheduledAt: new Date() },
      serviceName: null,
      creditsNeeded: 0,
      recipients: refs.map((ref, i) => ({
        ref,
        contactKey: `c${i}@ex.fr`,
        email: `c${i}@ex.fr`,
        phone: null,
        name: "Camille",
        smsText: null,
        creditsHeld: 0,
      })),
    })
    if (!created.ok) throw new Error(created.reason)
    const p = passPorts()
    const now = new Date()
    const batch = await p.claim(A, created.campaignId, now, () => 10)
    const [first, second, third] = [...batch].sort((x, y) => x.id - y.id)
    await p.finish(A, first.id, "cancelled", now, "no_longer_inactive")
    await p.finish(A, second.id, "unsubscribed", now)
    await p.finish(A, third.id, "sent", now)
    const after = await rows<{ status: string; attempted: boolean }>(
      `SELECT status, "attemptAt" IS NOT NULL AS attempted FROM client_campaign_recipients WHERE "campaignId" = ${created.campaignId} ORDER BY id`,
    )
    expect(after).toEqual([
      { status: "cancelled", attempted: false },
      { status: "unsubscribed", attempted: false },
      { status: "sent", attempted: true },
    ])
  })
})
