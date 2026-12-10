import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L130 — Flow : météo et relances, sur une VRAIE base PostgreSQL en mémoire
 * avec la vraie migration. Météo, SMS et e-mails simulés.
 */
const { holder, smsMock, emailMock } = vi.hoisted(() => ({
  holder: { db: null as unknown, companyId: 1, smsAllowed: true, role: "OWNER" as string, rolesAsked: [] as unknown[] },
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
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => holder.smsAllowed }))
vi.mock("@/lib/admin", () => ({
  // Comme le vrai : rôle hors liste => notFound() (exception).
  requireCompanyMember: async (roles?: string[]) => {
    holder.rolesAsked.push(roles)
    if (roles && !roles.includes(holder.role)) throw new Error("NEXT_NOT_FOUND")
    return { tenant: { id: holder.companyId }, role: holder.role }
  },
}))

import * as schema from "@/lib/db/schema"
import { answerProposal, getFlowBrief, runFlowAutomations, sendSeasonOffer } from "@/lib/flow/automation/run"
import { debitOneSms, getFlowSettings, getOfferedSmsLeft, saveServiceFollowup } from "@/lib/flow/automation/store"
import { answerFlowProposalAction, saveFlowServiceFollowupAction, saveFlowSettingAction } from "@/app/admin/(dashboard)/flow/automatisations/actions"
import { makeFlowOptOutToken } from "@/lib/flow/automation/unsubscribe"
import { GET as unsubGET, POST as unsubPOST } from "@/app/api/flow/unsubscribe/route"

const A = 1
const B = 2
const MIGRATION = readFileSync("scripts/flow-automatisations-migration.sql", "utf8")
const NOW = new Date("2026-12-01T09:00:00Z") // 10:00 à Paris
const SECRET = "test-secret-l130"
let pg: PGlite

const BASE_TABLES = `
  CREATE TABLE companies (id serial PRIMARY KEY, name text NOT NULL, slug text NOT NULL UNIQUE, status text NOT NULL DEFAULT 'ACTIVE',
    city text, timezone text NOT NULL DEFAULT 'Europe/Paris');
  CREATE TABLE services (id serial PRIMARY KEY, "companyId" int NOT NULL REFERENCES companies(id), name text NOT NULL,
    "basePriceCents" int NOT NULL DEFAULT 0, "sortOrder" int NOT NULL DEFAULT 0, visible boolean NOT NULL DEFAULT true);
  CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" int NOT NULL, "manageToken" text, "isDemoData" boolean NOT NULL DEFAULT false,
    "customerName" text NOT NULL, "customerEmail" text NOT NULL, "customerPhone" text NOT NULL, date date NOT NULL,
    "startTime" text NOT NULL, "endTime" text NOT NULL, status text NOT NULL, location_type text);
  CREATE TABLE booking_items (id serial PRIMARY KEY, "bookingId" int NOT NULL, "serviceId" int, "serviceName" text NOT NULL);
  CREATE TABLE sms_credits (id serial PRIMARY KEY, "companyId" int NOT NULL UNIQUE, balance int NOT NULL DEFAULT 0,
    granted int NOT NULL DEFAULT 0, purchased int NOT NULL DEFAULT 0, "updatedAt" timestamp NOT NULL DEFAULT now());
`

/** Météo simulée : géocodage puis prévisions horaires (GMT). */
function weatherFetch(opts: { rainAt?: string; frostAt?: string; down?: boolean } = {}) {
  return vi.fn(async (url: string) => {
    if (opts.down) throw new Error("service indisponible")
    if (url.includes("geocoding")) return new Response(JSON.stringify({ results: [{ latitude: 45.75, longitude: 4.85 }] }))
    const time = ["2026-12-02T08:00", "2026-12-02T09:00", "2026-12-02T10:00", "2026-12-02T11:00"]
    return new Response(
      JSON.stringify({
        hourly: {
          time,
          precipitation: time.map((t) => (t === opts.rainAt ? 6 : 0)),
          temperature_2m: time.map((t) => (t === opts.frostAt ? -1 : 6)),
        },
      }),
    )
  })
}

const rows = async <T,>(q: string, p: unknown[] = []) => (await pg.query<T>(q, p)).rows
const messages = (companyId: number, kind?: string) =>
  rows<{ id: number; kind: string; status: string; contact: string; channel: string; reason: string }>(
    `SELECT id, kind, status, contact, channel, reason FROM flow_messages WHERE "companyId" = $1 ${kind ? "AND kind = $2" : ""} ORDER BY id`,
    kind ? [companyId, kind] : [companyId],
  )
const balance = async (companyId: number) =>
  (await rows<{ balance: number }>(`SELECT balance FROM sms_credits WHERE "companyId" = $1`, [companyId]))[0].balance

