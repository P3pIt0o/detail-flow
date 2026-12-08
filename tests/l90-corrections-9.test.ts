import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L90 — SMS offerts du mois attribués avant l'aperçu et la création, et prénom
 * personnalisé dans l'objet des e-mails.
 */
vi.mock("server-only", () => ({}))
const { holder, sms } = vi.hoisted(() => ({
  holder: { db: null as unknown as Record<string, (...a: unknown[]) => unknown> },
  sms: {
    grant: vi.fn(async (_companyId: number) => false),
    allocate: vi.fn(async (_companyId: number) => ({ ok: true })),
  },
}))
vi.mock("@/lib/db", () => ({
  db: new Proxy({}, { get: (_t, key: string) => holder.db[key].bind(holder.db) }),
}))
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn(async () => ({ ok: true })) }))
vi.mock("@/lib/sms/send", () => ({
  sendSms: vi.fn(async () => ({ ok: true })),
  tenantHasSmsSubAccount: vi.fn(async () => true),
  allocateDeltaToTenant: sms.allocate,
}))
vi.mock("@/lib/sms/credits", () => ({ ensureMonthlySmsGrant: sms.grant }))

import { createPorts } from "@/lib/campaigns/store"
import { newRecipientRef } from "@/lib/campaigns/tokens"
import { runCampaignPass, type PassPorts } from "@/lib/campaigns/engine"

const A = 1
const B = 2
let pg: PGlite

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text, slug text, timezone text DEFAULT 'Europe/Paris', email text, status text DEFAULT 'ACTIVE');
    CREATE TABLE sms_credits (id serial PRIMARY KEY, "companyId" int UNIQUE, balance int NOT NULL DEFAULT 0, "updatedAt" timestamp DEFAULT now());
    INSERT INTO companies (name, slug) VALUES ('A', 'a'), ('B', 'b');
    INSERT INTO sms_credits ("companyId", balance) VALUES (1, 0), (2, 0);
  `)
  await pg.exec(readFileSync(join(process.cwd(), "scripts/l90-campagnes-migration.sql"), "utf8"))
  holder.db = drizzle(pg) as never
})

const balanceOf = async (id: number) =>
  (await pg.query<{ balance: number }>(`SELECT balance FROM sms_credits WHERE "companyId" = ${id}`)).rows[0].balance

/** Nouveau mois : l'attribution crédite 20 SMS une seule fois par entreprise. */
function newMonth() {
  const done = new Set<number>()
  sms.grant.mockReset()
  sms.grant.mockImplementation(async (id: number) => {
    if (done.has(id)) return false
    done.add(id)
    await pg.exec(`UPDATE sms_credits SET balance = balance + 20 WHERE "companyId" = ${id}`)
    return true
  })
}

describe("L90 — SMS offerts du mois", () => {
  it("aperçu : le solde compte les SMS du mois, alloués au sous-compte, pour ce tenant seulement", async () => {
    newMonth()
    sms.allocate.mockClear()
    expect(await createPorts().balance(A)).toBe(20)
    expect(sms.allocate).toHaveBeenCalledWith(A)
    expect(await balanceOf(B)).toBe(0)
  })

  it("création sans aperçu préalable : les SMS du mois sont attribués avant le débit", async () => {
    newMonth()
    const res = await createPorts().persist({
      companyId: B,
      createdByUserId: null,
      draft: { segment: "all", serviceId: null, channel: "sms", subject: null, body: "Bonjour", scheduledAt: new Date() },
      serviceName: null,
      creditsNeeded: 1,
      recipients: [
        { ref: newRecipientRef(), contactKey: "33611111111", email: null, phone: "33611111111", name: "Camille", smsText: "Bonjour", creditsHeld: 1 },
      ],
    })
    expect(res.ok).toBe(true)
    expect(await balanceOf(B)).toBe(19)
  })

  it("attribution en échec : le solde existant reste lisible", async () => {
    sms.grant.mockReset()
    sms.grant.mockRejectedValue(new Error("panne"))
    expect(await createPorts().balance(B)).toBe(19)
  })
})

describe("L90 — objet personnalisé", () => {
  async function subjectFor(subject: string | null, name: string) {
    const sendEmail = vi.fn(async (_args: { subject: string }) => ({ ok: true }))
    const ports: PassPorts = {
      enabled: () => true,
      schemaReady: async () => true,
      markStale: async () => 0,
      activateDue: async () => 0,
      sendingCampaigns: async () => [{ id: 1, companyId: A, channel: "email", subject, body: "Bonjour" }],
      canUse: async () => true,
      company: async () => ({ name: "Lavage A", timezone: "Europe/Paris", slug: "a" }),
      cancelCampaign: async () => {},
      claim: async () => [{ id: 1, ref: newRecipientRef(), email: "c@ex.fr", phone: null, name, smsText: null, creditsHeld: 0 }],
      isUnsubscribed: async () => false,
      linkContext: () => ({ base: "https://www.detailflow.fr", secret: "x".repeat(40) }),
      sendEmail,
      sendSms: async () => ({ ok: true }),
      finish: async () => {},
      completeIfDrained: async () => {},
    }
    await runCampaignPass(new Date("2026-11-27T10:00:00Z"), ports)
    return sendEmail.mock.calls[0][0].subject
  }

  it("{prénom} dans l'objet est remplacé", async () => {
    expect(await subjectFor("{prénom}, on vous attend", "Camille Martin")).toBe("Camille, on vous attend")
  })

  it("sans prénom : ni accolades ni virgule en tête ; objet vide = nom de l'entreprise", async () => {
    expect(await subjectFor("{prénom}, on vous attend", "")).toBe("on vous attend")
    expect(await subjectFor("{prénom}", "")).toBe("Lavage A")
    expect(await subjectFor(null, "Camille")).toBe("Lavage A")
  })
})
