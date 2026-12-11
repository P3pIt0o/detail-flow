import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/** L137 — un test par point bloquant ou majeur des revues. */
const { holder, mails } = vi.hoisted(() => ({
  holder: { db: null as unknown, slots: ["09:00", "14:00"], memory: null as unknown },
  mails: vi.fn(),
}))
vi.mock("@/lib/sms/send", () => ({ sendSms: vi.fn(async () => ({ ok: false })) }))
vi.mock("@/lib/flow/daily/facts", () => ({
  loadFacts: async () => ({ visits7: null, abandonedPayments30: 0, emptyDay: null, emptyDays7: 0, formerClients: 0, reviewCandidates: 0, pendingFollowups: 0, longerService: null, surchargeIssues: 0, debriefIssues30: 0, servicePrice: null, bookings7: 5, bookingsPrev7: 5, completed7: 0, completedTotal: 9, serviceCount: 2, mobile: false, month: 12, partnersChannel: false, stage: "steady" }),
  recentReviewBookings: async () => [],
}))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
  pool: {},
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/email/send", () => ({ sendEmail: mails }))
vi.mock("@/lib/email/notifications", () => ({ sendBookingUpdatedEmail: vi.fn(async () => {}) }))
vi.mock("@/lib/flow/server", () => ({ getFlowProfile: async () => null }))
vi.mock("@/lib/flow/social/store", () => ({ getAccount: async () => null }))
vi.mock("@/lib/flow/memory/store", () => ({ getMemory: async () => holder.memory, saveMemory: async () => true }))
vi.mock("@/lib/flow/prospects-store", () => ({ loadProspectSetup: async () => ({ catalog: [] }) }))
vi.mock("@/lib/booking/availability", () => ({
  getAvailability: async (date: string) => ({ date, available: true, slots: holder.slots }),
  timeToMinutes: (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)),
  minutesToTime: (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`,
}))
vi.mock("@/lib/booking/queries", () => ({ getSettings: async () => ({}), getActiveBookingsForDate: async () => [], countVehiclesForDate: async () => 0 }))
vi.mock("@/lib/calendar-sync/store", () => ({ getExternalBusyForDate: async () => ({ fullDay: false, ranges: [] }) }))

import { hasReschedule, loadReschedule, proposeReschedule, withdrawReschedule } from "@/lib/booking/reschedule"
import { approveOutreach, dropStaleFirstEmails, dueFollowUps, hasUsableLead, listOutreach, prepareOutreach, type OutreachDeps, type OutreachRow } from "@/lib/flow/agent/outreach"
import { buildPlan, type ActionKind, type PlanData } from "@/lib/flow/agent/plan"
import { getAgentPack } from "@/lib/flow/agent/pack"
import { automationExamples } from "@/lib/flow/agent/examples"
import { planTodo, recentFollowups, weekReview } from "@/lib/flow/agent/service"
import { runFlowAgent } from "@/lib/flow/agent/run"
import { loadAgentView } from "@/lib/flow/agent/view"
import { deliverFlowMessage } from "@/lib/flow/automation/send"
import { ensureDailyPoint } from "@/lib/flow/daily/service"
import { linkSentence } from "@/lib/flow/agent/digest-links"
import { planDaily, type DailyAutonomy } from "@/lib/flow/daily/point"
import { workDigest } from "@/lib/flow/daily/service"
import type { DailyFacts } from "@/lib/flow/daily/types"
import { getFlowDailyPack } from "@/lib/flow/packs"
import { defaultMemory } from "@/lib/flow/memory/model"

const A = 1
const B = 2
const NOW = new Date("2026-12-08T09:00:00Z")
const WEEK = "2026-12-07"
const pack = getAgentPack()
const deps: OutreachDeps = { env: {}, findEmail: async (w) => `contact@${new URL(w).hostname}`, send: async () => ({ ok: true }) }
const act = (angle: string, kind: ActionKind, extra: Partial<PlanData["actions"][number]> = {}) => ({
  angle, kind, title: pack.angles.find((a) => a.key === angle)!.title, gain: "", isNew: false, removed: false, executedAt: null, outcome: null, ...extra,
})
let pg: PGlite
const row = (id: number, leadId: number, step: number, status: string, extra: Partial<OutreachRow> = {}): OutreachRow => ({
  id, leadId, planId: 1, name: `G${leadId}`, email: "contact@g.fr", step, status, approved: true,
  sentAt: status === "sent" ? new Date("2026-12-01T09:00:00Z") : null, repliedAt: null, leadStatus: "CONTACTED", ...extra,
})

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text, slug text, timezone text, city text, status text);
    CREATE TABLE services (id serial PRIMARY KEY, "companyId" integer);
    CREATE TABLE settings (id serial PRIMARY KEY, "companyId" integer, "businessName" text, "businessEmail" text, "businessAddress" text, review_request_enabled boolean DEFAULT false, "updatedAt" timestamp);
    CREATE TABLE leads (id serial PRIMARY KEY, "companyId" integer, status text DEFAULT 'NEW', source text DEFAULT 'FLOW', "contactName" text, email text,
      "contactedAt" timestamp, "nextFollowUpAt" timestamp, "sourceMetadata" jsonb, "updatedAt" timestamp);
    CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" integer, status text, location_type text, date date, "startTime" text, "endTime" text,
      "totalDurationMin" integer, "customerName" text, "customerEmail" text, "manageToken" text, "createdAt" timestamp DEFAULT now());
    CREATE TABLE sms_credits (id serial PRIMARY KEY, "companyId" integer, balance integer, purchased integer);
    CREATE TABLE flow_proposals (id serial PRIMARY KEY, "companyId" integer, day text, point jsonb, source text, sms_status text,
      created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now(), UNIQUE ("companyId", day));
    CREATE TABLE booking_items (id serial PRIMARY KEY, "bookingId" integer);
    INSERT INTO companies (name, slug, timezone, status) VALUES ('A', 'a', 'Europe/Paris', 'ACTIVE'), ('B', 'b', 'Europe/Paris', 'ACTIVE');`)
  await pg.exec(readFileSync("scripts/flow-automatisations-migration.sql", "utf8"))
  await pg.exec(readFileSync("scripts/flow-agent-migration.sql", "utf8"))
  holder.db = drizzle(pg)
})
afterAll(async () => {
  await pg.close()
})
beforeEach(async () => {
  holder.slots = ["09:00", "14:00"]
  holder.memory = null
  vi.unstubAllGlobals()
  mails.mockReset().mockResolvedValue({ ok: true })
  await pg.exec(`DELETE FROM flow_outreach; DELETE FROM leads; DELETE FROM flow_week_plans; DELETE FROM flow_messages; DELETE FROM flow_reschedules; DELETE FROM bookings; DELETE FROM flow_agent_settings; DELETE FROM flow_proposals`)
})