beforeAll(async () => {
  process.env.NOTIFICATIONS_ENABLED = "true"
  process.env.BETTER_AUTH_SECRET = SECRET
  process.env.NEXT_PUBLIC_ROOT_DOMAIN = "detailflow.test"
  pg = new PGlite()
  await pg.exec(BASE_TABLES)
  await pg.exec(MIGRATION)
  await pg.exec(MIGRATION) // rejouable
  holder.db = drizzle(pg, { schema })
})

afterAll(() => {
  delete process.env.NOTIFICATIONS_ENABLED
})

beforeEach(async () => {
  holder.companyId = A
  holder.smsAllowed = true
  holder.role = "OWNER"
  holder.rolesAsked = []
  smsMock.mockReset()
  smsMock.mockResolvedValue({ ok: true, id: "sms-1" })
  emailMock.mockReset()
  emailMock.mockResolvedValue({ ok: true, id: "mail-1" })
  await pg.exec(`
    TRUNCATE flow_messages, flow_opt_outs, flow_service_followups, flow_automation_settings, booking_items, bookings, sms_credits, services, companies RESTART IDENTITY CASCADE;
    INSERT INTO companies (id, name, slug, city) VALUES (1, 'Atelier Julien', 'atelier-a', 'Lyon'), (2, 'Brillance B', 'atelier-b', 'Lille');
    INSERT INTO services (id, "companyId", name, "basePriceCents") VALUES
      (10, 1, 'Protection céramique', 49000), (11, 1, 'Nettoyage complet', 12900), (12, 1, 'Lavage extérieur', 3000),
      (20, 2, 'Céramique B', 50000);
    INSERT INTO sms_credits ("companyId", balance) VALUES (1, 5), (2, 5);
    INSERT INTO bookings (id, "companyId", "manageToken", "customerName", "customerEmail", "customerPhone", date, "startTime", "endTime", status, location_type) VALUES
      (100, 1, 'tok100', 'Sophie Martin', 'sophie@mail.fr', '0611111111', '2026-12-02', '10:00', '12:00', 'confirmed', 'client'),
      (101, 1, 'tok101', 'Marc Petit', 'marc@mail.fr', '0633333333', '2026-12-02', '10:00', '12:00', 'confirmed', 'workshop'),
      (110, 1, null, 'Paul Durand', 'paul@mail.fr', '0622222222', '2026-06-01', '09:00', '12:00', 'completed', 'client'),
      (111, 1, null, 'Léa Roux', 'lea@mail.fr', '+32470123456', '2026-09-01', '09:00', '11:00', 'completed', 'workshop'),
      (200, 2, 'tok200', 'Bob B', 'bob@mail.fr', '0644444444', '2026-12-02', '10:00', '12:00', 'confirmed', 'client'),
      (210, 2, null, 'Zoé B', 'zoe@mail.fr', '0655555555', '2026-06-01', '09:00', '12:00', 'completed', 'client');
    INSERT INTO booking_items ("bookingId", "serviceId", "serviceName") VALUES
      (100, 11, 'Nettoyage complet'), (101, 11, 'Nettoyage complet'), (110, 10, 'Protection céramique'),
      (111, 11, 'Nettoyage complet'), (200, 20, 'Céramique B'), (210, 20, 'Céramique B');
  `)
})

