import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/** L147 — « Ce que Flow vous a rapporté » : vraies données seulement, tenant B ne voit rien de A. */
const { holder } = vi.hoisted(() => ({ holder: { db: null as unknown } }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
  pool: {},
}))
vi.mock("@/lib/flow/prospects-store", () => ({ loadProspectSetup: async () => ({ catalog: [] }) }))
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn() }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))

import { buildResults } from "@/lib/flow/agent/missions"
import { getAgentPack } from "@/lib/flow/agent/pack"
import { loadMission, loadResultCounts, loadResults } from "@/lib/flow/agent/results"

const pack = getAgentPack()
const zero = { followupBookings: 0, followupCents: null, savedFromRain: 0, partners: 0, partnerMeetings: 0, priceChanges: 0 }
const NOW = new Date("2026-12-10T10:00:00Z")
let pg: PGlite

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`CREATE TABLE companies (id serial PRIMARY KEY, name text DEFAULT 'G', city text, timezone text); CREATE TABLE services (id serial PRIMARY KEY, "companyId" integer);
    CREATE TABLE leads (id serial PRIMARY KEY, "companyId" integer, status text, source text DEFAULT 'FLOW', "contactName" text, phone text, "contactedAt" timestamp, "lostAt" timestamp, "convertedAt" timestamp, "appointmentBookedAt" timestamp, "updatedAt" timestamp DEFAULT now(), "sourceMetadata" jsonb);
    CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" integer, "customerEmail" text, status text DEFAULT 'confirmed', "totalCents" integer DEFAULT 0, "createdAt" timestamp DEFAULT now());
    CREATE TABLE flow_price_changes (id serial PRIMARY KEY, "companyId" integer, applied_at timestamp DEFAULT now(), undone_at timestamp);
    INSERT INTO companies DEFAULT VALUES; INSERT INTO companies DEFAULT VALUES;`)
  await pg.exec(readFileSync("scripts/flow-automatisations-migration.sql", "utf8"))
  await pg.exec(readFileSync("scripts/flow-agent-migration.sql", "utf8"))
  await pg.exec(readFileSync("scripts/flow-missions-migration.sql", "utf8"))
  holder.db = drizzle(pg)
  // Tenant A : 2 rendez-vous de clients relancés (hors annulé), 1 réservation hors relance, 1 changement de prix annulé + 1 gardé.
  await pg.exec(`
    INSERT INTO flow_messages ("companyId", event_key, kind, status, recipient_email, sent_at) VALUES (1, 'e1', 'followup', 'sent', 'a@x.fr', '2026-12-05 10:00'), (1, 'e2', 'followup', 'sent', 'b@x.fr', '2026-12-05 10:00'), (1, 'e3', 'followup', 'sent', 'c@x.fr', '2026-12-05 10:00');
    INSERT INTO bookings ("companyId", "customerEmail", status, "totalCents", "createdAt") VALUES
      (1, 'A@x.fr', 'confirmed', 9000, '2026-12-06'), (1, 'b@x.fr', 'confirmed', 15000, '2026-12-07'),
      (1, 'c@x.fr', 'cancelled', 5000, '2026-12-07'), (1, 'z@x.fr', 'confirmed', 7000, '2026-12-07'),
      (1, 'a@x.fr', 'confirmed', 4000, '2026-12-01');
    INSERT INTO flow_reschedules ("companyId", "bookingId", token_hash, old_date, old_time, slots, status, chosen_at, expires_at)
      VALUES (1, 1, 't1', '2026-12-08', '10:00', '[]', 'chosen', '2026-12-07', now()), (1, 2, 't2', '2026-12-08', '11:00', '[]', 'proposed', NULL, now()),
             (1, 3, 't3', '2026-10-01', '11:00', '[]', 'chosen', '2026-10-01', now());
    INSERT INTO flow_price_changes ("companyId", applied_at, undone_at) VALUES (1, '2026-12-08', NULL), (1, '2026-12-08', '2026-12-09');
    INSERT INTO leads ("companyId", status, "contactName", "convertedAt", "appointmentBookedAt", "sourceMetadata") VALUES (1, 'CLIENT', 'G1', '2026-12-08', NULL, '{"category":"repair_shops","website":"https://g1.fr"}'), (1, 'APPOINTMENT_BOOKED', 'G2', NULL, '2026-12-08', '{"category":"repair_shops","website":"https://g2.fr"}'),
      (1, 'CLIENT', 'Hors contact', '2026-12-08', NULL, '{"category":"repair_shops","website":"https://g3.fr"}');
    INSERT INTO flow_outreach ("companyId", "leadId", angle, step, status, sent_at) VALUES (1, 1, 'repair_shops', 1, 'sent', '2026-12-01'), (1, 2, 'repair_shops', 1, 'sent', '2026-12-01');`)
})
afterAll(async () => {
  await pg.close()
})