async function addLead(companyId: number, name: string, category = "repair_shops", status = "NEW") {
  const r = await pg.query<{ id: number }>(`INSERT INTO leads ("companyId", "contactName", status, "sourceMetadata") VALUES ($1, $2, $3, $4) RETURNING id`, [
    companyId, name, status, JSON.stringify({ category, website: `https://${name}.fr` }),
  ])
  return r.rows[0].id
}
async function addPlan(companyId: number, week: string, actions: PlanData["actions"], status = "validated") {
  const r = await pg.query<{ id: number }>(`INSERT INTO flow_week_plans ("companyId", week, status, data) VALUES ($1, $2, $3, $4) RETURNING id`, [
    companyId, week, status, JSON.stringify({ goal: "", actions, exhausted: false }),
  ])
  return { id: r.rows[0].id, week, status: status as "validated", data: { goal: "", actions, exhausted: false } }
}

describe("B1 et M7 — les e-mails non approuvés d'une semaine passée ou d'un plan écarté", () => {
  it("sont retirés, le prospect redevient disponible ; l'approuvé et le tenant B restent", async () => {
    await addLead(A, "un")
    await addLead(B, "deux")
    await prepareOutreach(A, { planId: 1, angle: "repair_shops", category: "repair_shops" }, NOW, deps)
    await prepareOutreach(B, { planId: 1, angle: "repair_shops", category: "repair_shops" }, NOW, deps)
    await addLead(A, "trois")
    await prepareOutreach(A, { planId: 2, angle: "repair_shops", category: "repair_shops" }, NOW, deps)
    await approveOutreach(A, 2)

    await dropStaleFirstEmails(A, 3)
    expect((await listOutreach(A)).map((o) => o.planId)).toEqual([2])
    expect(await listOutreach(B)).toHaveLength(1)
    expect(await prepareOutreach(A, { planId: 3, angle: "repair_shops", category: "repair_shops" }, NOW, deps)).toBe(1)
    // Plan écarté ou pas encore validé : rien de non approuvé ne reste.
    await dropStaleFirstEmails(A, null)
    expect((await listOutreach(A)).every((o) => o.approved)).toBe(true)
  })
})

