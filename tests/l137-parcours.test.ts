import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/** L137 — parcours complet de la passe : plan du lundi, validation, envois, résumé, tenant B intact. */
const { holder } = vi.hoisted(() => ({ holder: { db: null as unknown } }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
  pool: {},
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn() }))
vi.mock("@/lib/flow/server", () => ({ getFlowProfile: async () => null }))
vi.mock("@/lib/flow/social/store", () => ({ getAccount: async () => null }))
vi.mock("@/lib/flow/memory/store", () => ({ getMemory: async () => null, saveMemory: async () => true }))
vi.mock("@/lib/flow/prospects-store", () => ({ loadProspectSetup: async () => ({ catalog: [] }) }))

import { runFlowAgent } from "@/lib/flow/agent/run"
import { acceptPlan, currentPlan, loadDigest, trackFollowups, weekReview } from "@/lib/flow/agent/service"
import { saveMode } from "@/lib/flow/agent/settings-store"
import type { OutreachDeps } from "@/lib/flow/agent/outreach"

const ENV = { FLOW_OUTREACH_DOMAIN: "pro.example-envois.fr", EMAIL_FROM: "R <contact@example-resa.fr>", BETTER_AUTH_SECRET: "s", NEXT_PUBLIC_SITE_URL: "https://app.example.fr" }
// Lundi 10 h à Paris.
const MONDAY = new Date("2026-12-07T09:00:00Z")
const sent: string[] = []
const deps: OutreachDeps = {
  env: ENV,
  findEmail: async (w) => `contact@${new URL(w).hostname}`,
  send: async (m) => (sent.push(m.to), { ok: true }),
}
let pg: PGlite

beforeAll(async () => {
  Object.assign(process.env, ENV, { NOTIFICATIONS_ENABLED: "true" })
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text, slug text, timezone text, city text, status text);
    CREATE TABLE services (id serial PRIMARY KEY, "companyId" integer);
    CREATE TABLE settings (id serial PRIMARY KEY, "companyId" integer, "businessName" text, "businessEmail" text, "businessAddress" text, review_request_enabled boolean DEFAULT false, "updatedAt" timestamp);
    CREATE TABLE leads (id serial PRIMARY KEY, "companyId" integer, status text DEFAULT 'NEW', source text DEFAULT 'FLOW', "contactName" text, email text,
      "contactedAt" timestamp, "nextFollowUpAt" timestamp, "sourceMetadata" jsonb, "updatedAt" timestamp);
    CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" integer, status text, "customerEmail" text, "createdAt" timestamp DEFAULT now());
    INSERT INTO companies (name, slug, timezone, status) VALUES ('A', 'a', 'Europe/Paris', 'ACTIVE'), ('B', 'b', 'Europe/Paris', 'ACTIVE');
    INSERT INTO settings ("companyId", "businessEmail") VALUES (1, 'pro-a@example.fr'), (2, 'pro-b@example.fr');
    INSERT INTO leads ("companyId", "contactName", "sourceMetadata") VALUES (1, 'Garage Martin', '{"category":"repair_shops","website":"https://martin.fr"}');`)
  await pg.exec(readFileSync("scripts/flow-automatisations-migration.sql", "utf8"))
  await pg.exec(readFileSync("scripts/flow-agent-migration.sql", "utf8"))
  holder.db = drizzle(pg)
})
afterAll(async () => {
  await pg.close()
})

describe("L137 — parcours", () => {
  it("le plan est proposé le lundi ; rien ne part avant validation et autorisation", async () => {
    await runFlowAgent(MONDAY, deps)
    const plan = (await currentPlan(1, MONDAY, "Europe/Paris"))!
    expect(plan.status).toBe("proposed")
    expect(plan.data.actions.map((a) => a.angle)).toContain("repair_shops")
    expect(sent).toEqual([])
  })

  it("validé et « Flow s'en occupe » : l'e-mail part, le résumé et le bilan le disent, B reste intact", async () => {
    const plan = (await currentPlan(1, MONDAY, "Europe/Paris"))!
    expect(await acceptPlan(1, plan.id, [], MONDAY)).toBe(true)
    await saveMode(1, "prospecting", "auto")
    await runFlowAgent(MONDAY, deps)
    await runFlowAgent(MONDAY, deps)
    expect(sent).toEqual(["contact@martin.fr"])
    const after = (await currentPlan(1, MONDAY, "Europe/Paris"))!
    expect(after.data.actions.find((a) => a.angle === "repair_shops")!.executedAt).not.toBeNull()
    expect((await loadDigest(1, MONDAY, after)).sentence).toBe("Depuis hier, j'ai contacté 1 prospect.")
    expect(await weekReview(1, after, MONDAY)).toMatch(/^Cette semaine : 1 prospect contacté, 0 réponse, 0 rendez-vous\./)
    await trackFollowups(1, after, MONDAY)
    expect((await loadDigest(2, MONDAY, null)).sentence).toBeNull()
    expect((await pg.query(`SELECT 1 FROM flow_outreach WHERE "companyId" = 2`)).rows).toEqual([])
  })

  it("M3 : « auto » sans plan validé ne prépare ni n'envoie rien pour l'entreprise B", async () => {
    await saveMode(2, "prospecting", "auto")
    const before = sent.length
    await runFlowAgent(MONDAY, deps)
    expect(sent.length).toBe(before)
    expect((await pg.query(`SELECT 1 FROM flow_outreach WHERE "companyId" = 2`)).rows).toEqual([])
  })

  it("M5 : le repli sur l'e-mail du propriétaire est lu par entreprise", () => {
    const src = readFileSync("lib/booking/reschedule.ts", "utf8")
    expect(src).toMatch(/SELECT email FROM companies WHERE id = \$\{companyId\}/)
  })
})
