import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/** L137 — réglages « Ce que Flow fait pour moi » et pause, sur PostgreSQL en mémoire avec les vraies migrations. */
const { holder } = vi.hoisted(() => ({ holder: { db: null as unknown } }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))

import { resolveModes, normalizeKnobs, DEFAULT_KNOBS } from "@/lib/flow/agent/settings"
import { deliverFlowMessage } from "@/lib/flow/automation/send"
import { sendSeasonOffer } from "@/lib/flow/automation/run"
import { agentGate, agentSchemaReady,getAgentSettings, pausedCompanyIds, saveKnob, saveMode, setPaused } from "@/lib/flow/agent/settings-store"

const A = 1
const B = 2
let pg: PGlite

const legacy = {
  weatherEnabled: true,
  followupsEnabled: true,
  followupsAutoSend: false,
  reviewRequestEnabled: false,
  prospectingAllowed: true,
}

describe("L137 — modes par défaut", () => {
  it("sans réglage : tout est « Flow me demande avant »", () => {
    expect(new Set(Object.values(resolveModes({}, legacy)))).toEqual(new Set(["ask"]))
  })

  it("conserve les consentements déjà donnés ou retirés", () => {
    const m = resolveModes({}, { ...legacy, followupsAutoSend: true, reviewRequestEnabled: true, weatherEnabled: false, prospectingAllowed: false })
    expect(m).toMatchObject({ followups: "auto", reviews: "auto", weather: "off", prospecting: "off" })
  })

  it("un réglage existant coupé ailleurs l'emporte sur le mode enregistré", () => {
    const m = resolveModes({ followups: "auto", weather: "auto", reviews: "auto" }, { ...legacy, followupsEnabled: false, weatherEnabled: false })
    expect(m).toMatchObject({ followups: "off", weather: "off", reviews: "ask" })
  })

  it("les valeurs inconnues sont ignorées et les réglages chiffrés bornés", () => {
    expect(resolveModes({ instagram: "n'importe" as never }, legacy).instagram).toBe("ask")
    expect(normalizeKnobs({ perDay: 500, slots: 1 })).toEqual({ ...DEFAULT_KNOBS })
    expect(normalizeKnobs({ perDay: 4 }).perDay).toBe(4)
  })
})

describe("L137 — enregistrement", () => {
  beforeAll(async () => {
    pg = new PGlite()
    await pg.exec(`
      CREATE TABLE companies (id serial PRIMARY KEY);
      CREATE TABLE services (id serial PRIMARY KEY, "companyId" integer);
      CREATE TABLE settings (id serial PRIMARY KEY, "companyId" integer, review_request_enabled boolean NOT NULL DEFAULT false, "updatedAt" timestamp);
      INSERT INTO companies DEFAULT VALUES; INSERT INTO companies DEFAULT VALUES;
      INSERT INTO settings ("companyId") VALUES (1), (2);`)
    await pg.exec(readFileSync("scripts/flow-automatisations-migration.sql", "utf8"))
    holder.db = drizzle(pg)
  })
  afterAll(async () => {
    await pg.close()
  })

  it("sans la migration : rien n'est prêt et personne n'est en pause", async () => {
    expect(await agentSchemaReady()).toBe(false)
    expect(await pausedCompanyIds()).toEqual(new Set())
  })

  describe("avec la migration", () => {
    beforeAll(async () => {
      const sql = readFileSync("scripts/flow-agent-migration.sql", "utf8")
      await pg.exec(sql)
      await pg.exec(sql) // idempotente
    })
    beforeEach(async () => {
      await pg.exec(`DELETE FROM flow_agent_settings; DELETE FROM flow_automation_settings;
        UPDATE settings SET review_request_enabled = false`)
    })

    it("la pause et les modes d'une entreprise ne touchent pas l'autre", async () => {
      await setPaused(A, true)
      await saveMode(A, "prospecting", "auto")
      await saveKnob(A, "perDay", 3)
      expect(await pausedCompanyIds()).toEqual(new Set([A]))
      const b = await getAgentSettings(B, true)
      expect(b.paused).toBe(false)
      expect(b.modes.prospecting).toBe("ask")
      expect(b.knobs.perDay).toBe(10)
      const a = await getAgentSettings(A, true)
      expect(a).toMatchObject({ paused: true, modes: { prospecting: "auto" }, knobs: { perDay: 3 } })
    })

    it("les relances, la météo et les avis pilotent les réglages déjà en place", async () => {
      await saveMode(A, "followups", "auto")
      await saveMode(A, "weather", "off")
      await saveMode(A, "reviews", "auto")
      const legacyRow = await pg.query<{ weather_enabled: boolean; followups_auto_send: boolean }>(
        `SELECT weather_enabled, followups_auto_send FROM flow_automation_settings WHERE "companyId" = 1`,
      )
      expect(legacyRow.rows[0]).toEqual({ weather_enabled: false, followups_auto_send: true })
      const reviews = await pg.query<{ id: number }>(`SELECT "companyId" AS id FROM settings WHERE review_request_enabled`)
      expect(reviews.rows.map((r) => r.id)).toEqual([A])
      expect((await getAgentSettings(A, true)).modes).toMatchObject({ followups: "auto", weather: "off", reviews: "auto" })
      await saveMode(A, "followups", "off")
      expect((await getAgentSettings(A, true)).modes.followups).toBe("off")
    })

    it("en pause, un message en file ne part pas et reste en file", async () => {
      await pg.exec(`DELETE FROM flow_messages;
        INSERT INTO flow_messages (id, "companyId", event_key, kind, status) VALUES (900, 1, 'e', 'followup', 'queued')`)
      await setPaused(A, true)
      expect(await deliverFlowMessage(A, 900, ["queued"], ["followup"])).toMatchObject({ ok: false, reason: "paused" })
      const row = await pg.query<{ status: string }>(`SELECT status FROM flow_messages WHERE id = 900`)
      expect(row.rows[0].status).toBe("queued")
      expect((await agentGate(B)).paused).toBe(false)
    })

    it("en pause, l'offre de saison n'est pas annoncée comme envoyée et reste à valider", async () => {
      await pg.exec(`DELETE FROM flow_messages;
        INSERT INTO flow_messages (id, "companyId", event_key, kind, status) VALUES (901, 1, 's', 'season_offer', 'proposed')`)
      await setPaused(A, true)
      expect(await sendSeasonOffer(A, 901, 1, "")).toEqual({ ok: false, message: "Flow est en pause : rien n'est envoyé." })
      const row = await pg.query<{ status: string }>(`SELECT status FROM flow_messages WHERE id = 901`)
      expect(row.rows[0].status).toBe("proposed")
    })

    it("refuse un mode, un réglage ou une valeur inconnus", async () => {
      expect((await saveMode(A, "x" as never, "auto")).ok).toBe(false)
      expect((await saveMode(A, "plan", "toujours" as never)).ok).toBe(false)
      expect((await saveKnob(A, "perDay", 11)).ok).toBe(false)
      expect((await saveKnob(A, "constructor" as never, 1)).ok).toBe(false)
    })
  })
})