describe("Sécurité 2 — toutes les relances prévues sont annoncées", () => {
  it("sans limite de 5, relance en attente comprise ; relance partie ou réponse : plus d'annonce", () => {
    const rows = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => row(n, n, 1, "sent"))
    rows.push(row(20, 1, 2, "pending"), row(21, 2, 2, "sent"))
    rows[2] = row(3, 3, 1, "sent", { repliedAt: NOW })
    expect(dueFollowUps(rows, "2026-12-08", "Europe/Paris", false).map((f) => f.id)).toEqual([1, 4, 5, 6, 7, 8])
  })

  it("n'annonce jamais une relance qui ne peut pas partir", () => {
    const due = (rows: OutreachRow[], auto: boolean) => dueFollowUps(rows, "2026-12-08", "Europe/Paris", auto).map((f) => f.id)
    for (const leadStatus of ["LOST", "APPOINTMENT_BOOKED", "CLIENT"]) expect(due([row(1, 1, 1, "sent", { leadStatus })], true)).toEqual([])
    expect(due([row(1, 1, 1, "sent", { approved: false })], false)).toEqual([])
    expect(due([row(1, 1, 1, "sent", { approved: false })], true)).toEqual([1])
    expect(due([row(1, 1, 1, "sent"), row(2, 1, 2, "pending", { approved: false })], false)).toEqual([])
  })
})

describe("B1 — passage à la semaine suivante par la passe planifiée", () => {
  it("dix e-mails jamais approuvés ne bloquent pas la préparation de la semaine d'après", async () => {
    process.env.NOTIFICATIONS_ENABLED = "true"
    for (let i = 0; i < 12; i++) await addLead(A, `g${i}`)
    const first = await addPlan(A, WEEK, [act("repair_shops", "prospect")])
    await runFlowAgent(NOW, deps)
    expect((await listOutreach(A)).map((o) => o.planId)).toEqual(Array(10).fill(first.id))
    const second = await addPlan(A, "2026-12-14", [act("repair_shops", "prospect")])
    await runFlowAgent(new Date("2026-12-14T09:00:00Z"), deps)
    expect((await listOutreach(A)).map((o) => o.planId)).toEqual(Array(10).fill(second.id))
    delete process.env.NOTIFICATIONS_ENABLED
  })
})

describe("M6 — la page demande une recherche quand il n'y a personne à contacter", () => {
  it("needsSearch suit les prospects disponibles", async () => {
    await addPlan(A, WEEK, [act("repair_shops", "prospect")])
    expect((await loadAgentView(A, "Europe/Paris", NOW, false))!.needsSearch).toBe(true)
    await addLead(A, "un")
    expect((await loadAgentView(A, "Europe/Paris", NOW, false))!.needsSearch).toBe(false)
    expect(readFileSync("components/flow/week-plan.tsx", "utf8")).toMatch(/view\.needsSearch[\s\S]*\/admin\/flow\/prospects/)
  })
})

