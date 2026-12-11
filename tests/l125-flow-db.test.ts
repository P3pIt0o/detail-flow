import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L125 — Flow sur une VRAIE base PostgreSQL en mémoire : migration rejouable,
 * isolation entre entreprises, actions serveur (companyId de la session
 * uniquement, droit `flow` vérifié côté serveur).
 */
const { holder, spies } = vi.hoisted(() => ({
  holder: { db: null as unknown, companyId: 1, flow: true },
  spies: {
    saveBusinessHours: vi.fn(async (_days: unknown) => ({ ok: true })),
    saveService: vi.fn(async (_input: unknown) => ({ ok: true })),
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
  requireCompanyMember: async () => ({ tenant: { id: holder.companyId } }),
}))
vi.mock("@/lib/licensing/enforce", () => ({
  canUseFeature: async (_id: number, key: string) => (key === "flow" ? holder.flow : true),
}))
vi.mock("@/app/admin/(dashboard)/parametres/actions", () => ({ saveBusinessHours: spies.saveBusinessHours }))
vi.mock("@/app/admin/(dashboard)/prestations/actions", () => ({ saveService: spies.saveService }))

import * as schema from "@/lib/db/schema"
import { getFlowProfile, loadFlowPage, saveFlowAction, saveFlowAnswers } from "@/lib/flow/server"
import {
  flowCreateFirstServiceAction,
  flowFillHoursAction,
  markFlowActionAction,
  saveFlowAnswersAction,
  setFlowHelpAction,
} from "@/app/admin/(dashboard)/flow/actions"
import { defaultPermissions } from "@/lib/flow/types"

const A = 1
const B = 2
const MIGRATION = readFileSync(join(process.cwd(), "scripts/flow-profiles-migration.sql"), "utf8")
let pg: PGlite

const answers = { stage: "regular" as const, blockers: ["reviews" as const], channels: ["google" as const], permissions: defaultPermissions() }

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text, "stripeAccountId" text,
      "stripeChargesEnabled" boolean NOT NULL DEFAULT false, "paymentsEnabled" boolean NOT NULL DEFAULT false);
    INSERT INTO companies (id, name) VALUES (1, 'A');
    INSERT INTO companies (id, name, "stripeAccountId", "stripeChargesEnabled", "paymentsEnabled") VALUES (2, 'B', 'acct_b', true, true);
    CREATE TABLE leads (id serial PRIMARY KEY, "companyId" int NOT NULL, "contactName" text NOT NULL);
    INSERT INTO leads ("companyId", "contactName") VALUES (1, 'Ancien A'), (2, 'Ancien B');
    CREATE TABLE settings ("companyId" int, "businessName" text, workshop_city text);
    INSERT INTO settings VALUES (1, 'Ent A', 'Lyon'), (2, 'Ent B', 'Nice');
    CREATE TABLE services (id serial PRIMARY KEY, "companyId" int, visible boolean DEFAULT true);
    CREATE TABLE business_hours (id serial PRIMARY KEY, "companyId" int, "dayOfWeek" int, "isOpen" boolean);
    CREATE TABLE invoices (id serial PRIMARY KEY, "companyId" int, "documentType" text, status text);
    CREATE TABLE bookings (id serial PRIMARY KEY, "companyId" int, "isDemoData" boolean DEFAULT false, "customerName" text,
      date date, status text);
  `)
  holder.db = drizzle(pg, { schema })
})

beforeEach(async () => {
  holder.companyId = A
  holder.flow = true
  spies.saveBusinessHours.mockClear()
  spies.saveService.mockClear()
  await pg.exec(`DELETE FROM services; DELETE FROM business_hours; DELETE FROM bookings;`)
})

describe("L125 — migration", () => {
  it("rejouable deux fois ; prospects existants = particulier", async () => {
    await pg.exec(MIGRATION)
    await pg.exec(MIGRATION)
    const leads = await pg.query<{ kind: string }>(`SELECT kind FROM leads ORDER BY id`)
    expect(leads.rows.map((r) => r.kind)).toEqual(["particulier", "particulier"])
    await pg.exec(`INSERT INTO leads ("companyId", "contactName") VALUES (1, 'Nouveau')`)
    const added = await pg.query<{ kind: string }>(`SELECT kind FROM leads WHERE "contactName" = 'Nouveau'`)
    expect(added.rows[0].kind).toBe("particulier")
    const t = await pg.query(`SELECT 1 FROM flow_profiles`)
    expect(t.rows).toEqual([])
    const code = MIGRATION.replace(/--.*$/gm, "")
    expect(code).not.toMatch(/\b(DROP|RENAME)\b/i)
    expect(code).not.toMatch(/ALTER COLUMN/i)
  })
})

describe("L125 — isolation entre entreprises", () => {
  it("B ne lit ni ne modifie le profil Flow de A", async () => {
    await pg.exec(`DELETE FROM flow_profiles`)
    await saveFlowAnswers(A, answers)
    expect((await getFlowProfile(A))?.stage).toBe("regular")
    expect(await getFlowProfile(B)).toBeNull()

    await saveFlowAction(B, "share_work", "dismissed")
    expect((await getFlowProfile(A))?.actions).toEqual({})
    expect(Object.keys((await getFlowProfile(B))!.actions)).toEqual(["share_work"])
    expect((await getFlowProfile(B))?.answeredAt).toBeNull()

    const rows = await pg.query(`SELECT "companyId" FROM flow_profiles ORDER BY "companyId"`)
    expect(rows.rows).toEqual([{ companyId: 1 }, { companyId: 2 }])
  })

  it("companyId jamais accepté du navigateur : l'action écrit pour le tenant de la session", async () => {
    await pg.exec(`DELETE FROM flow_profiles`)
    holder.companyId = B
    const res = await saveFlowAnswersAction({ ...answers, companyId: A } as never)
    expect(res).toEqual({ ok: true })
    expect(await getFlowProfile(A)).toBeNull()
    expect((await getFlowProfile(B))?.stage).toBe("regular")
  })

  it("les clients cités dans les actions viennent uniquement du tenant courant", async () => {
    await pg.exec(`
      DELETE FROM flow_profiles;
      INSERT INTO services ("companyId") VALUES (1), (2);
      INSERT INTO business_hours ("companyId", "dayOfWeek", "isOpen") VALUES (1, 2, true), (2, 3, true);
      INSERT INTO bookings ("companyId", "customerName", date, status) VALUES
        (1, 'Marc Dupont', '2026-11-20', 'completed'), (2, 'Secret Voisin', '2026-11-25', 'completed'),
        (2, 'Autre Voisin', '2026-12-01', 'confirmed');
    `)
    await saveFlowAnswers(A, { ...answers, permissions: { ...defaultPermissions(), reviews: true } })
    const data = await loadFlowPage(A, { timezone: "Europe/Paris", fallbackName: "A", now: new Date("2026-11-29T10:00:00Z") })
    expect(data?.context.recentClients).toEqual(["Marc D."])
    expect(data?.context.businessName).toBe("Ent A")
    expect(data?.context.city).toBe("Lyon")
    // A sans Stripe Connect : jamais d'acompte, même si B (paiements actifs) en a.
    expect(data?.context.paymentsReady).toBe(false)
    const dataB = await loadFlowPage(B, { timezone: "Europe/Paris", fallbackName: "B", now: new Date("2026-11-29T10:00:00Z") })
    expect(dataB?.context.paymentsReady).toBe(true)
    // Mardi 1er décembre : ouvert pour A, le rendez-vous de B ne compte pas.
    expect(data?.context.emptyDay).toEqual({ date: "2026-12-01", label: "Mardi" })
    expect(JSON.stringify(data)).not.toContain("Voisin")
    expect(data?.plan[0].key).toBe("review_requests")
  })
})

describe("L125 — actions serveur", () => {
  it("refusées si le droit `flow` est désactivé par dérogation", async () => {
    holder.flow = false
    const denied = { ok: false, error: "Flow n'est pas disponible avec votre formule." }
    expect(await saveFlowAnswersAction(answers)).toEqual(denied)
    expect(await markFlowActionAction("share_work", "done")).toEqual(denied)
    expect(await setFlowHelpAction(false)).toEqual(denied)
    expect(await flowFillHoursAction()).toEqual(denied)
    expect(spies.saveBusinessHours).not.toHaveBeenCalled()
  })

  it("valeurs inconnues refusées", async () => {
    expect((await saveFlowAnswersAction({ ...answers, stage: "x" })).ok).toBe(false)
    expect((await markFlowActionAction("drop_table", "done")).ok).toBe(false)
    expect((await markFlowActionAction("share_work", "forever")).ok).toBe(false)
    expect((await setFlowHelpAction("non")).ok).toBe(false)
  })

  it("aide désactivable, réponse mémorisée", async () => {
    await pg.exec(`DELETE FROM flow_profiles`)
    expect(await setFlowHelpAction(false)).toEqual({ ok: true })
    expect((await getFlowProfile(A))?.helpEnabled).toBe(false)
    expect(await markFlowActionAction("share_work", "later")).toEqual({ ok: true })
    expect((await getFlowProfile(A))?.actions.share_work.state).toBe("later")
    expect((await getFlowProfile(A))?.helpEnabled).toBe(false)
  })

  it("« Faites-le pour moi » horaires : seulement si aucun jour ouvert", async () => {
    await pg.exec(`INSERT INTO business_hours ("companyId", "dayOfWeek", "isOpen") VALUES (2, 1, true)`)
    expect(await flowFillHoursAction()).toEqual({ ok: true })
    const days = spies.saveBusinessHours.mock.calls[0][0] as { dayOfWeek: number; isOpen: boolean; openTime: string; closeTime: string }[]
    expect(days.filter((d) => d.isOpen).map((d) => d.dayOfWeek)).toEqual([1, 2, 3, 4, 5])
    expect(days.every((d) => d.openTime === "09:00" && d.closeTime === "18:00")).toBe(true)

    await pg.exec(`INSERT INTO business_hours ("companyId", "dayOfWeek", "isOpen") VALUES (1, 1, true)`)
    expect((await flowFillHoursAction()).ok).toBe(false)
    expect(spies.saveBusinessHours).toHaveBeenCalledTimes(1)
  })

  it("« Faites-le pour moi » prestation : prix toujours saisi par le pro, seulement la première", async () => {
    expect((await flowCreateFirstServiceAction({ name: "Lavage", durationMin: 120, basePriceCents: 0 })).ok).toBe(false)
    expect((await flowCreateFirstServiceAction({ name: "Lavage", durationMin: 120, basePriceCents: null })).ok).toBe(false)
    expect(spies.saveService).not.toHaveBeenCalled()
    expect(await flowCreateFirstServiceAction({ name: "Lavage", durationMin: 120, basePriceCents: 4500 })).toEqual({ ok: true })
    expect(spies.saveService).toHaveBeenCalledWith(expect.objectContaining({ name: "Lavage", basePriceCents: 4500, durationMin: 120 }))
    await pg.exec(`INSERT INTO services ("companyId") VALUES (1)`)
    expect((await flowCreateFirstServiceAction({ name: "Lavage", durationMin: 120, basePriceCents: 4500 })).ok).toBe(false)
  })
})