describe("L130 — alertes météo", () => {
  it("pluie forte sur un rendez-vous chez le client : proposition au pro, rien d'envoyé", async () => {
    const res = await runFlowAutomations(NOW, { fetchImpl: weatherFetch({ rainAt: "2026-12-02T09:00" }) })
    expect(res.ran).toBe(true)
    const w = await messages(A, "weather")
    expect(w).toHaveLength(1) // 101 est à l'atelier : pas d'alerte
    expect(w[0].status).toBe("proposed")
    expect(smsMock).not.toHaveBeenCalled()
    expect(emailMock).not.toHaveBeenCalled()
    const brief = await getFlowBrief(A, NOW)
    expect(brief?.proposal?.kind).toBe("weather")
    expect(brief?.proposal?.title).toMatch(/Pluie forte/)
  })

  it("gel prévu : proposition « gel »", async () => {
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch({ frostAt: "2026-12-02T10:00" }) })
    expect((await getFlowBrief(A, NOW))?.proposal?.title).toMatch(/Gel/)
  })

  it("accord : un seul message, même en double clic ; SMS débité après succès ; lien de gestion", async () => {
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch({ rainAt: "2026-12-02T09:00" }) })
    const [w] = await messages(A, "weather")
    const [r1, r2] = await Promise.all([answerProposal(A, w.id, true, NOW), answerProposal(A, w.id, true, NOW)])
    expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1)
    expect(smsMock).toHaveBeenCalledTimes(1)
    expect(smsMock.mock.calls[0][0].message).toContain("/reservation/gerer/tok100")
    expect(smsMock.mock.calls[0][0].companyId).toBe(A)
    expect(await balance(A)).toBe(4)
    expect((await messages(A, "weather"))[0].status).toBe("sent")
    // Le rendez-vous n'est jamais déplacé.
    expect((await rows<{ date: string; status: string }>(`SELECT date::text, status FROM bookings WHERE id = 100`))[0]).toEqual({ date: "2026-12-02", status: "confirmed" })
  })

  it("refus : rien d'envoyé, la proposition disparaît", async () => {
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch({ rainAt: "2026-12-02T09:00" }) })
    const [w] = await messages(A, "weather")
    expect((await answerProposal(A, w.id, false, NOW)).ok).toBe(true)
    expect(smsMock).not.toHaveBeenCalled()
    expect((await messages(A, "weather"))[0].status).toBe("dismissed")
  })

  it("rejouer la passe ne crée pas de doublon", async () => {
    const f = weatherFetch({ rainAt: "2026-12-02T09:00" })
    await runFlowAutomations(NOW, { fetchImpl: f })
    await runFlowAutomations(NOW, { fetchImpl: f })
    expect(await messages(A, "weather")).toHaveLength(1)
  })

  it("service météo en panne : rien ne casse, les relances continuent", async () => {
    const res = await runFlowAutomations(NOW, { fetchImpl: weatherFetch({ down: true }) })
    expect(res.ran).toBe(true)
    expect(await messages(A, "weather")).toHaveLength(0)
    expect((await messages(A, "followup")).length).toBeGreaterThan(0)
  })

  it("SMS en échec : aucun débit, échec affiché", async () => {
    smsMock.mockResolvedValue({ ok: false, error: "x" })
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch({ rainAt: "2026-12-02T09:00" }) })
    const [w] = await messages(A, "weather")
    const r = await answerProposal(A, w.id, true, NOW)
    expect(r.ok).toBe(false)
    expect(await balance(A)).toBe(5)
    expect((await messages(A, "weather"))[0].status).toBe("failed")
  })

  it("météo désactivée : aucune alerte", async () => {
    await pg.exec(`INSERT INTO flow_automation_settings ("companyId", weather_enabled) VALUES (1, false)`)
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch({ rainAt: "2026-12-02T09:00" }) })
    expect(await messages(A, "weather")).toHaveLength(0)
  })
})