describe("M2 — le point du jour ne montre que le travail réellement en attente", () => {
  it("e-mails à approuver et relances proposées : présents tant qu'ils attendent ; avis : leur propre sujet", async () => {
    const plan = await addPlan(A, WEEK, [act("repair_shops", "prospect"), act("followups", "followups"), act("reviews", "reviews")])
    await pg.exec(`INSERT INTO flow_agent_settings ("companyId", modes) VALUES (1, '{"prospecting":"ask","reviews":"ask"}')`)
    expect(await planTodo(A, NOW, "Europe/Paris")).toEqual([])
    await addLead(A, "un")
    await prepareOutreach(A, { planId: plan.id, angle: "repair_shops", category: "repair_shops" }, NOW, deps)
    await pg.exec(`INSERT INTO flow_messages ("companyId", event_key, kind, status, recipient_name) VALUES (1, 'p1', 'followup', 'proposed', 'Léa')`)
    expect(await planTodo(A, NOW, "Europe/Paris")).toEqual([act("repair_shops", "prospect").title, act("followups", "followups").title])
    await approveOutreach(A, plan.id)
    await pg.exec(`UPDATE flow_messages SET status = 'sent'`)
    expect(await planTodo(A, NOW, "Europe/Paris")).toEqual([])
  })

  it("le point du jour reprend le plan validé", async () => {
    await addPlan(A, WEEK, [act("vtc", "manual")])
    holder.memory = { ...defaultMemory(), enabled: true }
    const r = await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: NOW, passive: true })
    expect(r!.point.proposals.map((p) => p.topic)).toEqual(["week_plan"])
    expect(r!.point.proposals[0].detail).toContain(act("vtc", "manual").title)
  })
})

describe("Sécurité 3 — à l'envoi", () => {
  const rainyDay = "2026-12-10"
  const forecast = () => {
    const time = Array.from({ length: 72 }, (_, i) => new Date(Date.parse("2026-12-08T00:00:00Z") + i * 3_600_000).toISOString().slice(0, 16))
    vi.stubGlobal("fetch", async (url: string) =>
      new Response(
        JSON.stringify(
          url.includes("geocoding")
            ? { results: [{ latitude: 45.9, longitude: 6.1 }] }
            : { hourly: { time, precipitation: time.map((t) => (t.startsWith(rainyDay) ? 50 : 0)), temperature_2m: time.map(() => 12) } },
        ),
      ),
    )
  }
  async function alert(email: string | null) {
    forecast()
    await pg.exec(`UPDATE companies SET city = 'Annecy' WHERE id = 1;
      INSERT INTO bookings (id, "companyId", status, location_type, date, "startTime", "endTime", "totalDurationMin", "customerName")
      VALUES (10, 1, 'confirmed', 'client', '2026-12-09', '10:00', '12:00', 120, 'Léa')`)
    const r = await pg.query<{ id: number }>(
      `INSERT INTO flow_messages ("companyId", event_key, kind, status, "bookingId", recipient_name, recipient_email, payload)
       VALUES (1, 'w1', 'weather', 'proposed', 10, 'Léa', $1, '{"weather":"rain","date":"2026-12-09","time":"10:00"}') RETURNING id`,
      [email],
    )
    return deliverFlowMessage(A, r.rows[0].id, ["proposed"], ["weather"], NOW)
  }
  const proposals = async () => (await pg.query<{ slots: Array<{ date: string }> }>(`SELECT slots FROM flow_reschedules`)).rows

  it("aucun créneau le jour où la pluie est aussi prévue", async () => {
    expect(await alert("lea@example.fr")).toMatchObject({ ok: true })
    const [p] = await proposals()
    expect(p.slots.length).toBeGreaterThan(0)
    expect(p.slots.map((s) => s.date)).not.toContain(rainyDay)
  })

  it("e-mail en échec ou client sans contact : la proposition est retirée", async () => {
    mails.mockResolvedValue({ ok: false })
    expect(await alert("lea@example.fr")).toMatchObject({ ok: false, reason: "send_failed" })
    expect(await proposals()).toEqual([])
    await pg.exec(`DELETE FROM bookings; DELETE FROM flow_messages`)
    expect(await alert(null)).toMatchObject({ ok: false, reason: "no_contact" })
    expect(await proposals()).toEqual([])
  })
})

