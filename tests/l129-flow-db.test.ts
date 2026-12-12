import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L129 — point du jour, mémoire et débrief sur une VRAIE base PostgreSQL en
 * mémoire : migration rejouable, 1 point par jour, SMS seulement après
 * activation, autonomie, isolation entre entreprises, médiane régionale masquée
 * sous 5 entreprises, tables absentes sans écran cassé.
 */
const { holder, spies } = vi.hoisted(() => ({
  holder: { db: null as unknown, companyId: 1, notif: true, smsReady: true },
  spies: {
    sms: vi.fn(async (_c: number, _to: string, _m: string) => true),
    review: vi.fn(async (_c: number, _b: number) => "sent"),
  },
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/admin", () => ({
  ALL_ROLES: ["OWNER", "ADMIN", "EMPLOYEE"],
  requireCompanyMember: async () => ({ tenant: { id: holder.companyId, timezone: "Europe/Paris", customSiteKey: null }, role: "OWNER" }),
}))
vi.mock("@/lib/admin/nav", () => ({ showFlow: () => true }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/notifications/runtime", () => ({ notificationsRuntimeEnabled: () => holder.notif }))
vi.mock("@/lib/notifications/outbox", () => ({ requestReviewNow: spies.review }))
vi.mock("@/lib/flow/calls-store", () => ({ sendOwnerSms: spies.sms, ownerSmsReady: async () => holder.smsReady }))
vi.mock("@vercel/blob", () => ({ del: async () => {} }))
vi.mock("@/app/admin/(dashboard)/actions", () => ({ updateBookingStatus: async () => ({ ok: true }) }))
vi.mock("@/lib/invoice/actions", () => ({ addInvoicePayment: vi.fn(), createInvoiceFromBooking: vi.fn(), issueInvoice: vi.fn() }))

import * as schema from "@/lib/db/schema"
import { getMemory, resetFlowMemoryReadyCache, saveMemory } from "@/lib/flow/memory/store"
import { ensureDailyPoint, getPoint, loadDailyView, localToday, runFlowDailyPass, sendFreeText } from "@/lib/flow/daily/service"
import { regionDepositMedian, regionPriceMedian } from "@/lib/flow/daily/facts"
import { getDebrief, missingDebriefs, saveDebrief } from "@/lib/flow/debrief/store"
import { activateDailyAction, answerProposalAction, removeRuleAction, sendFreeTextAction } from "@/app/admin/(dashboard)/flow/point-actions"
import { saveDebriefAction } from "@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions"

const A = 1
const B = 2
const PROFILES = readFileSync(join(process.cwd(), "scripts/flow-profiles-migration.sql"), "utf8")
const MIGRATION = readFileSync(join(process.cwd(), "scripts/flow-memoire-migration.sql"), "utf8")
const NOW = new Date("2026-12-01T09:00:00Z") // 10:00 à Paris
const EARLY = new Date("2026-12-01T06:00:00Z") // 07:00 à Paris
let pg: PGlite

const BASE = `
  CREATE TABLE companies (id serial PRIMARY KEY, name text, slug text, timezone text NOT NULL DEFAULT 'Europe/Paris', phone text,
    "postalCode" text, country text NOT NULL DEFAULT 'FR', status text NOT NULL DEFAULT 'ACTIVE', "bookingMode" text NOT NULL DEFAULT 'LIVE',
    "customSiteKey" text);
  CREATE TABLE leads (id serial PRIMARY KEY, "companyId" int NOT NULL);
  CREATE TABLE settings ("companyId" int, "businessName" text, workshop_city text, "depositType" text NOT NULL DEFAULT 'none', "depositValue" int NOT NULL DEFAULT 0);
  CREATE TABLE services (id serial PRIMARY KEY, "companyId" int, name text, visible boolean DEFAULT true, "basePriceCents" int NOT NULL DEFAULT 0);
  CREATE TABLE business_hours (id serial PRIMARY KEY, "companyId" int, "dayOfWeek" int, "isOpen" boolean);
  CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" int, "isDemoData" boolean DEFAULT false, "customerName" text,
    "customerEmail" text, "customerPhone" text, date date, status text, "createdAt" timestamp NOT NULL DEFAULT now());
  CREATE TABLE booking_items (id serial PRIMARY KEY, "bookingId" int, "serviceName" text);
  CREATE TABLE payments (id serial PRIMARY KEY, "companyId" int, "bookingId" int, status text, "createdAt" timestamp NOT NULL DEFAULT now());
  CREATE TABLE notification_outbox (id serial PRIMARY KEY, "companyId" int, "bookingId" int, type text,
    recipient text, status text, updated_at timestamptz NOT NULL DEFAULT now());
`

async function setFlowPermissions(companyId: number, permissions: Record<string, boolean>) {
  await pg.query(
    `INSERT INTO flow_profiles ("companyId", stage, permissions, "answeredAt") VALUES ($1, 'regular', $2::jsonb, now())
     ON CONFLICT ("companyId") DO UPDATE SET permissions = EXCLUDED.permissions`,
    [companyId, JSON.stringify(permissions)],
  )
}

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(BASE)
  await pg.exec(PROFILES)
  await pg.exec(MIGRATION)
  await pg.exec(MIGRATION) // rejouable
  holder.db = drizzle(pg, { schema })
})