describe("L147 — ce que Flow a rapporté", () => {
  it("somme des vrais rendez-vous : relances non annulées, pluie choisie, partenaires, prix gardés", async () => {
    const c = await loadResultCounts(1, NOW)
    expect(c.followupBookings).toBe(2) // A (9000) + B (15000) ; annulé, sans relance et trop ancien exclus
    expect(c.followupCents).toBe(24000)
    expect(c.savedFromRain).toBe(1) // « chosen » récent seulement
    expect(c.partners).toBe(1) // seul le client avec un e-mail de prospection parti
    expect(c.partnerMeetings).toBe(1)
    expect(c.priceChanges).toBe(1) // annulé non compté
    const r = buildResults(c, null, pack)
    expect(r.empty).toBeNull()
    expect(r.lines.join(" ")).toContain("240 € de prestations")
    // Aucun montant pour les prix : le gain L141 est simulé.
    expect(r.lines.find((l) => l.includes("changement de prix"))).not.toMatch(/€/)
  })

  it("aucun résultat : phrase franche + mission la plus utile, aucun chiffre", () => {
    const r = buildResults(zero, "Lancez une recherche : je trouve les garages autour de vous.", pack)
    expect(r.lines).toEqual([])
    expect(r.empty).toBe("Pas encore de résultat ce mois-ci.")
    expect(r.suggestion).toContain("Lancez une recherche")
    expect(buildResults(zero, null, pack).suggestion).toBeNull()
  })

  it("montant inconnu : jamais estimé", () => {
    const r = buildResults({ ...zero, followupBookings: 1 }, null, pack)
    expect(r.lines[0]).toBe("1 rendez-vous pris par des clients relancés")
  })

  it("« sans e-mail » : un prospect passé (LOST) n'est plus compté", async () => {
    await pg.exec(`INSERT INTO leads ("companyId", status, "contactName", "sourceMetadata") VALUES (1, 'NEW', 'Sans mail', '{"category":"repair_shops"}')`)
    expect((await loadMission(1, "auto", null))?.noEmail).toBe(1)
    await pg.exec(`UPDATE leads SET status = 'LOST' WHERE "contactName" = 'Sans mail'`)
    const m = await loadMission(1, "auto", null)
    expect(m?.noEmail).toBe(0)
    expect(m?.noEmailNote).toBeNull()
  })

  it("« à rappeler » reste ouvert : visible dans le suivi, le cercle n'est pas traité", async () => {
    await pg.exec(`INSERT INTO leads ("companyId", status, "contactName", "sourceMetadata") VALUES (1, 'CONTACTED', 'Rappel', '{"category":"repair_shops","website":"https://r.fr"}')`)
    const id = (await pg.query<{ id: number }>(`SELECT id FROM leads WHERE "contactName" = 'Rappel'`)).rows[0].id
    await pg.exec(`INSERT INTO flow_outreach ("companyId", "leadId", angle, step, status, sent_at, replied_at, answer) VALUES (1, ${id}, 'repair_shops', 1, 'sent', '2026-12-01', '2026-12-02', 'call_back')`)
    const m = await loadMission(1, "auto", null)
    expect(m?.treated).toBe(false)
    expect(m?.toAnswer.map((p) => p.name)).toContain("Rappel")
  })

  it("tenant B ne voit rien de A", async () => {
    expect(await loadResultCounts(2, NOW)).toEqual(zero)
    const r = await loadResults(2, NOW, null)
    expect(r!.empty).toBe("Pas encore de résultat ce mois-ci.")
    expect(await loadMission(2, "auto", null)).toBeNull()
  })

  it("la mission de A est lue ; sans la colonne « answer », la vue renvoie null sans lever d'erreur", async () => {
    const m = await loadMission(1, "auto", null)
    expect(m?.angle).toBe("repair_shops")
    await pg.exec(`ALTER TABLE flow_outreach DROP COLUMN answer`)
    expect(await loadMission(1, "auto", null)).toBeNull()
    await pg.exec(`ALTER TABLE flow_outreach ADD COLUMN answer text`)
  })

  it("aucun emoji ni mention d'IA dans les textes", () => {
    const all = JSON.stringify([pack.results.title, pack.results.none, pack.results.lines({ followupBookings: 2, followupCents: 100, savedFromRain: 2, partners: 2, partnerMeetings: 2, priceChanges: 2 })])
    expect(all).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(all).not.toMatch(/\b(IA|intelligence artificielle)\b/)
  })
})
