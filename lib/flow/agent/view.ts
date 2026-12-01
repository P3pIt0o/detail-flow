import "server-only"

/** L137 — données de la page Flow. Lecture filtrée par `companyId` (session). Ne lève jamais. */
import { addDaysYmd } from "@/lib/flow/automation/rules"
import { listOutreach, FOLLOW_UP_AFTER_DAYS } from "./outreach"
import { getWeekPlan, listPlans, type WeekPlan } from "./plan-store"
import { currentPlan, loadDigest, loadSettings, localNow, weekReview, type Digest } from "./service"
import { agentSchemaReady } from "./settings-store"

export type AgentView = {
  plan: WeekPlan | null
  digest: Digest
  review: string | null
  /** E-mails préparés qui attendent le geste du pro. */
  waitingEmails: number
  followUpsDue: Array<{ id: number; name: string }>
  offerAuto: boolean
  paused: boolean
}

/** `readOnly` (super-admin en assistance) : l'affichage ne crée jamais de plan. */
export async function loadAgentView(
  companyId: number,
  timezone: string | null | undefined,
  now: Date,
  readOnly: boolean,
): Promise<AgentView | null> {
  try {
    if (!(await agentSchemaReady())) return null
    const clock = localNow(now, timezone)
    const plan = readOnly ? await getWeekPlan(companyId, clock.week) : await currentPlan(companyId, now, timezone)
    const [settings, outreach, digest] = await Promise.all([loadSettings(companyId), listOutreach(companyId), loadDigest(companyId, now, plan)])
    const waiting = settings.modes.prospecting === "ask" ? outreach.filter((o) => o.status === "pending" && !o.approved && o.planId === plan?.id).length : 0
    // Relance prévue d'ici demain : le pro peut signaler une réponse avant qu'elle parte.
    const limit = addDaysYmd(clock.date, 1)
    const relaunched = new Set(outreach.filter((o) => o.step === 2).map((o) => o.leadId))
    const followUpsDue = outreach
      .filter((o) => o.step === 1 && o.status === "sent" && !o.repliedAt && !relaunched.has(o.leadId) && o.sentAt)
      .filter((o) => addDaysYmd(localNow(o.sentAt!, timezone).date, FOLLOW_UP_AFTER_DAYS) <= limit)
      .slice(0, 5)
      .map((o) => ({ id: o.id, name: o.name }))
    const friday = clock.weekday === 5 || clock.weekday === 6 || clock.weekday === 0
    const review = friday && plan?.status === "validated" ? await weekReview(companyId, plan, now) : null
    const offerAuto = plan?.status === "validated" && !settings.autoOfferAnswered && (await listPlans(companyId)).length > 0
    return { plan, digest, review, waitingEmails: waiting, followUpsDue, offerAuto, paused: settings.paused }
  } catch {
    console.error("[flow-agent] view_error", { companyId })
    return null
  }
}
