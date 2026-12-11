import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L153 — client en retard sur son rythme : base PostgreSQL en mémoire avec les vraies migrations Flow.
 * Agenda, prix, SMS et e-mails simulés. Vaut aussi test d'isolation entre entreprises.
 */
const h = vi.hoisted(() => ({
  db: null as unknown,
  sms: vi.fn(),
  email: vi.fn(),
  promo: vi.fn(),
  deactivate: vi.fn(),
  slots: {} as Record<string, string[]>,
  maxSet: false,
  gapMode: "ask" as "auto" | "ask" | "off",
  linkDead: false,
  price: 8900,
  habits: {} as Record<number, unknown[]>,
  gapOutcomes: {} as Record<number, unknown[]>,
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return h.db
  },
}))
vi.mock("@/lib/sms/send", () => ({ sendSms: h.sms }))
vi.mock("@/lib/email/send", () => ({ sendEmail: h.email }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/booking/promotions-store", () => ({ loadPromotionData: async () => ({ ok: true, promotions: [], equivalences: [] }) }))
vi.mock("@/lib/flow/gaps/store", async (original) => {
  const real = await original<typeof import("@/lib/flow/gaps/store")>()
  return {
    listRecentlyOffered: real.listRecentlyOffered,
    gapDayWord: real.gapDayWord,
    getGapSettings: async () => ({ mode: h.gapMode, maxCents: 1000, perWeek: 2, paused: false, maxSet: h.maxSet }),
    isGapLinkDead: async () => h.linkDead,
    listHabitRows: async (companyId: number) => h.habits[companyId] ?? [],
    getServicePrice: async () => ({ name: "Lavage complet", priceCents: h.price, durationMin: 60 }),
    loadGapAgenda: async () => ({ days: Object.keys(h.slots).map((date) => ({ date })), slots: h.slots }),
    createPersonalPromo: h.promo,
    deactivatePromo: h.deactivate,
    listGapOutcomes: async (companyId: number) => h.gapOutcomes[companyId] ?? [],
  }
})

import { overdueHabits, prepareRhythmFollowups } from "@/lib/flow/engine/rhythm"
import { computeHabits } from "@/lib/flow/gaps/habits"
import { deliverFlowMessage } from "@/lib/flow/automation/send"
import { listRecentlyOffered } from "@/lib/flow/gaps/store"
import { listQueued, replaceRhythmProposals } from "@/lib/flow/automation/store"
import { listRhythmOutcomes, loadEngineJournal } from "@/lib/flow/engine/store"
import { getAgentSettings, saveExtraMode } from "@/lib/flow/agent/settings-store"

const A = 1
const B = 2
const NOW = new Date("2026-12-07T10:00:00Z")
const company = (id: number) => ({ id, name: `Atelier ${id}`, slug: `a${id}`, timezone: "Europe/Paris", city: null })
let pg: PGlite

const visit = (date: string, over: Record<string, unknown> = {}) => ({
  bookingId: Number(date.replace(/-/g, "")),
  name: "Julie Martin",
  email: "julie@x.fr",
  phone: "",
  date,
  status: "completed",
  serviceId: 3,
  serviceName: "Lavage complet",
  vehicleTypeId: 10,
  vehicleTypeName: "Citadine",
  vehicleModel: "Clio",
  ...over,
})
/** Vient tous les 30 jours, dernier passage le 25 octobre : attendue le 24 novembre. */
const julie = [visit("2026-09-25"), visit("2026-10-25")]
const rows = async <T,>(q: string) => (await pg.query<T>(q)).rows
const messages = (companyId = A) =>
  rows<{ id: number; status: string; reason: string | null; payload: Record<string, unknown> }>(
    `SELECT id, status, reason, payload FROM flow_messages WHERE "companyId" = ${companyId} AND kind = 'followup' ORDER BY id`,
  )
const sentText = () => (h.sms.mock.calls[0] ?? h.email.mock.calls[0])?.[0] as { message?: string; html?: string }

beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = "test-secret-l153"
  process.env.NEXT_PUBLIC_ROOT_DOMAIN = "detail.test"
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text NOT NULL, slug text NOT NULL, timezone text DEFAULT 'Europe/Paris', city text);
    CREATE TABLE services (id serial PRIMARY KEY, "companyId" int);
    CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" int, "customerName" text, "customerEmail" text, status text, date date, "startTime" text, "createdAt" timestamp DEFAULT now());
    CREATE TABLE leads (id serial PRIMARY KEY, "companyId" int);
    CREATE TABLE settings (id serial PRIMARY KEY, "companyId" int, review_request_enabled boolean DEFAULT false);
    CREATE TABLE sms_credits (id serial PRIMARY KEY, "companyId" int, balance int, purchased int DEFAULT 0, "updatedAt" timestamp);
    INSERT INTO companies (name, slug) VALUES ('Atelier 1', 'a1'), ('Atelier 2', 'a2');
  `)
  await pg.exec(readFileSync("scripts/flow-automatisations-migration.sql", "utf8"))
  await pg.exec(readFileSync("scripts/flow-agent-migration.sql", "utf8"))
  await pg.exec(`CREATE TABLE custom_requests (id serial PRIMARY KEY, "companyId" int)`)
  await pg.exec(readFileSync("scripts/l91-automatisations-migration.sql", "utf8"))
  h.db = drizzle(pg)
})
afterAll(async () => {
  await pg.close()
})
beforeEach(async () => {
  await pg.exec(`TRUNCATE flow_messages, flow_opt_outs, flow_agent_settings, flow_automation_settings, bookings, automation_rules, automation_sends`)
  h.gapOutcomes = {}
  vi.clearAllMocks()
  h.email.mockResolvedValue({ ok: true, id: "e1" })
  h.promo.mockResolvedValue({ id: 5, code: "BCDFGH2345" })
  h.habits = { [A]: julie }
  h.slots = { "2026-12-08": [], "2026-12-09": ["09:00", "10:30", "15:00"] }
  h.maxSet = false
  h.gapMode = "ask"
  h.linkDead = false
  h.price = 8900
})

const prepare = (id = A) => prepareRhythmFollowups(company(id), NOW)
const send = async () => deliverFlowMessage(A, (await messages())[0].id, ["proposed"], ["followup"], NOW)

describe("L153 — qui est en retard", () => {
  const { habits, upcoming } = computeHabits(julie, "2026-12-07")
  const pick = (over: Partial<Parameters<typeof overdueHabits>[1]> = {}) =>
    overdueHabits(habits, { today: "2026-12-07", upcoming, optedOut: new Set(), recentlyContacted: new Set(), ...over })

  it("prestation habituelle et gabarit du client", () => {
    expect(pick()[0]).toMatchObject({ serviceId: 3, serviceName: "Lavage complet", vehicleTypeId: 10, rhythmDays: 30, nextDue: "2026-11-24" })
  })
  it("exclu avec un rendez-vous à venir, désinscrit ou déjà contacté", () => {
    const julieKey = new Set(["julie@x.fr"])
    expect(pick({ upcoming: julieKey })).toEqual([])
    expect(pick({ optedOut: julieKey })).toEqual([])
    expect(pick({ recentlyContacted: julieKey })).toEqual([])
  })
  it("pas encore en retard, ou en retard de plus de 30 jours : rien", () => {
    expect(pick({ today: "2026-11-24" })).toEqual([])
    expect(pick({ today: "2026-12-25" })).toEqual([])
  })
})

describe("L153 — préparation", () => {
  it("« Me demande avant » par défaut : proposition, rien d'envoyé, aucun code", async () => {
    expect(await prepare()).toBe(1)
    const [m] = await messages()
    expect(m.status).toBe("proposed")
    expect(m.payload).toMatchObject({ rhythm: true, rhythmDays: 30, vehicleTypeId: 10, serviceName: "Lavage complet", dueBy: "2026-12-24" })
    expect(h.email).not.toHaveBeenCalled()
    expect(h.promo).not.toHaveBeenCalled()
  })

  it("l'ancien accord d'envoi automatique L130 ne suffit pas ; le nouveau choix met en file", async () => {
    await pg.exec(`INSERT INTO flow_automation_settings ("companyId", followups_auto_send) VALUES (1, true)`)
    await prepare()
    expect((await messages())[0].status).toBe("proposed")
    await pg.exec(`TRUNCATE flow_messages; INSERT INTO flow_agent_settings ("companyId", modes) VALUES (1, '{"rhythm":"auto"}')`)
    await prepare()
    expect((await messages())[0].status).toBe("queued")
  })

  it("« Arrêté » : rien", async () => {
    await pg.exec(`INSERT INTO flow_automation_settings ("companyId", followups_enabled) VALUES (1, false)`)
    expect(await prepare()).toBe(0)
  })

  it("jamais les deux : une relance L130 depuis le dernier passage bloque la relance de rythme", async () => {
    await pg.exec(`INSERT INTO flow_messages ("companyId", event_key, kind, status, contact, sent_at, created_at)
      VALUES (1, 'followup:1:3', 'followup', 'sent', 'julie@x.fr', '2026-10-27', '2026-10-27')`)
    expect(await prepare()).toBe(0)
  })

  it("rejouée : pas de doublon ; aucun créneau ou réservation fermée : rien", async () => {
    await prepare()
    expect(await prepare()).toBe(0)
    await pg.exec(`TRUNCATE flow_messages`)
    h.slots = {}
    expect(await prepare()).toBe(0)
    h.slots = { "2026-12-09": ["09:00"] }
    h.linkDead = true
    expect(await prepare()).toBe(0)
  })

  it("plafond par semaine réglé par le pro", async () => {
    await pg.exec(`INSERT INTO flow_agent_settings ("companyId", knobs) VALUES (1, '{"rhythmPerWeek":5}')`)
    h.habits[A] = Array.from({ length: 8 }, (_, i) => julie.map((v) => ({ ...v, email: `c${i}@x.fr` }))).flat()
    expect(await prepare()).toBe(5)
  })
})

describe("L153 — envoi", () => {
  it("prestation habituelle et 2 vrais créneaux, sans prix ni code par défaut", async () => {
    await prepare()
    expect(await send()).toEqual({ ok: true, status: "sent" })
    const { html } = sentText()
    expect(html).toContain("Lavage complet de la Clio")
    expect(html).toContain("09:00 ou 10:30")
    expect(html).not.toContain("€")
    expect(html).not.toContain("promo=")
    expect(html).toContain("date=2026-12-09")
    expect(html).toContain("Ne plus recevoir")
    expect(h.promo).not.toHaveBeenCalled()
  })

  it("réduction seulement si le pro l'a enregistrée dans les jours creux", async () => {
    h.maxSet = true
    await prepare()
    await send()
    expect(sentText().html).toContain("79 € au lieu de 89 €")
    expect(sentText().html).toContain("promo=BCDFGH2345")
    expect(h.promo).toHaveBeenCalledWith(A, expect.objectContaining({ discountCents: 1000, serviceId: 3, date: "2026-12-09" }))
  })

  it("jours creux arrêtés : aucune réduction", async () => {
    h.maxSet = true
    h.gapMode = "off"
    await prepare()
    await send()
    expect(h.promo).not.toHaveBeenCalled()
  })

  it("échec d'envoi : le code est désactivé", async () => {
    h.maxSet = true
    h.email.mockResolvedValue({ ok: false })
    await prepare()
    expect((await send()).ok).toBe(false)
    expect(h.deactivate).toHaveBeenCalledWith(A, 5)
  })

  it("réservé entre-temps ou offre de jour creux reçue : rien", async () => {
    await prepare()
    await pg.exec(`INSERT INTO flow_messages ("companyId", event_key, kind, status, contact) VALUES (1, 'gap:x', 'gap', 'sent', 'julie@x.fr')`)
    expect(await send()).toMatchObject({ ok: false, reason: "recent_followup" })
    expect(h.email).not.toHaveBeenCalled()
  })

  it("une relance de rythme envoyée bloque l'offre de jour creux (30 jours)", async () => {
    await prepare()
    await send()
    expect(await listRecentlyOffered(A)).toEqual(new Set(["julie@x.fr"]))
    expect(await listRecentlyOffered(B)).toEqual(new Set())
  })
})

describe("L153 — journal et entreprises", () => {
  it("la réservation faite après la relance est racontée, chez ce seul tenant", async () => {
    await prepare()
    await send()
    await pg.exec(`INSERT INTO bookings ("companyId", "customerName", "customerEmail", status, date, "startTime", "createdAt")
      VALUES (1, 'Julie Martin', 'julie@x.fr', 'confirmed', '2026-12-10', '10:00', now() + interval '1 minute')`)
    const lines = await loadEngineJournal(A, "Europe/Paris", new Date())
    expect(lines.map((l) => l.text)).toContain("Julie a réservé jeudi 10 décembre à 10:00 après la relance.")
    expect(await loadEngineJournal(B, "Europe/Paris", new Date())).toEqual([])
  })

  it("le tenant B ne peut ni voir ni envoyer la proposition du tenant A", async () => {
    await prepare()
    const id = (await messages())[0].id
    expect(await deliverFlowMessage(B, id, ["proposed"], ["followup"], NOW)).toMatchObject({ ok: false, status: "not_found" })
    expect(await prepare(B)).toBe(0)
    expect(h.email).not.toHaveBeenCalled()
  })
})

describe("L153 — corrections de revue", () => {
  const capReached = () =>
    pg.exec(`INSERT INTO flow_agent_settings ("companyId", knobs) VALUES (1, '{"rhythmPerWeek":5}');
      INSERT INTO flow_messages ("companyId", event_key, kind, status, contact, sent_at, payload)
      SELECT 1, 'r' || i, 'followup', 'sent', 'c' || i, now(), '{"rhythm":true}' FROM generate_series(1, 5) i`)

  it.each([
    ["week_cap", capReached],
    ["no_slot", async () => void (h.slots = {})],
    ["booking_closed", async () => void (h.linkDead = true)],
  ])("motif temporaire %s : la proposition reste en attente", async (reason, block) => {
    await prepare()
    const id = (await messages())[0].id
    await block()
    expect(await deliverFlowMessage(A, id, ["proposed"], ["followup"], NOW)).toMatchObject({ ok: false, reason })
    expect((await messages()).find((m) => m.id === id)).toMatchObject({ status: "proposed", reason })
    expect(h.email).not.toHaveBeenCalled()
  })

  it("réduction au moins égale au prix : jamais d'offre à 0 €, message sans prix ni code", async () => {
    h.maxSet = true
    h.price = 1000
    await prepare()
    await send()
    expect(sentText().html).not.toContain("€")
    expect(h.promo).not.toHaveBeenCalled()
  })

  it("client sans e-mail : une réservation à e-mail vide n'est jamais comptée", async () => {
    await pg.exec(`INSERT INTO flow_messages ("companyId", event_key, kind, status, contact, recipient_name, recipient_email, sent_at, payload)
      VALUES (1, 'r', 'followup', 'sent', '0611', 'Marc', '', now(), '{"rhythm":true}');
      INSERT INTO bookings ("companyId", "customerEmail", status, date, "startTime", "createdAt")
      VALUES (1, '', 'confirmed', '2026-12-10', '10:00', now() + interval '1 minute')`)
    expect((await listRhythmOutcomes(A)).map((o) => o.ok)).toEqual([false])
    expect((await loadEngineJournal(A, "Europe/Paris", new Date())).map((l) => l.text).join()).not.toContain("a réservé")
  })

  it("le réglage « rythme » enregistré par A ne touche pas B", async () => {
    await pg.exec(`INSERT INTO flow_automation_settings ("companyId", followups_auto_send) VALUES (1, true), (2, true);
      INSERT INTO flow_agent_settings ("companyId", modes) VALUES (2, '{"rhythm":"ask"}')`)
    await saveExtraMode(A, "rhythm", "auto")
    expect((await getAgentSettings(A, true)).rhythmAuto).toBe(true)
    expect((await getAgentSettings(B, true)).rhythmAuto).toBe(false)
  })

  it("20 relances bloquées en file ne retiennent pas la relance d'entretien arrivée après", async () => {
    await pg.exec(`INSERT INTO flow_messages ("companyId", event_key, kind, status, contact, reason, payload)
      SELECT 1, 'r' || i, 'followup', 'queued', 'c' || i, 'no_slot', '{"rhythm":true}' FROM generate_series(1, 20) i;
      INSERT INTO flow_messages ("companyId", event_key, kind, status, contact) VALUES (1, 'followup:1:3', 'followup', 'queued', 'marc@x.fr')`)
    const queued = await listQueued(A, ["followup"], 20)
    expect(queued[0].contact).toBe("marc@x.fr")
    expect(queued).toHaveLength(20)
  })

  it("le délai de 30 jours part de l'envoi, pas de la préparation", async () => {
    await pg.exec(`INSERT INTO flow_messages ("companyId", event_key, kind, status, contact, created_at, sent_at, payload)
      VALUES (1, 'r', 'followup', 'sent', 'julie@x.fr', now() - interval '31 days', now() - interval '1 day', '{"rhythm":true}')`)
    expect(await listRecentlyOffered(A)).toEqual(new Set(["julie@x.fr"]))
  })

  it("retirer la proposition au rythme chez A ne touche pas celle de B", async () => {
    await pg.exec(`INSERT INTO flow_messages ("companyId", event_key, kind, status, contact, payload)
      VALUES (1, 'r', 'followup', 'proposed', 'julie@x.fr', '{"rhythm":true}'), (2, 'r', 'followup', 'proposed', 'julie@x.fr', '{"rhythm":true}')`)
    await replaceRhythmProposals(A, "julie@x.fr")
    expect((await messages(A))[0].status).toBe("dismissed")
    expect((await messages(B))[0].status).toBe("proposed")
  })
})

describe("L153 — dernière revue", () => {
  const auto = (cents?: number) => saveExtraMode(A, "rhythm", "auto", cents)
  const sendAuto = async () => deliverFlowMessage(A, (await messages())[0].id, ["queued"], ["followup"], NOW)
  const optIn = () => pg.exec(`INSERT INTO flow_automation_settings ("companyId", followups_auto_send) VALUES (1, true)`)
  const l91 = (companyId: number) =>
    pg.exec(`INSERT INTO automation_sends ("companyId", event_key, type, status, contact, sent_at)
      VALUES (${companyId}, 'a', 'inactive', 'sent', 'julie@x.fr', '2026-12-01')`)

  it("réduction apparue ou augmentée depuis l'accord : rien ne part seul, retour en proposition", async () => {
    await optIn()
    await auto(500)
    h.maxSet = true
    await prepare()
    expect(await sendAuto()).toMatchObject({ ok: false, status: "proposed", reason: "new_discount" })
    expect(h.email).not.toHaveBeenCalled()
    expect(h.promo).not.toHaveBeenCalled()
  })

  it("réduction au montant accepté : envoi automatique avec le code ; l'accord de A ne vaut pas pour B", async () => {
    await optIn()
    await auto(1000)
    h.maxSet = true
    await prepare()
    expect(await sendAuto()).toEqual({ ok: true, status: "sent" })
    expect(h.promo).toHaveBeenCalled()
    expect((await getAgentSettings(B, true)).rhythmCents).toBe(0)
  })

  it("client revenu depuis la préparation : rien", async () => {
    await prepare()
    h.habits[A] = [...julie, visit("2026-12-02")]
    expect(await send()).toMatchObject({ ok: false, status: "dismissed", reason: "already_booked" })
    expect(h.email).not.toHaveBeenCalled()
  })

  it("message automatique L91 récent : ni envoi, ni préparation ; celui de B ne bloque pas A", async () => {
    await l91(B)
    expect(await prepare()).toBe(1)
    await l91(A)
    expect(await send()).toMatchObject({ ok: false, reason: "recent_followup" })
    await pg.exec(`TRUNCATE flow_messages`)
    expect(await prepare()).toBe(0)
    expect(h.email).not.toHaveBeenCalled()
  })

  it("règle d'entretien L91 activée après la préparation : la ligne ne part pas", async () => {
    await prepare()
    await pg.exec(`INSERT INTO automation_rules ("companyId", type, enabled) VALUES (1, 'maintenance', true)`)
    expect(await send()).toMatchObject({ ok: false, status: "dismissed", reason: "replaced" })
  })

  it("ce que Flow a appris des jours creux est écrit au journal, chez ce seul tenant", async () => {
    h.gapOutcomes[A] = Array.from({ length: 12 }, (_, i) => ({
      sentAt: new Date("2026-12-01T17:00:00Z"),
      date: i < 6 ? "2026-12-02" : "2026-12-05",
      bookedAt: i === 0 ? new Date("2026-12-01T18:00:00Z") : null,
      totalCents: 7900,
    }))
    const texts = (await loadEngineJournal(A, "Europe/Paris", NOW, { gaps: true })).map((l) => l.text)
    expect(texts.some((t) => t.startsWith("Jours creux : Prochaine fois, j'écris la veille"))).toBe(true)
    expect(await loadEngineJournal(B, "Europe/Paris", NOW)).toEqual([])
  })
})
