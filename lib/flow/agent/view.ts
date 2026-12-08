import "server-only"

/** L137 — données de la page Flow. Lecture filtrée par `companyId` (session). Ne lève jamais. */
import { dueFollowUps, hasUsableLead, listOutreach } from "./outreach"
import { getAgentPack } from "./pack"
import type { ResultsView } from "./missions"
import { loadMission, loadResults, type MissionView } from "./results"
import { getWeekPlan, listPlans, type WeekPlan } from "./plan-store"
import { currentPlan, loadDigest, loadSettings, localNow, weekReview, type Digest } from "./service"
import type { AutomationModes } from "./settings"
import { agentSchemaReady } from "./settings-store"

export type AgentView = {
  plan: WeekPlan | null
  digest: Digest
  review: string | null
  /** E-mails préparés qui attendent le geste du pro. */
  waitingEmails: number
  followUpsDue: Array<{ id: number; name: string }>
  needsSearch: boolean
  offerAuto: boolean
  paused: boolean
  mission: MissionView | null
  results: ResultsView | null
  /** L151 — modes des automatisations (retirent les actions « Automatique » / « Arrêté » du plan). */
  modes: AutomationModes
}

/**
 * L151 — modes des automatisations du tenant ; null si illisibles (table absente, erreur) :
 * dans ce cas aucune action n'est retirée du plan (comportement d'avant). Lecture seule.
 */
export async function loadAutomationModes(companyId: number): Promise<AutomationModes | null> {
  try {
    return (await agentSchemaReady()) ? (await loadSettings(companyId)).modes : null
  } catch {
    return null
  }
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
    const waiting =
      settings.modes.prospecting === "off"
        ? 0
        : outreach.filter((o) => o.status === "pending" && !o.approved && (o.step === 2 || (settings.modes.prospecting === "ask" && o.planId === plan?.id))).length
    const mode = settings.modes.prospecting
    const followUpsDue = mode === "off" ? [] : dueFollowUps(outreach, clock.date, timezone || "Europe/Paris", mode === "auto")
    // Prospection validée sans personne à contacter : on le dit, au lieu de ne rien faire en silence.
    const categories =
      plan?.status === "validated" && settings.modes.prospecting !== "off"
        ? plan.data.actions.flatMap((x) => {
            const category = x.removed || x.kind !== "prospect" ? null : getAgentPack().angles.find((g) => g.key === x.angle)?.category
            return category ? [category] : []
          })
        : []
    const needsSearch =
      categories.length > 0 && !outreach.some((o) => o.planId === plan?.id) && !(await hasUsableLead(companyId, categories))
    const friday = clock.weekday === 5 || clock.weekday === 6 || clock.weekday === 0
    const review = friday && plan?.status === "validated" ? await weekReview(companyId, plan, now) : null
    const offerAuto = plan?.status === "validated" && !settings.autoOfferAnswered && (await listPlans(companyId)).length > 0
    // L147 : mission en cours et résultats réels (chacun tolère l'absence de la migration : null).
    const planAngle = plan && plan.status !== "skipped" ? (plan.data.actions.find((x) => !x.removed && x.kind === "prospect")?.angle ?? null) : null
    const mission = await loadMission(companyId, settings.modes.prospecting, planAngle)
    const results = await loadResults(companyId, now, mission?.next ?? plan?.data.actions.find((x) => !x.removed && !x.executedAt)?.title ?? null)
    return { plan, digest, review, waitingEmails: waiting, needsSearch, followUpsDue, offerAuto, paused: settings.paused, mission, results, modes: settings.modes }
  } catch {
    console.error("[flow-agent] view_error", { companyId })
    return null
  }
}
