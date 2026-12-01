import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/** L137 — actions serveur : gérant seul, entreprise de la session, tenant B sans effet sur A. */
const { holder, review } = vi.hoisted(() => ({ holder: { db: null as unknown, companyId: 1, role: "OWNER" }, review: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
  pool: {},
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async (roles?: string[]) => {
    if (roles && !roles.includes(holder.role)) throw new Error("NEXT_NOT_FOUND")
    return { tenant: { id: holder.companyId, timezone: "Europe/Paris", customSiteKey: null }, role: holder.role }
  },
}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn() }))
vi.mock("@/lib/flow/server", () => ({ getFlowProfile: async () => null }))
vi.mock("@/app/admin/(dashboard)/parametres/notifications-actions", () => ({ saveReviewRequestAction: review }))
vi.mock("@/lib/notifications/settings-store", () => ({ getLotDSettings: async () => ({ reviewRequestOffsetHours: 2, reviewRequestLink: null }) }))

import { saveAutomationKnobAction, saveAutomationModeAction, setFlowPauseAction } from "@/app/admin/(dashboard)/flow/reglages/actions"
import { answerAutoOfferAction, approveOutreachAction, markOutcomeAction, markRepliedAction, skipPlanAction, validatePlanAction } from "@/app/admin/(dashboard)/flow/plan-actions"
import { ensureWeekPlan, getWeekPlan } from "@/lib/flow/agent/plan-store"
import { getAgentSettings } from "@/lib/flow/agent/settings-store"

const A = 1
const B = 2
let pg: PGlite
let planId = 0

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`CREATE TABLE companies (id serial PRIMARY KEY, name text DEFAULT 'Garage', city text, timezone text); CREATE TABLE services (id serial PRIMARY KEY, "companyId" integer);
    CREATE TABLE settings (id serial PRIMARY KEY, "companyId" integer, "businessName" text, "businessEmail" text, "businessAddress" text, review_request_enabled boolean DEFAULT false, "updatedAt" timestamp);
    CREATE TABLE leads (id serial PRIMARY KEY, "companyId" integer, status text);
    INSERT INTO companies DEFAULT VALUES; INSERT INTO companies DEFAULT VALUES; INSERT INTO settings ("companyId") VALUES (1), (2);`)
  await pg.exec(readFileSync("scripts/flow-automatisations-migration.sql", "utf8"))
  await pg.exec(readFileSync("scripts/flow-agent-migration.sql", "utf8"))
  holder.db = drizzle(pg)
})
afterAll(async () => {
  await pg.close()
})
beforeEach(async () => {
  holder.companyId = A
  holder.role = "OWNER"
  review.mockReset().mockResolvedValue({ ok: true })
  await pg.exec(`DELETE FROM flow_week_plans; DELETE FROM flow_outreach; DELETE FROM flow_agent_settings`)
  const plan = await ensureWeekPlan(A, "2026-12-07", async () => ({
    goal: "g",
    exhausted: false,
    actions: [{ angle: "followups", kind: "followups", title: "t", gain: "g", isNew: false, removed: false, executedAt: null, outcome: null }],
  }))
  planId = plan!.id
  await pg.query(`INSERT INTO flow_outreach (id, "companyId", "leadId", "planId", angle, email, email_hash, step) VALUES (50, 1, 1, $1, 'x', 'contact@x.fr', 'h', 1)`, [planId])
})

describe("L137 — actions", () => {
  it("un employé est refusé partout", async () => {
    holder.role = "EMPLOYEE"
    for (const call of [
      () => setFlowPauseAction(true),
      () => saveAutomationModeAction("prospecting", "auto"),
      () => saveAutomationKnobAction("perDay", 2),
      () => validatePlanAction(planId, []),
      () => skipPlanAction(planId),
      () => approveOutreachAction(planId),
      () => markRepliedAction(50),
      () => markOutcomeAction(planId, "followups", "client"),
      () => answerAutoOfferAction(true),
    ]) {
      await expect(call()).rejects.toThrow("NEXT_NOT_FOUND")
    }
  })

  it("le tenant B ne modifie rien chez le tenant A", async () => {
    holder.companyId = B
    expect((await validatePlanAction(planId, [])).ok).toBe(false)
    expect((await skipPlanAction(planId)).ok).toBe(false)
    expect((await approveOutreachAction(planId)).ok).toBe(false)
    expect((await markRepliedAction(50)).ok).toBe(false)
    expect((await markOutcomeAction(planId, "followups", "client")).ok).toBe(false)
    await setFlowPauseAction(true)
    expect((await getAgentSettings(A, true)).paused).toBe(false)
    expect((await getWeekPlan(A, "2026-12-07"))!.status).toBe("proposed")
    expect((await pg.query(`SELECT approved, replied_at FROM flow_outreach`)).rows).toEqual([{ approved: false, replied_at: null }])
  })

  it("ne promet l'envoi des e-mails que si l'adresse de l'entreprise est valide", async () => {
    const r = await approveOutreachAction(planId)
    expect(r.ok && r.message).toContain("aucun e-mail ne partira")
    await pg.exec(`UPDATE flow_outreach SET approved = false; UPDATE settings SET "businessEmail" = 'pro@garage.fr' WHERE "companyId" = 1`)
    const r2 = await approveOutreachAction(planId)
    expect(r2.ok && r2.message).toContain("partiront en semaine")
    await pg.exec(`UPDATE settings SET "businessEmail" = NULL`)
  })

  it("valeurs invalides refusées", async () => {
    expect((await saveAutomationModeAction("x", "auto")).ok).toBe(false)
    expect((await saveAutomationKnobAction("perDay", 99)).ok).toBe(false)
    expect((await validatePlanAction(planId, "tout" as never)).ok).toBe(false)
    expect((await markOutcomeAction(planId, "followups", "jackpot")).ok).toBe(false)
  })

  it("« Flow s'en occupe » après validation active les actions du plan, une seule fois proposé", async () => {
    expect((await validatePlanAction(planId, [])).ok).toBe(true)
    expect((await answerAutoOfferAction(true)).ok).toBe(true)
    const s = await getAgentSettings(A, true)
    expect(s.modes.followups).toBe("auto")
    expect(s.modes.prospecting).toBe("ask")
    expect(s.autoOfferAnswered).toBe(true)
  })

  it("avis automatiques : refusés si les contrôles d'activation existants échouent", async () => {
    review.mockResolvedValue({ ok: false, error: "Lien d'avis manquant." })
    expect(await saveAutomationModeAction("reviews", "auto")).toEqual({ ok: false, error: "Lien d'avis manquant." })
    expect((await getAgentSettings(A, true)).modes.reviews).toBe("ask")
  })
})