describe("L130 — relances d'entretien", () => {
  it("au bon délai : proposées (pas envoyées) sans autorisation", async () => {
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    const f = await messages(A, "followup")
    expect(f.map((m) => [m.contact, m.status])).toEqual([
      ["paul@mail.fr", "proposed"],
      ["lea@mail.fr", "proposed"],
    ])
    expect(smsMock).not.toHaveBeenCalled()
    expect(emailMock).not.toHaveBeenCalled()
  })

  it("pas encore l'heure : rien", async () => {
    await runFlowAutomations(new Date("2026-11-20T09:00:00Z"), { fetchImpl: weatherFetch() })
    expect(await messages(A, "followup")).toHaveLength(0)
  })

  it("délai désactivé pour une prestation : aucune relance", async () => {
    expect((await saveServiceFollowup(A, 10, null)).ok).toBe(true)
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    expect((await messages(A, "followup")).map((m) => m.contact)).toEqual(["lea@mail.fr"])
  })

  it("accord : numéro étranger → e-mail avec lien de désinscription", async () => {
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    const lea = (await messages(A, "followup")).find((m) => m.contact === "lea@mail.fr")!
    expect((await answerProposal(A, lea.id, true, NOW)).ok).toBe(true)
    expect(smsMock).not.toHaveBeenCalled()
    expect(emailMock).toHaveBeenCalledTimes(1)
    const mail = emailMock.mock.calls[0][0]
    expect(mail.to).toBe("lea@mail.fr")
    expect(mail.html).toContain("/api/flow/unsubscribe?c=1&amp;k=lea%40mail.fr")
    expect(mail.fromName).toBe("Atelier Julien")
  })

  it("aucune seconde relance avant 30 jours pour le même client", async () => {
    await pg.exec(`
      INSERT INTO bookings (id, "companyId", "customerName", "customerEmail", "customerPhone", date, "startTime", "endTime", status)
        VALUES (112, 1, 'Paul Durand', 'paul@mail.fr', '0622222222', '2026-09-01', '09:00', '10:00', 'completed');
      INSERT INTO booking_items ("bookingId", "serviceId", "serviceName") VALUES (112, 11, 'Nettoyage complet');
    `)
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    const paul = (await messages(A, "followup")).filter((m) => m.contact === "paul@mail.fr")
    expect(paul).toHaveLength(1)
    // 10 jours plus tard : toujours rien de plus.
    await runFlowAutomations(new Date("2026-12-11T09:00:00Z"), { fetchImpl: weatherFetch() })
    expect((await messages(A, "followup")).filter((m) => m.contact === "paul@mail.fr")).toHaveLength(1)
  })

  it("deux propositions pour le même client acceptées : une seule part", async () => {
    // Deux lignes proposées pour Paul (cas concurrent) : la 2e est écartée à l'envoi.
    await pg.exec(`
      INSERT INTO flow_messages ("companyId", event_key, kind, status, contact, recipient_name, recipient_email, recipient_phone, payload)
      VALUES (1, 'followup:x1', 'followup', 'proposed', 'paul@mail.fr', 'Paul', 'paul@mail.fr', '0622222222', '{"serviceName":"Céramique"}'),
             (1, 'followup:x2', 'followup', 'proposed', 'paul@mail.fr', 'Paul', 'paul@mail.fr', '0622222222', '{"serviceName":"Nettoyage"}');
    `)
    const [m1, m2] = await messages(A, "followup")
    expect((await answerProposal(A, m1.id, true, NOW)).ok).toBe(true)
    expect((await answerProposal(A, m2.id, true, NOW)).ok).toBe(false)
    expect(smsMock).toHaveBeenCalledTimes(1)
  })

  it("client revenu depuis : pas de relance", async () => {
    await pg.exec(`
      INSERT INTO bookings (id, "companyId", "customerName", "customerEmail", "customerPhone", date, "startTime", "endTime", status)
        VALUES (113, 1, 'Paul Durand', 'paul@mail.fr', '0622222222', '2026-10-15', '09:00', '10:00', 'completed');
    `)
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    expect((await messages(A, "followup")).map((m) => m.contact)).toEqual(["lea@mail.fr"])
  })

  it("envoi automatique seulement si autorisé, entre 9 h et 19 h, SMS débité après succès", async () => {
    await pg.exec(`INSERT INTO flow_automation_settings ("companyId", followups_auto_send) VALUES (1, true)`)
    await runFlowAutomations(new Date("2026-12-01T19:30:00Z"), { fetchImpl: weatherFetch() })
    expect((await messages(A, "followup")).map((m) => m.status)).toEqual(["queued", "queued"])
    expect(smsMock).not.toHaveBeenCalled()
    await runFlowAutomations(new Date("2026-12-02T09:00:00Z"), { fetchImpl: weatherFetch() })
    expect((await messages(A, "followup")).map((m) => m.status)).toEqual(["sent", "sent"])
    expect(smsMock).toHaveBeenCalledTimes(1) // Paul (mobile FR) ; Léa par e-mail
    expect(emailMock).toHaveBeenCalledTimes(1)
    expect(await balance(A)).toBe(4)
    // B n'avait pas autorisé l'envoi : ses relances restent proposées.
    expect((await messages(B, "followup")).map((m) => m.status)).toEqual(["proposed"])
  })

  it("envoi automatique coupé alors que des relances sont en file : elles ne partent pas", async () => {
    await pg.exec(`INSERT INTO flow_automation_settings ("companyId", followups_auto_send) VALUES (1, true)`)
    await runFlowAutomations(new Date("2026-12-01T19:30:00Z"), { fetchImpl: weatherFetch() })
    expect((await messages(A, "followup")).map((m) => m.status)).toEqual(["queued", "queued"])
    await pg.exec(`UPDATE flow_automation_settings SET followups_auto_send = false WHERE "companyId" = 1`)
    await runFlowAutomations(new Date("2026-12-02T09:00:00Z"), { fetchImpl: weatherFetch() })
    expect(smsMock).not.toHaveBeenCalled()
    expect(emailMock).not.toHaveBeenCalled()
    expect((await messages(A, "followup")).map((m) => m.status)).toEqual(["queued", "queued"])
  })

  it("solde SMS nul : e-mail à la place", async () => {
    await pg.exec(`UPDATE sms_credits SET balance = 0 WHERE "companyId" = 1`)
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    const paul = (await messages(A, "followup")).find((m) => m.contact === "paul@mail.fr")!
    expect((await answerProposal(A, paul.id, true, NOW)).ok).toBe(true)
    expect(smsMock).not.toHaveBeenCalled()
    expect(emailMock).toHaveBeenCalledTimes(1)
    expect(await balance(A)).toBe(0)
  })

  it("il ne reste que des SMS achetés : e-mail, les SMS achetés ne sont jamais utilisés", async () => {
    await pg.exec(`UPDATE sms_credits SET balance = 3, purchased = 3 WHERE "companyId" = 1`)
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    const paul = (await messages(A, "followup")).find((m) => m.contact === "paul@mail.fr")!
    expect((await answerProposal(A, paul.id, true, NOW)).ok).toBe(true)
    expect(smsMock).not.toHaveBeenCalled()
    expect(emailMock).toHaveBeenCalledTimes(1)
    expect(await balance(A)).toBe(3)
  })

  it("SMS offerts restants : SMS envoyé, un seul SMS offert débité", async () => {
    await pg.exec(`UPDATE sms_credits SET balance = 4, purchased = 3 WHERE "companyId" = 1`)
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    const paul = (await messages(A, "followup")).find((m) => m.contact === "paul@mail.fr")!
    expect((await answerProposal(A, paul.id, true, NOW)).ok).toBe(true)
    expect(smsMock).toHaveBeenCalledTimes(1)
    expect(await balance(A)).toBe(3)
  })

  it("SMS offerts sur des cas réels : 50 offerts + 100 achetés, consommés par les rappels", async () => {
    // balance = offerts + achetés - consommés ; les SMS consommés sont comptés sur les offerts d'abord
    // (hypothèse prudente : Flow ne peut jamais entamer un SMS acheté).
    // 60 consommés : plus aucun SMS offert (90 restants = achetés) → e-mail.
    await pg.exec(`UPDATE sms_credits SET granted = 50, purchased = 100, balance = 90 WHERE "companyId" = 1`)
    expect(await getOfferedSmsLeft(A)).toBe(0)
    // 20 consommés : 30 SMS offerts restants.
    await pg.exec(`UPDATE sms_credits SET balance = 130 WHERE "companyId" = 1`)
    expect(await getOfferedSmsLeft(A)).toBe(30)
    // Aucun achat : tout le solde est offert.
    await pg.exec(`UPDATE sms_credits SET granted = 50, purchased = 0, balance = 12 WHERE "companyId" = 1`)
    expect(await getOfferedSmsLeft(A)).toBe(12)
    // Pas de ligne de crédits : 0.
    expect(await getOfferedSmsLeft(999)).toBe(0)
  })

  it("débit Flow : refusé s'il ne reste que des SMS achetés", async () => {
    await pg.exec(`UPDATE sms_credits SET balance = 2, purchased = 2 WHERE "companyId" = 1`)
    expect(await debitOneSms(A)).toBe(false)
    expect(await balance(A)).toBe(2)
  })
})

