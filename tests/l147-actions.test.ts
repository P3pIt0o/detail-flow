import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/** L147 — réponse d'un prospect en une touche : gérant seul, tenant B sans effet sur A, relance stoppée. */
const { holder } = vi.hoisted(() => ({ holder: { db: null as unknown, companyId: 1, role: "OWNER" } }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
  pool: {},
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async (roles?: string[]) => {
    if (roles && !roles.includes(holder.role)) throw new Error("NEXT_NOT_FOUND")
    return { tenant: { id: holder.companyId, timezone: "Europe/Paris", customSiteKey: null }, role: holder.role }
  },
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn() }))

import { answerOutreachAction } from "@/app/admin/(dashboard)/flow/plan-actions"
import { dueFollowUps, listOutreach, runCompanyOutreach } from "@/lib/flow/agent/outreach"

const A = 1
const B = 2
let pg: PGlite

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`CREATE TABLE companies (id serial PRIMARY KEY, name text DEFAULT 'Garage', city text, timezone text); CREATE TABLE services (id serial PRIMARY KEY, "companyId" integer);
    CREATE TABLE settings (id serial PRIMARY KEY, "companyId" integer, "businessName" text, "businessEmail" text, "businessAddress" text, review_request_enabled boolean DEFAULT false, "updatedAt" timestamp);
    CREATE TABLE leads (id serial PRIMARY KEY, "companyId" integer, status text, "contactName" text DEFAULT 'Garage', "contactedAt" timestamp, "lostAt" timestamp, "updatedAt" timestamp DEFAULT now());
    INSERT INTO companies DEFAULT VALUES; INSERT INTO companies DEFAULT VALUES; INSERT INTO settings ("companyId") VALUES (1), (2);`)
  await pg.exec(readFileSync("scripts/flow-automatisations-migration.sql", "utf8"))
  await pg.exec(readFileSync("scripts/flow-agent-migration.sql", "utf8"))
  await pg.exec(readFileSync("scripts/flow-missions-migration.sql", "utf8"))
  holder.db = drizzle(pg)
})
afterAll(async () => {
  await pg.close()
})
beforeEach(async () => {
  holder.companyId = A
  holder.role = "OWNER"
  await pg.exec(`DELETE FROM flow_outreach; DELETE FROM leads; DELETE FROM flow_outreach_opt_outs`)
  await pg.exec(`INSERT INTO leads (id, "companyId", status) VALUES (1, 1, 'CONTACTED'), (2, 1, 'CONTACTED')`)
  await pg.exec(`INSERT INTO flow_outreach (id, "companyId", "leadId", angle, email, email_hash, step, status, approved, sent_day, sent_at) VALUES
    (50, 1, 1, 'repair_shops', 'c@x.fr', 'h1', 1, 'sent', true, '2026-11-20', '2026-11-20 10:00'),
    (51, 1, 2, 'repair_shops', 'd@x.fr', 'h2', 1, 'sent', true, '2026-11-20', '2026-11-20 10:00')`)
})

const row = async (id: number) => (await pg.query<{ answer: string | null; replied_at: string | null }>(`SELECT answer, replied_at FROM flow_outreach WHERE id = ${id}`)).rows[0]
const status = async (id: number) => (await pg.query<{ status: string }>(`SELECT status FROM leads WHERE id = ${id}`)).rows[0].status

describe("L147 — réponses des prospects", () => {
  it("un employé est refusé", async () => {
    holder.role = "EMPLOYEE"
    await expect(answerOutreachAction(50, "interested")).rejects.toThrow("NEXT_NOT_FOUND")
  })

  it("tenant B ne modifie rien chez le tenant A", async () => {
    holder.companyId = B
    expect((await answerOutreachAction(50, "not_interested")).ok).toBe(false)
    expect(await row(50)).toEqual({ answer: null, replied_at: null })
    expect(await status(1)).toBe("CONTACTED")
  })

  it("valeur invalide ou identifiant invalide refusés", async () => {
    expect((await answerOutreachAction(50, "peut-etre")).ok).toBe(false)
    expect((await answerOutreachAction(-1, "interested")).ok).toBe(false)
    expect((await answerOutreachAction(1.5, "interested")).ok).toBe(false)
    expect(await row(50)).toEqual({ answer: null, replied_at: null })
  })

  it("une réponse est notée et stoppe la relance (aucune 2e ligne ne se crée)", async () => {
    expect((await answerOutreachAction(50, "call_back")).ok).toBe(true)
    const r = await row(50)
    expect(r.answer).toBe("call_back")
    expect(r.replied_at).not.toBeNull()
    expect(await status(1)).toBe("CONTACTED")
    const rows = await listOutreach(A)
    expect(dueFollowUps(rows, "2026-12-10", "Europe/Paris", true).map((f) => f.id)).toEqual([51])
    // La passe d'envoi n'insère aucune relance pour la fiche qui a répondu.
    await pg.exec(`UPDATE settings SET "businessEmail" = 'pro@garage.fr'`)
    await runCompanyOutreach(A, new Date("2026-12-10T10:00:00Z"), { env: {}, findEmail: async () => null, send: async () => ({ ok: true }) }).catch(() => 0)
    expect((await pg.query(`SELECT 1 FROM flow_outreach WHERE "leadId" = 1 AND step = 2`)).rows).toHaveLength(0)
  })

  it("« pas intéressé » passe le prospect à Perdu seulement s'il est encore Contacté", async () => {
    await pg.exec(`UPDATE leads SET status = 'CLIENT' WHERE id = 2`)
    expect((await answerOutreachAction(50, "not_interested")).ok).toBe(true)
    expect((await answerOutreachAction(51, "not_interested")).ok).toBe(true)
    expect(await status(1)).toBe("LOST")
    expect(await status(2)).toBe("CLIENT")
  })

  it("« intéressé » ne change pas le statut du prospect", async () => {
    expect((await answerOutreachAction(50, "interested")).ok).toBe(true)
    expect(await status(1)).toBe("CONTACTED")
    expect((await row(50)).answer).toBe("interested")
  })

  it("désinscrit : jamais relancé (non-régression)", async () => {
    await pg.exec(`UPDATE settings SET "businessEmail" = 'pro@garage.fr'`)
    await pg.exec(`INSERT INTO flow_outreach_opt_outs (email_hash) VALUES ('h2')`)
    const send = vi.fn(async () => ({ ok: true as const }))
    // Mardi 10 h à Paris, 20 jours après l'envoi : la relance se prépare, mais l'adresse désinscrite est écartée.
    await runCompanyOutreach(A, new Date("2026-12-08T09:00:00Z"), { env: { FLOW_OUTREACH_DOMAIN: "p.example.fr", EMAIL_FROM: "R <c@example.fr>", BETTER_AUTH_SECRET: "s", NEXT_PUBLIC_SITE_URL: "https://a.fr" }, findEmail: async () => null, send }).catch(() => 0)
    expect(send.mock.calls.every((c: unknown[]) => (c[0] as { to: string }).to !== "d@x.fr")).toBe(true)
  })
})
