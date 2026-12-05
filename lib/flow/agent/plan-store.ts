import "server-only"

/** L137 — accès base des plans de la semaine. TOUTES les requêtes filtrent par `companyId`. */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { rowsOf } from "@/lib/flow/automation/store"
import { OUTCOMES, type Outcome, type PastPlan, type PlanData, type PlanStatus } from "./plan"

export type WeekPlan = PastPlan & { id: number }

type Raw = { id: number; week: string; status: PlanStatus; data: PlanData | string }

const toPlan = (r: Raw): WeekPlan => ({
  id: Number(r.id),
  week: r.week,
  status: r.status,
  data: typeof r.data === "string" ? (JSON.parse(r.data) as PlanData) : r.data,
})

export async function getWeekPlan(companyId: number, week: string): Promise<WeekPlan | null> {
  const res = await db.execute(sql`
    SELECT id, week::text AS week, status, data FROM flow_week_plans WHERE "companyId" = ${companyId} AND week = ${week}`)
  const r = rowsOf<Raw>(res)[0]
  return r ? toPlan(r) : null
}

async function getPlanById(companyId: number, id: number): Promise<WeekPlan | null> {
  const res = await db.execute(sql`
    SELECT id, week::text AS week, status, data FROM flow_week_plans WHERE "companyId" = ${companyId} AND id = ${id}`)
  const r = rowsOf<Raw>(res)[0]
  return r ? toPlan(r) : null
}

/** Tout l'historique (le plus récent d'abord) : nécessaire pour ne jamais reproposer une idée. */
export async function listPlans(companyId: number): Promise<WeekPlan[]> {
  const res = await db.execute(sql`
    SELECT id, week::text AS week, status, data FROM flow_week_plans WHERE "companyId" = ${companyId} ORDER BY week DESC`)
  return rowsOf<Raw>(res).map(toPlan)
}

/** Un seul plan par semaine : le premier écrit gagne. */
export async function ensureWeekPlan(companyId: number, week: string, build: () => Promise<PlanData>): Promise<WeekPlan | null> {
  const existing = await getWeekPlan(companyId, week)
  if (existing) return existing
  const data = await build()
  if (data.actions.length === 0) return null
  await db.execute(sql`
    INSERT INTO flow_week_plans ("companyId", week, data) VALUES (${companyId}, ${week}, ${JSON.stringify(data)}::jsonb)
    ON CONFLICT ("companyId", week) DO NOTHING`)
  return getWeekPlan(companyId, week)
}

/** « Je valide » (avec les actions retirées) : une seule fois, depuis « proposé ». */
export async function validatePlan(companyId: number, id: number, removed: string[]): Promise<boolean> {
  const plan = await getPlanById(companyId, id)
  if (!plan || plan.status !== "proposed") return false
  const actions = plan.data.actions.map((a) => ({ ...a, removed: removed.includes(a.angle) }))
  if (actions.every((a) => a.removed)) return false
  const res = await db.execute(sql`
    UPDATE flow_week_plans SET status = 'validated', data = ${JSON.stringify({ ...plan.data, actions })}::jsonb, updated_at = now()
    WHERE id = ${id} AND "companyId" = ${companyId} AND status = 'proposed' RETURNING id`)
  return rowsOf(res).length > 0
}

export async function skipPlan(companyId: number, id: number): Promise<boolean> {
  const res = await db.execute(sql`
    UPDATE flow_week_plans SET status = 'skipped', updated_at = now()
    WHERE id = ${id} AND "companyId" = ${companyId} AND status = 'proposed' RETURNING id`)
  return rowsOf(res).length > 0
}

async function patchAction(companyId: number, id: number, angle: string, patch: (a: PlanData["actions"][number]) => PlanData["actions"][number]): Promise<boolean> {
  const plan = await getPlanById(companyId, id)
  if (!plan || !plan.data.actions.some((a) => a.angle === angle)) return false
  const data = { ...plan.data, actions: plan.data.actions.map((a) => (a.angle === angle ? patch(a) : a)) }
  await db.execute(sql`
    UPDATE flow_week_plans SET data = ${JSON.stringify(data)}::jsonb, updated_at = now() WHERE id = ${id} AND "companyId" = ${companyId}`)
  return true
}

/** Première exécution d'une action (e-mail parti, geste du pro) : le début de l'« essai ». */
export async function markExecuted(companyId: number, id: number, angle: string, now: Date): Promise<boolean> {
  return patchAction(companyId, id, angle, (a) => ({ ...a, executedAt: a.executedAt ?? now.toISOString() }))
}

/** Réponse, rendez-vous ou client : le meilleur résultat est gardé. */
export async function markOutcome(companyId: number, id: number, angle: string, outcome: Outcome): Promise<boolean> {
  return patchAction(companyId, id, angle, (a) => ({
    ...a,
    outcome: a.outcome && OUTCOMES.indexOf(a.outcome) > OUTCOMES.indexOf(outcome) ? a.outcome : outcome,
  }))
}