describe("L130 — désinscription", () => {
  const url = (k: string, t: string, c = A) => `https://detailflow.test/api/flow/unsubscribe?c=${c}&k=${encodeURIComponent(k)}&t=${t}`

  it("jeton falsifié refusé, GET n'écrit rien, POST enregistre", async () => {
    const good = makeFlowOptOutToken(A, "paul@mail.fr", SECRET)
    expect((await unsubGET(new Request(url("paul@mail.fr", "x".repeat(32))))).status).toBe(400)
    expect((await unsubPOST(new Request(url("paul@mail.fr", "x".repeat(32)), { method: "POST" }))).status).toBe(400)
    expect((await unsubPOST(new Request(url("paul@mail.fr", good, B), { method: "POST" }))).status).toBe(400)
    expect((await unsubGET(new Request(url("paul@mail.fr", good)))).status).toBe(200)
    expect(await rows(`SELECT 1 FROM flow_opt_outs`)).toHaveLength(0)
    expect((await unsubPOST(new Request(url("paul@mail.fr", good), { method: "POST" }))).status).toBe(200)
    expect((await unsubPOST(new Request(url("paul@mail.fr", good), { method: "POST" }))).status).toBe(200)
    expect(await rows(`SELECT "companyId", contact FROM flow_opt_outs`)).toEqual([{ companyId: A, contact: "paul@mail.fr" }])
  })

  it("désinscrit : ni relance proposée, ni envoi d'une proposition existante", async () => {
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    const paul = (await messages(A, "followup")).find((m) => m.contact === "paul@mail.fr")!
    await pg.exec(`INSERT INTO flow_opt_outs ("companyId", contact) VALUES (1, 'paul@mail.fr')`)
    expect((await answerProposal(A, paul.id, true, NOW)).ok).toBe(false)
    expect(smsMock).not.toHaveBeenCalled()
    await pg.exec(`DELETE FROM flow_messages`)
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    expect((await messages(A, "followup")).map((m) => m.contact)).toEqual(["lea@mail.fr"])
  })

  it("la désinscription chez A n'affecte pas B", async () => {
    await pg.exec(`INSERT INTO flow_opt_outs ("companyId", contact) VALUES (1, 'zoe@mail.fr')`)
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    expect((await messages(B, "followup")).map((m) => m.contact)).toEqual(["zoe@mail.fr"])
  })
})