beforeEach(async () => {
  holder.companyId = A
  holder.notif = true
  holder.smsReady = true
  spies.sms.mockClear()
  spies.review.mockClear()
  spies.review.mockImplementation(async () => "sent")
  await pg.exec(`
    DELETE FROM flow_memory; DELETE FROM flow_proposals; DELETE FROM flow_debriefs; DELETE FROM flow_profiles;
    DELETE FROM payments; DELETE FROM booking_items; DELETE FROM bookings; DELETE FROM notification_outbox;
    DELETE FROM settings; DELETE FROM services; DELETE FROM companies;
    INSERT INTO companies (id, name, slug, phone, "postalCode") VALUES (1, 'A', 'ent-a', '06 12 34 56 78', '69003'), (2, 'B', 'ent-b', '06 98 76 54 32', '69007');
    INSERT INTO settings ("companyId", "businessName", "depositType", "depositValue") VALUES (1, 'Ent A', 'percent', 50), (2, 'Ent B', 'none', 0);
    INSERT INTO bookings (id, "companyId", "customerName", "customerEmail", date, status) VALUES
      (10, 1, 'Client A', 'a@ex.fr', '2026-11-30', 'completed'),
      (11, 1, 'Client A2', 'a2@ex.fr', '2026-11-29', 'pending_deposit'),
      (20, 2, 'Client B', 'b@ex.fr', '2026-11-30', 'completed');
    INSERT INTO payments ("companyId", "bookingId", status) VALUES (1, 11, 'cancelled'), (1, 11, 'cancelled'), (1, 11, 'cancelled');
  `)
})

afterEach(() => {
  delete process.env.FLOW_MAX_DAILY_TURNS
})

const activate = async (companyId: number, sms = true) => {
  holder.companyId = companyId
  expect(await activateDailyAction({ time: "08:00", sms })).toEqual({ ok: true })
  holder.companyId = A
}

