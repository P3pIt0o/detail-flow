import "server-only"

/**
 * L137 — passe planifiée de Flow (cron /api/cron/flow-agent, toutes les 30 min).
 * Même interrupteur que les notifications ; migration absente : rien. Chaque
 * entreprise est isolée et revérifiée (droit Flow, pause, modes, plan validé).
 */
import { canUseFeature } from "@/lib/licensing/enforce"
import { notificationsRuntimeEnabled } from "@/lib/notifications/runtime"
import { flowSchemaReady, listActiveCompanies, type FlowCompany } from "@/lib/flow/automation/store"
import { agentSchemaReady } from "./settings-store"
import { currentPlan, loadSettings, localNow, rememberWeek, trackFollowups } from "./service"
import { dropStaleFirstEmails, listOutreach, prepareOutreach, runCompanyOutreach, syncOutcomes, type OutreachDeps } from "./outreach"
import { runWeeklyPost } from "./instagram"
import { getAgentPack } from "./pack"

export const AGENT_BUDGET_MS = 45_000
/** Au-delà, on n'ajoute plus de prospects à la file (10 envois par jour au plus). */
const QUEUE_TARGET = 10

export type AgentRunResult = { ran: boolean; reason?: string; companies?: number; sent?: number }

async function runCompany(c: FlowCompany, now: Date, deadline: number, deps?: OutreachDeps): Promise<number> {
  if (!(await canUseFeature(c.id, "flow").catch(() => false))) return 0
  const settings = await loadSettings(c.id)
  const clock = localNow(now, c.timezone)
  const plan = await currentPlan(c.id, now, c.timezone)
  let sent = 0
  // Avant de compter la file : les e-mails jamais approuvés d'un ancien plan ne la bloquent plus et ne partent pas.
  // Sans plan validé on ne supprime rien en silence : un e-mail non approuvé ne part de toute façon pas.
  if (plan?.status === "validated") await dropStaleFirstEmails(c.id, plan.id)
  if (!settings.paused) {
    if (plan?.status === "validated" && settings.modes.prospecting !== "off") {
      let queued =(await listOutreach(c.id)).filter((o) => o.status === "pending" && o.step === 1).length
      for (const a of plan.data.actions) {
        const category = getAgentPack().angles.find((x) => x.key === a.angle)?.category
        if (a.removed || a.kind !== "prospect" || !category || queued >= QUEUE_TARGET) continue
        queued += await prepareOutreach(c.id, { planId: plan.id, angle: a.angle, category }, now, deps, deadline)
      }
    }
    // Relances à J+5 et e-mails approuvés : indépendants du plan de la semaine.
    sent = await runCompanyOutreach(c.id, now, deps, deadline)
    await runWeeklyPost(c, settings, clock, now).catch(() => console.error("[flow-agent] post_error", { companyId: c.id }))
  }
  await syncOutcomes(c.id)
  if (plan) {
    await trackFollowups(c.id, plan, now)
    await rememberWeek(c.id, plan, now, clock)
  }
  return sent
}

export async function runFlowAgent(now: Date = new Date(), deps?: OutreachDeps): Promise<AgentRunResult> {
  if (!notificationsRuntimeEnabled()) return { ran: false, reason: "disabled" }
  if (!(await flowSchemaReady()) || !(await agentSchemaReady())) return { ran: false, reason: "migration_pending" }
  const deadline = Date.now() + AGENT_BUDGET_MS
  // Ordre tournant : si le budget de temps coupe la passe, ce ne sont pas toujours les mêmes qui attendent.
  const all = await listActiveCompanies()
  const offset = all.length ? Math.floor(now.getTime() / 1_800_000) % all.length : 0
  let companies = 0
  let sent = 0
  for (const c of [...all.slice(offset), ...all.slice(0, offset)]) {
    if (Date.now() > deadline) break
    try {
      sent += await runCompany(c, now, deadline, deps)
      companies++
    } catch {
      console.error("[flow-agent] company_error", { companyId: c.id })
    }
  }
  return { ran: true, companies, sent }
}