describe("L130 — offre de saison", () => {
  const MARCH = new Date("2027-03-10T09:00:00Z")

  it("après l'hiver : proposée une fois, au prix du catalogue, remise seulement si saisie", async () => {
    await runFlowAutomations(MARCH, { fetchImpl: weatherFetch() })
    await runFlowAutomations(MARCH, { fetchImpl: weatherFetch() })
    const offers = await messages(A, "season_offer")
    expect(offers).toHaveLength(1)
    const brief = await getFlowBrief(A, MARCH)
    expect(brief?.season?.count).toBe(2) // Paul et Léa ; Sophie et Marc n'ont rien de terminé
    expect(brief?.season?.services.map((s) => s.id)).toEqual([10, 11, 12])
    const r = await sendSeasonOffer(A, offers[0].id, 11, "", MARCH)
    expect(r).toMatchObject({ ok: true, count: 2 })
    const texts = [...smsMock.mock.calls.map((c) => c[0].message), ...emailMock.mock.calls.map((c) => c[0].html)]
    expect(texts).toHaveLength(2)
    for (const t of texts) {
      expect(t).toContain("129 €")
      expect(t).not.toMatch(/remise/i)
      expect(t).toContain("/api/flow/unsubscribe")
    }
    // Double clic : rien de plus.
    expect((await sendSeasonOffer(A, offers[0].id, 11, "", MARCH)).ok).toBe(false)
    expect(smsMock.mock.calls.length + emailMock.mock.calls.length).toBe(2)
  })

  it("remise saisie : annoncée en euros", async () => {
    await runFlowAutomations(MARCH, { fetchImpl: weatherFetch() })
    const [offer] = await messages(A, "season_offer")
    expect((await sendSeasonOffer(A, offer.id, 11, "10", MARCH)).ok).toBe(true)
    expect(smsMock.mock.calls[0][0].message).toContain("10 € de remise")
  })

  it("remise invalide ou prestation d'un autre tenant : refusé, rien d'envoyé", async () => {
    await runFlowAutomations(MARCH, { fetchImpl: weatherFetch() })
    const [offer] = await messages(A, "season_offer")
    expect((await sendSeasonOffer(A, offer.id, 11, "500", MARCH)).ok).toBe(false)
    expect((await sendSeasonOffer(A, offer.id, 20, "", MARCH)).ok).toBe(false)
    expect(smsMock).not.toHaveBeenCalled()
    expect((await messages(A, "season_offer"))[0].status).toBe("proposed")
  })

  it("hors saison : aucune offre", async () => {
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    expect(await messages(A, "season_offer")).toHaveLength(0)
  })
})

describe("L130 — isolation des tenants", () => {
  it("B ne voit, ne modifie et n'envoie rien pour A", async () => {
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch({ rainAt: "2026-12-02T09:00" }) })
    const [wa] = await messages(A, "weather")
    expect((await getFlowBrief(B, NOW))?.proposal?.id).not.toBe(wa.id)
    expect((await answerProposal(B, wa.id, true, NOW)).ok).toBe(false)
    expect((await answerProposal(B, wa.id, false, NOW)).ok).toBe(false)
    expect((await messages(A, "weather"))[0].status).toBe("proposed")
    expect((await saveServiceFollowup(B, 10, 2)).ok).toBe(false)
    expect(await rows(`SELECT 1 FROM flow_service_followups`)).toHaveLength(0)
    expect(smsMock).not.toHaveBeenCalled()
  })

  it("actions admin : l'entreprise vient de la session, jamais du client", async () => {
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch({ rainAt: "2026-12-02T09:00" }) })
    const [wa] = await messages(A, "weather")
    holder.companyId = B
    expect((await answerFlowProposalAction(wa.id, true)).ok).toBe(false)
    expect((await saveFlowServiceFollowupAction(10, 3)).ok).toBe(false)
    expect((await saveFlowSettingAction("autoSend", true)).ok).toBe(true)
    expect((await getFlowSettings(B)).followupsAutoSend).toBe(true)
    expect((await getFlowSettings(A)).followupsAutoSend).toBe(false)
    expect(smsMock).not.toHaveBeenCalled()
  })

  it("entrées invalides des actions refusées", async () => {
    expect((await saveFlowSettingAction("nope" as never, true)).ok).toBe(false)
    expect((await saveFlowServiceFollowupAction(10, 99)).ok).toBe(false)
    expect((await answerFlowProposalAction("1" as never, true)).ok).toBe(false)
  })
})