describe("M1 — bilan : chiffres de la semaine, par prospect", () => {
  it("catégories mélangées, relance d'un ancien plan comptée, trois rendez-vous valent trois", async () => {
    const plan = await addPlan(A, WEEK, [act("repair_shops", "prospect"), act("rentals", "prospect")])
    const leads = []
    for (const [name, cat] of [["g1", "repair_shops"], ["g2", "repair_shops"], ["g3", "rentals"]]) leads.push(await addLead(A, name, cat, "APPOINTMENT_BOOKED"))
    await pg.exec(`UPDATE leads SET "updatedAt" = '2026-12-08 10:00'`)
    for (const [i, angle] of ["repair_shops", "repair_shops", "rentals"].entries()) {
      await pg.query(`INSERT INTO flow_outreach ("companyId", "leadId", "planId", angle, step, status, sent_day, sent_at) VALUES (1, $1, $2, $3, 1, 'sent', '2026-12-08', '2026-12-08 09:00')`, [leads[i], i === 2 ? 999 : plan.id, angle])
    }
    expect(await weekReview(A, plan, NOW)).toMatch(/^Cette semaine : 3 contacts contactés, 0 réponse, 3 rendez-vous\./)
    await pg.exec(`UPDATE flow_outreach SET step = 2; UPDATE leads SET status = 'CONTACTED'`)
    expect(await weekReview(A, plan, NOW)).toMatch(/^Cette semaine : 3 relances de prospection envoyées/)
    const other = await addPlan(B, WEEK, [act("repair_shops", "prospect")])
    expect(await weekReview(B, other, NOW)).toMatch(/aucun e-mail de prospection envoyé, 0 réponse, 0 rendez-vous/)
  })
})

describe("M2 — le reste du plan validé passe dans le point du jour", () => {
  it("actions à la main sans résultat et actions « demande avant », jamais celles que Flow exécute", async () => {
    await addPlan(A, WEEK, [act("vtc", "manual"), act("repair_shops", "prospect"), act("instagram", "instagram"), act("season_offer", "manual", { outcome: "client" }), act("neighbour_shops", "manual", { removed: true })])
    await pg.exec(`INSERT INTO flow_agent_settings ("companyId", modes) VALUES (1, '{"prospecting":"auto"}') ON CONFLICT ("companyId") DO UPDATE SET modes = EXCLUDED.modes`)
    const todo = await planTodo(A, NOW, "Europe/Paris")
    expect(todo).toEqual([act("vtc", "manual").title, act("instagram", "instagram").title])
    expect(await planTodo(B, NOW, "Europe/Paris")).toEqual([])

    const facts = { planTodo: todo, visits7: null, abandonedPayments30: 0, emptyDay: null, formerClients: 0, reviewCandidates: 0, pendingFollowups: 0, longerService: null, surchargeIssues: 0, servicePrice: null, emptyDays7: 0, bookings7: 5, bookingsPrev7: 5, completed7: 0, partnersChannel: false, stage: "steady" } as unknown as DailyFacts
    const autonomy: DailyAutonomy = { reviews: false, followups: false }
    const p = planDaily(facts, defaultMemory(), autonomy, getFlowDailyPack(), NOW).proposals
    expect(p.map((x) => x.topic)).toEqual(["week_plan"])
    expect(p[0].href).toBe("/admin/flow/clients-pros#plan")
    expect(p[0].detail).toContain(todo[0])
  })
})

describe("M3 — SMS : la prochaine action du plan quand rien n'a été fait", () => {
  it("n'envoie pas de SMS quand rien n'a été fait (pas de repli sur le plan)", async () => {
    await addPlan(A, WEEK, [act("repair_shops", "prospect")])
    expect(await workDigest(A, NOW, "Europe/Paris")).toBeNull()
    expect(await workDigest(B, NOW, "Europe/Paris")).toBeNull()
  })
})

describe("M4 — « Voir le message » montre les vrais messages", () => {
  it("avis, légende, plan, relance de prospection et client absent", () => {
    const e = automationExamples({ business: "Brillance", city: "Annecy", serviceName: "Lavage complet" })
    expect(e.prospecting.text).toContain("Je me permets de revenir vers vous")
    expect(e.prospecting.html).toContain("Ne plus recevoir de proposition")
    expect(e.prospecting.html).toContain("Brillance")
    expect(e.followups.text).toContain("cela fait un moment")
    expect(e.reviews.html).toContain("Laisser un avis")
    expect(e.instagram.text).toContain("#")
    expect(e.plan.text).toContain("Objectif : ")
    expect(e.plan.text).toContain(act("repair_shops", "prospect").title)
  })
})

