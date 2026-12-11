import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/** L153 — passe du cron sur une base en mémoire : heure apprise de l'alerte pluie et file au rythme. Envoi simulé. */
const h = vi.hoisted(() => ({ db: null as unknown, deliver: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return h.db
  },
}))
vi.mock("@/lib/notifications/runtime", () => ({ notificationsRuntimeEnabled: () => true }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/flow/automation/send", () => ({ deliverFlowMessage: h.deliver, deliverErrorLabel: () => "" }))

import { runFlowAutomations } from "@/lib/flow/automation/run"
import { hasRecentFollowup } from "@/lib/flow/automation/store"
import { listWeatherOutcomes } from "@/lib/flow/engine/store"

const A = 1
const B = 2
const MORNING = new Date("2026-12-07T10:00:00Z") // 11 h à Paris
const EVENING = new Date("2026-12-07T16:30:00Z") // 17 h 30
let pg: PGlite

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text, slug text, timezone text DEFAULT 'Europe/Paris', city text, status text DEFAULT 'ACTIVE');
    CREATE TABLE services (id serial PRIMARY KEY, "companyId" int);
    CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" int, location_type text);
    CREATE TABLE settings (id serial PRIMARY KEY, "companyId" int, review_request_enabled boolean DEFAULT false);
    INSERT INTO companies (name, slug) VALUES ('A', 'a'), ('B', 'b');
  `)
  await pg.exec(readFileSync("scripts/flow-automatisations-migration.sql", "utf8"))
  await pg.exec(readFileSync("scripts/flow-agent-migration.sql", "utf8"))
  h.db = drizzle(pg)
})
afterAll(async () => {
  await pg.close()
})
beforeEach(async () => {
  await pg.exec(`TRUNCATE flow_messages, flow_agent_settings, flow_automation_settings, flow_reschedules;
    INSERT INTO flow_automation_settings ("companyId", followups_enabled) VALUES (1, false), (2, false);
    INSERT INTO flow_agent_settings ("companyId", modes) VALUES (1, '{"weather":"auto"}'), (2, '{"weather":"auto"}')`)
  h.deliver.mockReset()
  h.deliver.mockResolvedValue({ ok: true })
})

const proposal = (companyId: number) =>
  pg.exec(`INSERT INTO flow_messages ("companyId", event_key, kind, status, payload)
    VALUES (${companyId}, 'w', 'weather', 'proposed', '{"date":"2026-12-08","time":"10:00"}')`)

/** 5 messages en fin de journée suivis d'un décalage, 5 le matin sans suite. */
const history = () =>
  pg.exec(`
    INSERT INTO flow_messages ("companyId", event_key, kind, status, "bookingId", sent_at)
    SELECT 1, 'h' || i, 'weather', 'sent', i, date_trunc('day', now()) - interval '10 days' + (CASE WHEN i <= 5 THEN 17 ELSE 9 END) * interval '1 hour'
    FROM generate_series(1, 10) i;
    INSERT INTO flow_reschedules ("companyId", "bookingId", token_hash, old_date, old_time, slots, status, expires_at)
    SELECT 1, i, 't' || i, '2026-11-01', '10:00', '[]', 'chosen', now() FROM generate_series(1, 5) i;
    INSERT INTO flow_reschedules ("companyId", "bookingId", token_hash, old_date, old_time, slots, status, expires_at)
    SELECT 2, i, 'b' || i, '2026-11-01', '10:00', '[]', 'chosen', now() FROM generate_series(6, 10) i`)

const sentTo = () => h.deliver.mock.calls.map((c) => c[0])

describe("L153 — heure apprise de l'alerte pluie", () => {
  it("mesure : seuls les décalages de l'entreprise comptent", async () => {
    await history()
    expect((await listWeatherOutcomes(A)).filter((o) => o.ok)).toHaveLength(5)
    expect(await listWeatherOutcomes(B)).toEqual([])
  })

  it("attend l'heure apprise, puis envoie ; sans données chez B, rien ne change", async () => {
    await history()
    await proposal(A)
    await proposal(B)
    await runFlowAutomations(MORNING)
    expect(sentTo()).toEqual([B])
    h.deliver.mockClear()
    await runFlowAutomations(EVENING)
    expect(sentTo()).toContain(A)
  })
})

describe("L153 — relance au rythme en file", () => {
  const queued = (companyId: number, dueBy = "2026-12-20") =>
    pg.exec(`INSERT INTO flow_messages ("companyId", event_key, kind, status, reason, contact, payload)
      VALUES (${companyId}, 'r', 'followup', 'queued', 'no_slot', 'julie@x.fr', '{"rhythm":true,"dueBy":"${dueBy}"}')`)
  const status = async (companyId: number) =>
    (await pg.query<{ status: string }>(`SELECT status FROM flow_messages WHERE "companyId" = ${companyId}`)).rows[0].status

  it("le pro quitte « Automatique » : elle redevient une proposition ; chez B resté en automatique, rien ne bouge", async () => {
    await pg.exec(`UPDATE flow_automation_settings SET followups_enabled = true, followups_auto_send = true WHERE "companyId" = 2;
      UPDATE flow_agent_settings SET modes = '{"rhythm":"auto"}' WHERE "companyId" = 2`)
    await queued(A)
    await queued(B)
    await runFlowAutomations(new Date("2026-12-07T22:00:00Z")) // la nuit : aucun envoi
    expect(await status(A)).toBe("proposed")
    expect(await status(B)).toBe("queued")
  })

  it("périmée en file : elle ne bloque plus les autres relances", async () => {
    await queued(A, "2026-12-01")
    expect(await hasRecentFollowup(A, "julie@x.fr", MORNING, 30)).toBe(false)
  })
})