describe("L130 — corrections de revue", () => {
  const rain = () => weatherFetch({ rainAt: "2026-12-02T09:00" })

  it("employé : toutes les actions Flow sont refusées, rien n'est envoyé ni modifié", async () => {
    await runFlowAutomations(NOW, { fetchImpl: rain() })
    const [wa] = await messages(A, "weather")
    holder.role = "EMPLOYEE"
    await expect(answerFlowProposalAction(wa.id, true)).rejects.toThrow()
    await expect(saveFlowSettingAction("autoSend", true)).rejects.toThrow()
    await expect(saveFlowServiceFollowupAction(10, 3)).rejects.toThrow()
    const { sendFlowSeasonOfferAction } = await import("@/app/admin/(dashboard)/flow/automatisations/actions")
    await expect(sendFlowSeasonOfferAction(wa.id, 11, "")).rejects.toThrow()
    expect(holder.rolesAsked.every((r) => JSON.stringify(r) === '["OWNER","ADMIN"]')).toBe(true)
    expect(smsMock).not.toHaveBeenCalled()
    expect((await getFlowSettings(A)).followupsAutoSend).toBe(false)
    expect((await messages(A, "weather"))[0].status).toBe("proposed")
  })

  it("alerte météo périmée (RDV commencé) : retirée de l'écran, « Oui » n'envoie rien", async () => {
    await runFlowAutomations(NOW, { fetchImpl: rain() })
    const [w] = await messages(A, "weather")
    const later = new Date("2026-12-02T09:30:00Z") // RDV de 10:00 à Paris déjà commencé
    expect((await answerProposal(A, w.id, true, later)).ok).toBe(false)
    expect(smsMock).not.toHaveBeenCalled()
    expect((await messages(A, "weather"))[0]).toMatchObject({ status: "dismissed", reason: "expired" })
  })

  it("alerte météo périmée : le point du jour la retire et montre la suivante", async () => {
    await runFlowAutomations(NOW, { fetchImpl: rain() })
    const brief = await getFlowBrief(A, new Date("2026-12-02T09:30:00Z"))
    expect(brief?.proposal?.kind).toBe("followup")
    expect((await messages(A, "weather"))[0].reason).toBe("expired")
  })

  it("RDV déplacé après l'alerte : rien n'est envoyé", async () => {
    await runFlowAutomations(NOW, { fetchImpl: rain() })
    const [w] = await messages(A, "weather")
    await pg.exec(`UPDATE bookings SET "startTime" = '15:00' WHERE id = 100`)
    expect((await answerProposal(A, w.id, true, NOW)).ok).toBe(false)
    expect(smsMock).not.toHaveBeenCalled()
    expect((await messages(A, "weather"))[0].reason).toBe("booking_changed")
  })

  it("relance proposée puis hors délai (échéance + 30 jours) : périmée, rien n'est envoyé", async () => {
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    const paul = (await messages(A, "followup")).find((m) => m.contact === "paul@mail.fr")!
    expect((await answerProposal(A, paul.id, true, new Date("2027-01-05T09:00:00Z"))).ok).toBe(false)
    expect(smsMock).not.toHaveBeenCalled()
    const brief = await getFlowBrief(A, new Date("2027-01-05T09:00:00Z"))
    expect(brief?.proposal).toBeNull()
  })

  it("message météo : heure du rendez-vous, lien « annuler et choisir un autre créneau »", async () => {
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch({ rainAt: "2026-12-02T10:00" }) })
    const [w] = await messages(A, "weather")
    expect((await getFlowBrief(A, NOW))?.proposal?.title).toBe("Pluie forte prévue demain pour le rendez-vous de 10:00")
    await answerProposal(A, w.id, true, NOW)
    const text = smsMock.mock.calls[0][0].message as string
    expect(text).toContain("2 décembre à 10:00")
    expect(text).toContain("Pour annuler et choisir un autre créneau")
  })

  it("offre de saison : nombre de SMS débités affiché ; la nuit, rien ne part avant 9 h", async () => {
    const MARCH = new Date("2027-03-10T09:00:00Z")
    await runFlowAutomations(MARCH, { fetchImpl: weatherFetch() })
    expect((await getFlowBrief(A, MARCH))?.season?.smsCount).toBe(1) // seul Paul a un mobile français
    await pg.exec(`UPDATE sms_credits SET purchased = 5 WHERE "companyId" = 1`)
    expect((await getFlowBrief(A, MARCH))?.season?.smsCount).toBe(0) // plus aucun SMS offert
    await pg.exec(`UPDATE sms_credits SET purchased = 0 WHERE "companyId" = 1`)
    const [offer] = await messages(A, "season_offer")
    const night = new Date("2027-03-10T22:00:00Z")
    const r = await sendSeasonOffer(A, offer.id, 11, "", night)
    expect(r).toMatchObject({ ok: true, count: 2 })
    expect(smsMock).not.toHaveBeenCalled()
    expect(emailMock).not.toHaveBeenCalled()
    expect((await messages(A, "season")).map((m) => m.status)).toEqual(["queued", "queued"])
    await runFlowAutomations(new Date("2027-03-11T08:30:00Z"), { fetchImpl: weatherFetch() })
    expect((await messages(A, "season")).map((m) => m.status)).toEqual(["sent", "sent"])
  })

  it("offre « après l'hiver » périmée après le 30 avril : retirée du bloc, envoi refusé", async () => {
    const MARCH = new Date("2027-03-10T09:00:00Z")
    await runFlowAutomations(MARCH, { fetchImpl: weatherFetch() })
    const [offer] = await messages(A, "season_offer")
    expect((await getFlowBrief(A, new Date("2027-04-30T15:00:00Z")))?.season?.id).toBe(offer.id) // dernier jour : encore là
    const JULY = new Date("2027-07-01T09:00:00Z")
    const r = await sendSeasonOffer(A, offer.id, 11, "", JULY)
    expect(r.ok).toBe(false)
    expect(await messages(A, "season")).toHaveLength(0)
    expect(smsMock).not.toHaveBeenCalled()
    expect(emailMock).not.toHaveBeenCalled()
    expect((await messages(A, "season_offer")).find((m) => m.id === offer.id)?.status).toBe("dismissed")
  })

  it("offre périmée : retirée du bloc à l'affichage", async () => {
    await runFlowAutomations(new Date("2027-03-10T09:00:00Z"), { fetchImpl: weatherFetch() })
    const [offer] = await messages(A, "season_offer")
    const brief = await getFlowBrief(A, new Date("2027-05-02T09:00:00Z"))
    expect(brief?.season).toBeNull()
    expect((await messages(A, "season_offer")).find((m) => m.id === offer.id)).toMatchObject({ status: "dismissed", reason: "expired" })
  })

  it("envoi coupé en plein vol : libéré après 15 minutes", async () => {
    await pg.exec(`
      INSERT INTO flow_messages ("companyId", event_key, kind, status, contact, updated_at)
      VALUES (1, 'followup:stale', 'followup', 'sending', 'x@mail.fr', now() - interval '20 minutes'),
             (1, 'followup:fresh', 'followup', 'sending', 'y@mail.fr', now());
    `)
    await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })
    const r = await rows<{ event_key: string; status: string }>(`SELECT event_key, status FROM flow_messages WHERE event_key LIKE 'followup:%' AND event_key IN ('followup:stale','followup:fresh') ORDER BY event_key`)
    expect(r).toEqual([
      { event_key: "followup:fresh", status: "sending" },
      { event_key: "followup:stale", status: "failed" },
    ])
  })
})

