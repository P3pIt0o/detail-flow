import { readFileSync } from "node:fs"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L136 — sur une base PostgreSQL en mémoire (vraies migrations) : présentation vue,
 * reports, isolation entre entreprises, nouveaux délais jamais envoyés sans accord,
 * texte « Voir le message » identique à l'envoi. SMS et e-mails simulés.
 */
const { holder, smsMock, emailMock } = vi.hoisted(() => ({
  holder: { db: null as unknown, companyId: 1, role: "OWNER" as string, superAdmin: false, flow: true },
  smsMock: vi.fn(),
  emailMock: vi.fn(),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/sms/send", () => ({ sendSms: smsMock }))
vi.mock("@/lib/email/send", () => ({ sendEmail: emailMock }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => holder.flow }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({ tenant: { id: holder.companyId, customSiteKey: null }, role: holder.role, isSuperAdmin: holder.superAdmin }),
}))
vi.mock("@/app/admin/(dashboard)/parametres/actions", () => ({ saveBusinessHours: vi.fn() }))
vi.mock("@/app/admin/(dashboard)/prestations/actions", () => ({ saveService: vi.fn() }))

import * as schema from "@/lib/db/schema"
import { buildClientPreviews } from "@/lib/flow/automation/previews"
import { answerProposal, getFlowBrief, runFlowAutomations } from "@/lib/flow/automation/run"
import { listServiceFollowups, saveServiceFollowup } from "@/lib/flow/automation/store"
import { shouldShowIntro } from "@/lib/flow/home"
import { getFlowProfile, saveFlowAction, saveFlowAnswers } from "@/lib/flow/server"
import { defaultPermissions, defaultProfile, normalizeStoredProfile } from "@/lib/flow/types"
import { markFlowIntroSeenAction, snoozeFlowHomeAction } from "@/app/admin/(dashboard)/flow/actions"

const A = 1
const B = 2
const NOW = new Date("2026-12-01T09:00:00Z") // 10:00 à Paris
let pg: PGlite

const BASE_TABLES = `
  CREATE TABLE companies (id serial PRIMARY KEY, name text NOT NULL, slug text NOT NULL UNIQUE, status text NOT NULL DEFAULT 'ACTIVE',
    city text, timezone text NOT NULL DEFAULT 'Europe/Paris');
  CREATE TABLE leads (id serial PRIMARY KEY, "companyId" int NOT NULL, "contactName" text);
  CREATE TABLE services (id serial PRIMARY KEY, "companyId" int NOT NULL REFERENCES companies(id), name text NOT NULL,
    "basePriceCents" int NOT NULL DEFAULT 0, "sortOrder" int NOT NULL DEFAULT 0, visible boolean NOT NULL DEFAULT true);
  CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" int NOT NULL, "manageToken" text, "isDemoData" boolean NOT NULL DEFAULT false,
    "customerName" text NOT NULL, "customerEmail" text NOT NULL, "customerPhone" text NOT NULL, date date NOT NULL,
    "startTime" text NOT NULL, "endTime" text NOT NULL, status text NOT NULL, location_type text);
  CREATE TABLE booking_items (id serial PRIMARY KEY, "bookingId" int NOT NULL, "serviceId" int, "serviceName" text NOT NULL);
  CREATE TABLE sms_credits (id serial PRIMARY KEY, "companyId" int NOT NULL UNIQUE, balance int NOT NULL DEFAULT 0,
    granted int NOT NULL DEFAULT 0, purchased int NOT NULL DEFAULT 0, "updatedAt" timestamp NOT NULL DEFAULT now());
`

const weatherFetch = (rainAt?: string) =>
  vi.fn(async (url: string) => {
    if (url.includes("geocoding")) return new Response(JSON.stringify({ results: [{ latitude: 45.75, longitude: 4.85 }] }))
    const time = ["2026-12-02T08:00", "2026-12-02T09:00", "2026-12-02T10:00"]
    return new Response(
      JSON.stringify({ hourly: { time, precipitation: time.map((t) => (t === rainAt ? 6 : 0)), temperature_2m: time.map(() => 6) } }),
    )
  })

const rows = async <T,>(q: string, p: unknown[] = []) => (await pg.query<T>(q, p)).rows
const followups = () =>
  rows<{ serviceId: number; status: string }>(`SELECT "serviceId", status FROM flow_messages WHERE "companyId" = 1 AND kind = 'followup' ORDER BY "serviceId"`)

/** Prestation terminée par un client à une date donnée. */
const done = (id: number, serviceIds: number[], date: string, who: string) =>
  pg.exec(`
    INSERT INTO bookings (id, "companyId", "customerName", "customerEmail", "customerPhone", date, "startTime", "endTime", status)
      VALUES (${id}, 1, '${who} Test', '${who.toLowerCase()}@mail.fr', '06000000${String(id).slice(-2)}', '${date}', '09:00', '10:00', 'completed');
    ${serviceIds.map((s) => `INSERT INTO booking_items ("bookingId", "serviceId", "serviceName") VALUES (${id}, ${s}, 'x');`).join("")}
  `)

const autoSendOn = () => pg.exec(`INSERT INTO flow_automation_settings ("companyId", followups_auto_send) VALUES (1, true)`)

beforeAll(async () => {
  process.env.NOTIFICATIONS_ENABLED = "true"
  process.env.BETTER_AUTH_SECRET = "test-secret-l136"
  process.env.NEXT_PUBLIC_ROOT_DOMAIN = "detailflow.test"
  pg = new PGlite()
  await pg.exec(BASE_TABLES)
  await pg.exec(readFileSync("scripts/flow-automatisations-migration.sql", "utf8"))
  await pg.exec(readFileSync("scripts/flow-profiles-migration.sql", "utf8"))
  holder.db = drizzle(pg, { schema })
})

beforeEach(async () => {
  holder.companyId = A
  holder.role = "OWNER"
  holder.superAdmin = false
  holder.flow = true
  smsMock.mockReset()
  smsMock.mockResolvedValue({ ok: true, id: "sms-1" })
  emailMock.mockReset()
  emailMock.mockResolvedValue({ ok: true, id: "mail-1" })
  await pg.exec(`
    TRUNCATE flow_profiles, flow_messages, flow_opt_outs, flow_service_followups, flow_automation_settings, booking_items, bookings, sms_credits, services, companies RESTART IDENTITY CASCADE;
    INSERT INTO companies (id, name, slug, city) VALUES (1, 'Éclat Auto', 'eclat', 'Lyon'), (2, 'Brillance B', 'brillance', 'Lille');
    INSERT INTO services (id, "companyId", name) VALUES
      (10, 1, 'Protection céramique'), (12, 1, 'Lavage premium'), (13, 1, 'Polissage'), (14, 1, 'Nettoyage complet'), (20, 2, 'Lavage B');
    INSERT INTO sms_credits ("companyId", balance) VALUES (1, 20), (2, 20);
  `)
})

describe("L136 — présentation vue et reports", () => {
  const seen = async (id: number) => (await getFlowProfile(id))?.actions ?? {}
  /** Réponses par défaut telles que relues d'une ligne (listes dans l'ordre officiel). */
  const asRead = () => normalizeStoredProfile(defaultProfile())

  it("« Passer » enregistre : la présentation ne revient pas, et le profil garde les réponses par défaut", async () => {
    expect(await markFlowIntroSeenAction()).toEqual({ ok: true })
    const p = (await getFlowProfile(A))!
    expect(shouldShowIntro({ canAct: true, isSuperAdmin: false, available: true, actions: p.actions })).toBe(false)
    expect({ ...p, actions: {} }).toEqual(asRead())
  })

  it("un report par « Me le reproposer demain » sans profil ne change pas les réponses par défaut", async () => {
    await saveFlowAction(A, "share_work", "later")
    expect({ ...(await getFlowProfile(A))!, actions: {} }).toEqual(asRead())
  })

  it("les réponses déjà données et les autres reports sont conservés", async () => {
    await saveFlowAnswers(A, { stage: "regular", blockers: ["reviews"], channels: ["google"], permissions: defaultPermissions() })
    await saveFlowAction(A, "share_work", "dismissed")
    await markFlowIntroSeenAction()
    expect(await snoozeFlowHomeAction("checkin")).toEqual({ ok: true })
    const p = (await getFlowProfile(A))!
    expect(p.stage).toBe("regular")
    expect(p.blockers).toEqual(["reviews"])
    expect(Object.keys(p.actions).sort()).toEqual(["flow_intro", "home:checkin", "share_work"])
  })

  it("refusées à un employé et à un super-admin en assistance ; rien n'est écrit", async () => {
    for (const who of [{ role: "EMPLOYEE", superAdmin: false }, { role: "OWNER", superAdmin: true }]) {
      Object.assign(holder, who)
      expect((await markFlowIntroSeenAction()).ok).toBe(false)
      expect((await snoozeFlowHomeAction("checkin")).ok).toBe(false)
    }
    expect(await getFlowProfile(A)).toBeNull()
    Object.assign(holder, { role: "ADMIN", superAdmin: false })
    expect((await markFlowIntroSeenAction()).ok).toBe(true)
  })

  it("formule sans Flow : le report des lignes affichées est enregistré, pas la présentation", async () => {
    holder.flow = false
    expect(await snoozeFlowHomeAction("checkin")).toEqual({ ok: true })
    expect((await markFlowIntroSeenAction()).ok).toBe(false)
    expect(Object.keys(await seen(A))).toEqual(["home:checkin"])
    holder.role = "EMPLOYEE"
    expect((await snoozeFlowHomeAction("instagram")).ok).toBe(false)
  })

  it("clé inconnue refusée (jamais une valeur libre du navigateur)", async () => {
    for (const k of ["flow_intro", "share_work", "proposal:abc", { a: 1 }]) expect((await snoozeFlowHomeAction(k)).ok).toBe(false)
    expect(await getFlowProfile(A)).toBeNull()
  })

  it("le tenant B ne voit ni ne modifie la présentation vue, les reports ni les délais de A", async () => {
    await markFlowIntroSeenAction()
    await saveServiceFollowup(A, 12, 3)
    holder.companyId = B
    expect(await seen(B)).toEqual({})
    await snoozeFlowHomeAction("instagram")
    expect((await saveServiceFollowup(B, 12, null)).ok).toBe(false)
    expect((await listServiceFollowups(B)).map((s) => s.id)).toEqual([20])
    expect(Object.keys(await seen(A))).toEqual(["flow_intro"])
    expect((await listServiceFollowups(A)).find((s) => s.id === 12)?.months).toBe(3)
  })
})

describe("L136 — délais proposés d'office", () => {
  it("affichés dans les réglages ; un choix déjà fait (dont « Jamais ») n'est jamais écrasé", async () => {
    await saveServiceFollowup(A, 12, null)
    await saveServiceFollowup(A, 13, 12)
    const months = Object.fromEntries((await listServiceFollowups(A)).map((s) => [s.id, s.months]))
    expect(months).toEqual({ 10: 6, 12: null, 13: 12, 14: 3 })
  })

  it("« sans me demander » : un délai nouveau jamais choisi reste à valider ; céramique et nettoyage complet partent", async () => {
    await autoSendOn()
    await done(101, [12], "2026-10-30", "Paul") // lavage : 1 mois, nouveau
    await done(102, [10], "2026-06-01", "Lea") // céramique : 6 mois, comme avant
    await done(103, [14], "2026-09-01", "Zoe") // nettoyage complet : 3 mois, comme avant
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    expect(await followups()).toEqual([
      { serviceId: 10, status: "sent" },
      { serviceId: 12, status: "proposed" },
      { serviceId: 14, status: "sent" },
    ])
    expect(smsMock).toHaveBeenCalledTimes(2)
  })

  it("« sans me demander » : un délai choisi à la main est envoyé", async () => {
    await autoSendOn()
    await saveServiceFollowup(A, 12, 1)
    await done(101, [12], "2026-10-30", "Paul")
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    expect(await followups()).toEqual([{ serviceId: 12, status: "sent" }])
  })

  it("un délai nouveau ne bloque pas la relance envoyée comme avant au même client", async () => {
    await autoSendOn()
    await done(101, [13, 10], "2026-06-01", "Paul") // polissage listé avant la céramique, même rendez-vous
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    expect(await followups()).toEqual([{ serviceId: 10, status: "sent" }])
  })

  it("beaucoup de relances en attente ne cachent pas l'alerte météo", async () => {
    await pg.exec(`
      INSERT INTO flow_messages ("companyId", event_key, kind, status, contact, payload, created_at)
        SELECT 1, 'followup:old' || g, 'followup', 'proposed', 'c' || g, '{"months":1}', '2026-11-01' FROM generate_series(1, 25) g;
      INSERT INTO flow_messages ("companyId", event_key, kind, status, payload)
        VALUES (1, 'weather:1', 'weather', 'proposed', '{"weather":"rain","date":"2026-12-02","time":"10:00"}');
    `)
    expect((await getFlowBrief(A, NOW))?.proposal?.kind).toBe("weather")
  })
})

describe("L136 — « Voir le message » : le texte qui part vraiment", () => {
  const company = { name: "Éclat Auto", slug: "eclat", timezone: "Europe/Paris" }

  it("relance : identique à l'envoi (prénom d'exemple, désinscription factice)", async () => {
    await done(101, [10], "2026-06-01", "Paul")
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    const [m] = await rows<{ id: number }>(`SELECT id FROM flow_messages WHERE kind = 'followup'`)
    expect((await answerProposal(A, m.id, true, NOW)).ok).toBe(true)
    const sent = (smsMock.mock.calls[0][0].message as string)
      .replace("Bonjour Paul", "Bonjour Marc")
      .replace(/Ne plus recevoir : \S+/, "Ne plus recevoir : [lien de désinscription]")
    const preview = buildClientPreviews({ company, serviceName: "Protection céramique", now: NOW }).followup
    expect(preview).toBe(sent)
    expect(preview).not.toMatch(/[?&]t=/)
  })

  it("météo : identique à l'envoi (aucun vrai jeton)", async () => {
    await pg.exec(`
      INSERT INTO bookings (id, "companyId", "manageToken", "customerName", "customerEmail", "customerPhone", date, "startTime", "endTime", status, location_type)
        VALUES (100, 1, 'tok-secret', 'Sophie Martin', 's@mail.fr', '0611111111', '2026-12-02', '10:00', '12:00', 'confirmed', 'client')`)
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch("2026-12-02T09:00") })
    const [m] = await rows<{ id: number }>(`SELECT id FROM flow_messages WHERE kind = 'weather'`)
    expect((await answerProposal(A, m.id, true, NOW)).ok).toBe(true)
    const sent = (smsMock.mock.calls[0][0].message as string)
      .replace("Bonjour Sophie", "Bonjour Marc")
      .replace(/\S*\/reservation\/gerer\/tok-secret\S*/, "[lien]")
    const preview = buildClientPreviews({ company, now: NOW, visit: { date: "2026-12-02", time: "10:00" } }).weather
    expect(preview).toBe(sent)
  })
})