describe("M5 — les publications entrent dans le plan à leur tour", () => {
  it("même quand relances et avis sont reconduits", () => {
    const kinds = new Set<ActionKind>(["prospect", "manual", "followups", "reviews", "instagram"])
    const ctx = { kinds, catalog: [], now: NOW }
    const first = buildPlan([], ctx, pack)
    const done = first.actions.map((a) => ({ ...a, executedAt: "2026-12-01T09:00:00Z", outcome: a.kind === "followups" ? ("meeting" as const) : null }))
    const next = buildPlan([{ week: "2026-11-30", status: "validated", data: { ...first, actions: done } }], ctx, pack)
    expect(next.actions.map((a) => a.angle)).toContain("instagram")
    expect(next.actions.length).toBeLessThanOrEqual(4)
  })
})

describe("M6 — aucun prospect exploitable : le pro est invité à en chercher", () => {
  it("par catégorie et par entreprise", async () => {
    await addLead(B, "autre")
    expect(await hasUsableLead(A, ["repair_shops"])).toBe(false)
    await addLead(A, "un")
    expect(await hasUsableLead(A, ["rentals"])).toBe(false)
    expect(await hasUsableLead(A, ["repair_shops"])).toBe(true)
  })
})

describe("M8 — résumé : le métier contacté, les liens dans la phrase, le détail des relances", () => {
  it("nomme la catégorie unique et découpe la phrase autour de ses liens", () => {
    const d = pack.digest({ contacted: 6, contactedNoun: "garages", followups: 3, posts: 0, replies: [], next: null })
    expect(d.sentence).toBe("Cette nuit, j'ai contacté 6 garages et relancé 3 clients.")
    const parts = linkSentence(d.sentence!, d.items)
    expect(parts.map((p) => p.text).join("")).toBe(d.sentence)
    expect(parts.filter((p) => p.href).map((p) => p.text)).toEqual(["contacté 6 garages", "relancé 3 clients"])
    expect(d.items[1].href).toBe("/admin/flow/reglages#relances")
  })
  it("liste les relances envoyées de la seule entreprise", async () => {
    await pg.exec(`INSERT INTO flow_messages ("companyId", event_key, kind, status, recipient_name, sent_at) VALUES (1, 'k1', 'followup', 'sent', 'Léa', now()), (2, 'k2', 'followup', 'sent', 'Marc', now())`)
    expect((await recentFollowups(A)).map((r) => r.name)).toEqual(["Léa"])
  })
})

describe("Sécurité 3 — décalage : créneaux hors mauvais temps, un lien par date, rien après un échec", () => {
  const visit = `INSERT INTO bookings (id, "companyId", status, location_type, date, "startTime", "endTime", "totalDurationMin", "customerName")
    VALUES (10, 1, 'confirmed', 'client', '2026-12-09', '10:00', '12:00', 120, 'Léa')`

  it("écarte les créneaux menacés et dit s'il s'agit de pluie ou de gel", async () => {
    await pg.exec(visit)
    const p = (await proposeReschedule(A, 10, NOW, 3, { kind: "frost", threatened: (date, time) => date === "2026-12-10" || time === "09:00" }))!
    expect(p.slots.some((s) => s.date === "2026-12-10" || s.time === "09:00")).toBe(false)
    expect((await loadReschedule(A, p.token, NOW))!.weather).toBe("frost")
    expect(readFileSync("app/(site)/reservation/deplacer/[token]/page.tsx", "utf8")).toMatch(/Du gel est annoncé[\s\S]*De la pluie est annoncée/)
  })

  it("un rendez-vous déplacé peut recevoir un nouveau lien ; un lien retiré aussi ; B ne retire rien", async () => {
    await pg.exec(visit)
    const p = (await proposeReschedule(A, 10, NOW, 3))!
    expect(await hasReschedule(A, 10, "2026-12-09", "10:00")).toBe(true)
    expect(await hasReschedule(A, 10, "2026-12-11", "10:00")).toBe(false)
    await withdrawReschedule(B, p.token)
    expect(await hasReschedule(A, 10, "2026-12-09", "10:00")).toBe(true)
    await withdrawReschedule(A, p.token)
    expect(await hasReschedule(A, 10, "2026-12-09", "10:00")).toBe(false)
    expect(await proposeReschedule(A, 10, NOW, 3)).not.toBeNull()
    await pg.exec(`UPDATE bookings SET date = '2026-12-10' WHERE id = 10`)
    expect(await proposeReschedule(A, 10, NOW, 3)).not.toBeNull()
  })
})