describe("L130 — garde-fous", () => {
  it("NOTIFICATIONS_ENABLED absent : aucune passe", async () => {
    process.env.NOTIFICATIONS_ENABLED = "false"
    try {
      expect(await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })).toMatchObject({ ran: false, reason: "disabled" })
    } finally {
      process.env.NOTIFICATIONS_ENABLED = "true"
    }
    expect(await messages(A)).toHaveLength(0)
  })

  it("sans la migration : passe ignorée, bloc masqué, aucune erreur", async () => {
    const saved = holder.db
    const bare = new PGlite()
    await bare.exec(BASE_TABLES)
    holder.db = drizzle(bare, { schema })
    try {
      expect(await runFlowAutomations(NOW, { fetchImpl: weatherFetch() })).toMatchObject({ ran: false, reason: "migration_pending" })
      expect(await getFlowBrief(A, NOW)).toBeNull()
    } finally {
      holder.db = saved
      await bare.close()
    }
  })

  it("la route cron enchaîne la passe Flow", () => {
    const route = readFileSync("app/api/cron/notifications/route.ts", "utf8")
    expect(route).toContain("runFlowAutomations")
    expect(route).toContain("rejectUnauthorizedCron")
  })

  it("migration additive : aucun DROP/DELETE/UPDATE/RENAME", () => {
    const code = MIGRATION.split("\n")
      .filter((l) => !l.trim().startsWith("--"))
      .join("\n")
      .replace(/ON DELETE CASCADE/g, "")
    expect(code).not.toMatch(/\bDROP\b|\bDELETE\b|\bTRUNCATE\b|\bUPDATE\b|\bRENAME\b/i)
    expect(code).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS "flow_messages_company_event_idx"/)
  })
})

describe("L153 — une relance au rythme jamais partie ne prive pas le client de la relance d'entretien", () => {
  const rhythm = (status: string, reason: string | null, dueBy = "2026-12-20") =>
    pg.query(
      `INSERT INTO flow_messages ("companyId", event_key, kind, status, reason, contact, payload, created_at)
       VALUES (1, 'rhythm:paul', 'followup', $1, $2, 'paul@mail.fr', $3::jsonb, '2026-11-29')`,
      [status, reason, JSON.stringify({ rhythm: true, dueBy })],
    )
  const paul = async () => (await messages(A, "followup")).filter((m) => m.contact === "paul@mail.fr")
  const run = () => runFlowAutomations(NOW, { fetchImpl: weatherFetch() })

  it.each([
    ["dismissed", "expired", "2026-11-30"],
    ["dismissed", "recent_followup", "2026-12-20"],
    ["proposed", null, "2026-11-30"],
  ])("%s (%s, jusqu'au %s) : la relance d'entretien est préparée", async (status, reason, dueBy) => {
    await rhythm(status as string, reason, dueBy as string)
    await run()
    expect(await paul()).toHaveLength(2)
  })

  it.each([
    ["dismissed", "declined"],
    ["proposed", null],
  ])("%s (%s) encore valable ou refusée par le pro : pas de deuxième relance", async (status, reason) => {
    await rhythm(status as string, reason)
    await run()
    expect(await paul()).toHaveLength(1)
  })

  it("envoi automatique L130 : l'entretien part, la proposition au rythme en attente est retirée", async () => {
    await pg.exec(`INSERT INTO flow_automation_settings ("companyId", followups_auto_send) VALUES (1, true)`)
    await rhythm("proposed", null)
    await run()
    expect((await paul()).map((m) => [m.status, m.reason])).toEqual([["dismissed", "replaced"], ["sent", null]])
  })
})