describe("L129 — point du jour en base", () => {
  it("rien avant « Activer » ; après : un seul point par jour, une seule rédaction", async () => {
    expect(await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: NOW })).toBeNull()
    await activate(A)
    expect(await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: EARLY })).toBeNull()

    const ask = vi.fn(async () => null)
    const first = await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: NOW }, { ask })
    expect(first?.created).toBe(true)
    expect(first?.point.proposals[0]).toMatchObject({ topic: "abandoned_payments", id: "p1" })
    expect(first?.point.proposals[0].title).toContain("3 paiements")
    const second = await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: new Date(NOW.getTime() + 3600_000) }, { ask })
    expect(second?.created).toBe(false)
    expect(ask).toHaveBeenCalledTimes(1)
    const rows = await pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM flow_proposals WHERE "companyId" = 1`)
    expect(rows.rows[0].n).toBe(1)
  })

  it("autorisé = fait seul et rapporté ; sinon proposé, exécuté seulement après « Oui »", async () => {
    await activate(A)
    await setFlowPermissions(A, { suggestions: true, reviews: true })
    const auto = await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: NOW }, { ask: null, requestReview: spies.review })
    expect(spies.review).toHaveBeenCalledWith(A, 10)
    expect(auto?.point.done[0].text).toContain("1 client")
    expect(auto?.point.proposals.map((p) => p.topic)).not.toContain("review_requests")
    expect((await getMemory(A))?.outcomes[0].key).toBe("review_requests")

    await pg.exec(`DELETE FROM flow_proposals; DELETE FROM flow_profiles;`)
    spies.review.mockClear()
    const proposed = await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: NOW }, { ask: null, requestReview: spies.review })
    expect(spies.review).not.toHaveBeenCalled()
    expect(proposed?.point.proposals.map((p) => p.topic)).toContain("review_requests")
  })

  it("« Jamais » enregistré dans la mémoire du tenant ; la proposition ne revient pas", async () => {
    await activate(A)
    await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: new Date(), force: true }, { ask: null })
    const res = await answerProposalAction("p1", "never")
    expect(res.ok).toBe(true)
    expect((await getMemory(A))?.topics.abandoned_payments.state).toBe("never")
    await pg.exec(`DELETE FROM flow_proposals`)
    const again = await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: new Date(), force: true }, { ask: null })
    expect(again?.point.proposals.map((p) => p.topic)).not.toContain("abandoned_payments")
  })

  it("affichage de page (GET) : aucun envoi ni appel au modèle, l'action autorisée reste une proposition", async () => {
    await activate(A)
    await setFlowPermissions(A, { suggestions: true, reviews: true })
    const v = await loadDailyView(A, { timezone: "Europe/Paris", fallbackName: "A", phone: "0612345678", now: NOW })
    expect(spies.review).not.toHaveBeenCalled()
    expect(v?.point?.done).toEqual([])
    expect(v?.point?.proposals.map((p) => p.topic)).toContain("review_requests")
  })

  it("affichage avant le cron : point provisoire, mémoire intacte ; le cron le reprend (envoi autorisé + rédaction)", async () => {
    await activate(A)
    await setFlowPermissions(A, { suggestions: true, reviews: true })
    const before = await getMemory(A)
    await loadDailyView(A, { timezone: "Europe/Paris", fallbackName: "A", phone: "0612345678", now: NOW })
    expect((await getPoint(A, "2026-12-01"))?.source).toBe("passive")
    expect(await getMemory(A)).toEqual(before)

    const ask = vi.fn(async () => null)
    const cron = await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: NOW }, { ask, requestReview: spies.review })
    expect(cron?.created).toBe(true)
    expect(spies.review).toHaveBeenCalledWith(A, 10)
    expect(ask).toHaveBeenCalledTimes(1)
    expect((await getPoint(A, "2026-12-01"))?.source).not.toBe("passive")
    expect(cron?.point.done[0].text).toContain("1 client")

    // Repris une seule fois.
    const again = await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: NOW }, { ask, requestReview: spies.review })
    expect(again?.created).toBe(false)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it("point provisoire auquel le pro a répondu : le cron ne le remplace pas", async () => {
    await activate(A)
    await loadDailyView(A, { timezone: "Europe/Paris", fallbackName: "A", phone: "0612345678", now: NOW })
    const shown = (await getPoint(A, "2026-12-01"))!
    const answered = { ...shown.point, proposals: shown.point.proposals.map((p, i) => (i === 0 ? { ...p, answer: "later" } : p)) }
    await pg.query(`UPDATE flow_proposals SET point = $1 WHERE "companyId" = 1`, [JSON.stringify(answered)])
    const ask = vi.fn(async () => null)
    const cron = await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: NOW }, { ask })
    expect(cron?.created).toBe(false)
    expect(ask).not.toHaveBeenCalled()
    expect(cron?.point.proposals[0].answer).toBe("later")
  })

  it("ce qui a été fait est enregistré AVANT la rédaction ; une consigne posée pendant les envois n'est pas écrasée", async () => {
    await activate(A)
    await setFlowPermissions(A, { suggestions: true, reviews: true })
    const review = vi.fn(async () => {
      const m = (await getMemory(A))!
      await saveMemory(A, { ...m, rules: [{ id: "r1", text: "pas de SMS le dimanche", kind: "no_sms_day", day: 0, at: NOW.toISOString() }] }, null)
      return "sent"
    })
    let seenDone = -1
    const ask = vi.fn(async () => {
      seenDone = (await getPoint(A, "2026-12-01"))?.point.done.length ?? -1
      return null
    })
    await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: NOW }, { ask, requestReview: review })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(seenDone).toBe(1)
    const m = (await getMemory(A))!
    expect(m.rules.map((r) => r.id)).toContain("r1")
    expect(m.outcomes[0].key).toBe("review_requests")
  })

  it("consigne libre mémorisée, et limite d'échanges par jour", async () => {
    process.env.FLOW_MAX_DAILY_TURNS = "2"
    await activate(A)
    const r1 = await sendFreeTextAction("pas de SMS le dimanche")
    expect(r1).toMatchObject({ ok: true })
    expect((await getMemory(A))?.rules[0]).toMatchObject({ kind: "no_sms_day", day: 0 })
    await sendFreeText(A, { text: "je préfère les pros", timezone: "Europe/Paris" }, { ask: null })
    const r3 = await sendFreeText(A, { text: "encore un message", timezone: "Europe/Paris" }, { ask: null })
    expect(r3).toEqual({ ok: true, reply: "Je reprends demain : vous avez atteint le nombre d'échanges du jour." })
  })
})

describe("L129 — SMS du matin", () => {
  it("NOTIFICATIONS_ENABLED coupé : aucun accès, aucun SMS", async () => {
    holder.notif = false
    await activate(A)
    expect(await runFlowDailyPass(NOW, { ask: null, sendSms: spies.sms })).toEqual({ ran: false, reason: "disabled" })
    expect(spies.sms).not.toHaveBeenCalled()
  })

  it("SMS seulement pour l'entreprise activée, une seule fois par jour", async () => {
    await activate(A)
    const r = await runFlowDailyPass(NOW, { ask: null, sendSms: spies.sms, requestReview: spies.review })
    expect(r).toMatchObject({ ran: true, points: 1, sms: 1 })
    expect(spies.sms).toHaveBeenCalledTimes(1)
    expect(spies.sms.mock.calls[0][0]).toBe(A)
    expect(spies.sms.mock.calls[0][1]).toBe("33612345678")
    expect(spies.sms.mock.calls[0][2]).toMatch(/^Flow : /)
    await runFlowDailyPass(new Date(NOW.getTime() + 1800_000), { ask: null, sendSms: spies.sms })
    expect(spies.sms).toHaveBeenCalledTimes(1)
    expect(await getPoint(B, "2026-12-01")).toBeNull()
  })

  it("SMS décoché, consigne « pas de SMS ce jour-là » ou envoi refusé (crédit) : rien de plus", async () => {
    await activate(A, false)
    await runFlowDailyPass(NOW, { ask: null, sendSms: spies.sms })
    expect(spies.sms).not.toHaveBeenCalled()
    expect((await getPoint(A, "2026-12-01"))?.smsStatus).toBe("skipped")

    await pg.exec(`DELETE FROM flow_proposals`)
    await activate(A, true)
    const m = (await getMemory(A))!
    await saveMemory(A, { ...m, rules: [{ id: "r", text: "pas de SMS le mardi", kind: "no_sms_day", day: 2, at: NOW.toISOString() }] }, null)
    await runFlowDailyPass(NOW, { ask: null, sendSms: spies.sms })
    expect(spies.sms).not.toHaveBeenCalled()

    await pg.exec(`DELETE FROM flow_proposals`)
    await saveMemory(A, { ...m, rules: [] }, null)
    spies.sms.mockImplementationOnce(async () => false)
    await runFlowDailyPass(NOW, { ask: null, sendSms: spies.sms })
    expect((await getPoint(A, "2026-12-01"))?.smsStatus).toBe("failed")
    await runFlowDailyPass(new Date(NOW.getTime() + 1800_000), { ask: null, sendSms: spies.sms })
    expect(spies.sms).toHaveBeenCalledTimes(1)
  })

  it("budget de temps dépassé : les entreprises restantes passent au cron suivant", async () => {
    await activate(A)
    await activate(B)
    const clock = vi.fn<() => number>().mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValue(10_000)
    const r = await runFlowDailyPass(NOW, { ask: null, sendSms: spies.sms, budgetMs: 5_000, clock })
    expect(r).toMatchObject({ ran: true, points: 1, deferred: 1 })
    const r2 = await runFlowDailyPass(new Date(NOW.getTime() + 1800_000), { ask: null, sendSms: spies.sms })
    expect(r2).toMatchObject({ ran: true, points: 1 })
    expect(r2.deferred).toBeUndefined()
  })

  it("sans crédit SMS : l'écran le dit (smsPossible faux)", async () => {
    holder.smsReady = false
    const v = await loadDailyView(A, { timezone: "Europe/Paris", fallbackName: "A", phone: "0612345678" })
    expect(v?.smsPossible).toBe(false)
    expect(v?.memory.enabled).toBe(false)
  })
})

describe("L129 — isolation entre entreprises", () => {
  it("le tenant B ne lit ni ne modifie la mémoire, les propositions ni les débriefs de A", async () => {
    await activate(A)
    await sendFreeTextAction("pas de SMS le dimanche")
    await ensureDailyPoint(A, { timezone: "Europe/Paris", fallbackName: "A", now: new Date(), force: true }, { ask: null })
    const ruleId = (await getMemory(A))!.rules[0].id
    expect(await saveDebriefAction(10, { duration: "longer", issues: ["hair"], note: "ok" })).toMatchObject({ ok: true })

    holder.companyId = B
    expect(await answerProposalAction("p1", "never")).toEqual({ ok: false, error: "Proposition introuvable." })
    expect(await removeRuleAction(ruleId)).toEqual({ ok: false, error: "Règle inconnue." })
    expect(await saveDebriefAction(10, { duration: "as_planned", issues: [] })).toEqual({ ok: false, error: "Réservation introuvable." })
    expect((await getMemory(B))?.rules).toEqual([])
    expect(await getDebrief(B, 10)).toBeNull()
    expect(await missingDebriefs(B, [10])).toEqual([10])

    expect((await getMemory(A))?.rules).toHaveLength(1)
    const point = await getPoint(A, localToday(new Date(), "Europe/Paris").date)
    expect(point?.point.proposals[0]).toBeTruthy()
    expect(point?.point.proposals[0].answer).toBeNull()
    expect(await getDebrief(A, 10)).toEqual({ duration: "longer", issues: ["hair"], note: "ok" })
    expect(await missingDebriefs(A, [10, 999])).toEqual([999])
  })

  it("débrief : valeurs inconnues refusées ; réponse avec conseil du pack", async () => {
    expect(await saveDebriefAction(10, { duration: "longer", issues: ["inconnu"] })).toEqual({ ok: false, error: "Choix invalide." })
    const r = await saveDebriefAction(10, { duration: "as_planned", issues: ["odors"] })
    expect(r.ok && r.tip?.title).toBeTruthy()
  })
})

describe("L129 — médiane anonyme de la région", () => {
  async function peers(n: number, dep = "69", extra = "") {
    for (let i = 0; i < n; i++) {
      const id = 100 + i
      await pg.query(`INSERT INTO companies (id, name, slug, "postalCode" ${extra ? ', "bookingMode"' : ""}) VALUES ($1, 'P', $2, $3 ${extra ? ", $4" : ""})`, [
        id,
        `p${id}`,
        `${dep}001`,
        ...(extra ? [extra] : []),
      ])
      await pg.query(`INSERT INTO settings ("companyId", "depositType", "depositValue") VALUES ($1, 'percent', $2)`, [id, 20 + i * 5])
      await pg.query(`INSERT INTO services ("companyId", name, "basePriceCents") VALUES ($1, 'Nettoyage intérieur', $2)`, [id, 8000 + i * 1000])
    }
  }

  it("masquée sous 5 AUTRES entreprises actives (hors démos, hors autre département)", async () => {
    await peers(4)
    await pg.query(`INSERT INTO companies (id, name, slug, "postalCode", "bookingMode") VALUES (200, 'D', 'd', '69002', 'DEMO')`)
    await pg.query(`INSERT INTO settings ("companyId", "depositType", "depositValue") VALUES (200, 'percent', 90)`)
    await pg.query(`INSERT INTO companies (id, name, slug, "postalCode") VALUES (201, 'X', 'x', '75001')`)
    await pg.query(`INSERT INTO settings ("companyId", "depositType", "depositValue") VALUES (201, 'percent', 90)`)
    const region = { country: "FR", dep: "69" }
    expect(await regionDepositMedian(A, region)).toBeNull()
    expect(await regionPriceMedian(A, region, "intérieur|interieur")).toBeNull()
    await pg.exec(`DELETE FROM settings WHERE "companyId" >= 100; DELETE FROM services WHERE "companyId" >= 100; DELETE FROM companies WHERE id >= 100;`)
  })

  it("visible à 5 entreprises : seule la médiane sort ; autre pays → pas de comparaison", async () => {
    await peers(5)
    const region = { country: "FR", dep: "69" }
    expect(await regionDepositMedian(A, region)).toBe(30)
    expect(await regionPriceMedian(A, region, "intérieur|interieur")).toBe(10000)
    expect(await regionDepositMedian(A, null)).toBeNull()
    await pg.exec(`DELETE FROM settings WHERE "companyId" >= 100; DELETE FROM services WHERE "companyId" >= 100; DELETE FROM companies WHERE id >= 100;`)
  })

  it("à 5 entreprises, la valeur exacte d'un concurrent ne sort jamais (tranche de 5 points / 5 €)", async () => {
    const deposits = [22, 27, 33, 38, 41]
    const prices = [7990, 8730, 9340, 11200, 12450]
    for (let i = 0; i < 5; i++) {
      const id = 100 + i
      await pg.query(`INSERT INTO companies (id, name, slug, "postalCode") VALUES ($1, 'P', $2, '69001')`, [id, `p${id}`])
      await pg.query(`INSERT INTO settings ("companyId", "depositType", "depositValue") VALUES ($1, 'percent', $2)`, [id, deposits[i]])
      await pg.query(`INSERT INTO services ("companyId", name, "basePriceCents") VALUES ($1, 'Nettoyage intérieur', $2)`, [id, prices[i]])
    }
    const region = { country: "FR", dep: "69" }
    const dep = await regionDepositMedian(A, region)
    const price = await regionPriceMedian(A, region, "intérieur|interieur")
    expect(dep).toBe(35)
    expect(price).toBe(9500)
    expect(deposits).not.toContain(dep)
    expect(prices).not.toContain(price)
    await pg.exec(`DELETE FROM settings WHERE "companyId" >= 100; DELETE FROM services WHERE "companyId" >= 100; DELETE FROM companies WHERE id >= 100;`)
  })
})

describe("L129 — tables absentes", () => {
  it("aucune erreur : lectures nulles, écritures refusées proprement, écrans masqués", async () => {
    const bare = new PGlite()
    await bare.exec(BASE)
    const keep = holder.db
    holder.db = drizzle(bare, { schema })
    resetFlowMemoryReadyCache()
    try {
      expect(await getMemory(A)).toBeNull()
      expect(await getPoint(A, "2026-12-01")).toBeNull()
      expect(await saveDebrief(A, 10, { duration: "as_planned", issues: [], note: null })).toBe(false)
      expect(await missingDebriefs(A, [10])).toEqual([])
      expect(await loadDailyView(A, { timezone: "Europe/Paris", fallbackName: "A", phone: null })).toBeNull()
      expect(await runFlowDailyPass(NOW, { ask: null, sendSms: spies.sms })).toEqual({ ran: false, reason: "migration_pending" })
      expect(await activateDailyAction({ time: "08:00", sms: true })).toEqual({ ok: false, error: "Flow est en cours d'installation. Réessayez dans quelques minutes." })
    } finally {
      holder.db = keep
      resetFlowMemoryReadyCache()
    }
  })
})
