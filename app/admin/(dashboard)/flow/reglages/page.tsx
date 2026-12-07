import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { outreachDomain } from "@/lib/brand"
import { getAutomationPack } from "@/lib/flow/automation/pack"
import { automationExamples } from "@/lib/flow/agent/examples"
import { flowSchemaReady, getFlowCompany, listServiceFollowups } from "@/lib/flow/automation/store"
import { getAgentPack } from "@/lib/flow/agent/pack"
import { AUTOMATIONS, KNOB_CHOICES, type AutomationKey, type KnobKey } from "@/lib/flow/agent/settings"
import { agentSchemaReady } from "@/lib/flow/agent/settings-store"
import { listOutreach } from "@/lib/flow/agent/outreach"
import { currentPlan, loadSettings, recentFollowups } from "@/lib/flow/agent/service"
import { getLotDSettings } from "@/lib/notifications/settings-store"
import { REVIEW_OFFSET_CHOICES } from "@/lib/notifications/schedule"
import { AgentSettingsScreen } from "@/components/flow/agent-settings"
import { GapCard } from "@/components/flow/daily-brief"
import { getGapView } from "@/lib/flow/gaps/run"
import { GAP_MAX_CHOICES, GAP_PER_WEEK_CHOICES } from "@/lib/flow/gaps/rules"
import { canUseFeature } from "@/lib/licensing/enforce"

export const metadata: Metadata = { title: "Ce que Flow fait pour moi" }
export const dynamic = "force-dynamic"

const MANAGERS: Role[] = ["OWNER", "ADMIN"]
const KNOB_OF: Partial<Record<AutomationKey, KnobKey>> = { prospecting: "perDay", followups: "idleMonths", weather: "slots", instagram: "postDay", plan: "planHour" }
const STATUS: Record<string, string> = { pending: "en attente", sending: "envoi en cours", sent: "envoyé", failed: "échec", dismissed: "annulé" }

/** L137 — réglages de Flow (gérant seulement). `companyId` : session uniquement. */
export default async function FlowSettingsPage() {
  const { tenant, isSuperAdmin } = await requireCompanyMember(MANAGERS)
  if (!showFlow({ customSiteKey: tenant.customSiteKey ?? null })) notFound()
  const companyId = tenant.id
  const title = <h1 className="text-2xl font-bold tracking-tight text-foreground">Ce que Flow fait pour moi</h1>
  if (!(await flowSchemaReady()) || !(await agentSchemaReady())) {
    return (
      <div className="mx-auto max-w-2xl">
        {title}
        <p className="mt-4 text-base text-muted-foreground">Bientôt disponible.</p>
      </div>
    )
  }

  const [settings, lotD, services, company, outreach, followups] = await Promise.all([
    loadSettings(companyId),
    getLotDSettings(companyId),
    listServiceFollowups(companyId),
    getFlowCompany(companyId),
    listOutreach(companyId),
    recentFollowups(companyId),
  ])
  const plan = await currentPlan(companyId, new Date(), company?.timezone).catch(() => null)
  const noPlan = settings.modes.prospecting !== "off" && plan?.status !== "validated"
  // L152 : droit `flow` vérifié côté serveur ; la carte « jours creux » vit aussi sur cet écran.
  const gapView = !isSuperAdmin && (await canUseFeature(companyId, "flow")) ?await getGapView(companyId) : null
  const pack = getAgentPack()
  const examples = automationExamples({ business: company?.name ?? "", city: company?.city ?? null, serviceName: services[0]?.name ?? "prestation" })

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {title}
      {gapView ? <GapCard view={gapView} maxChoices={GAP_MAX_CHOICES} perWeekChoices={GAP_PER_WEEK_CHOICES} /> : null}
      <AgentSettingsScreen
        paused={settings.paused}
        choices={[...getAutomationPack().followupChoices]}
        services={services.map((s) => ({ id: s.id, name: s.name, months: s.months }))}
        rows={AUTOMATIONS.map((key) => {
          const row = pack.rows[key]
          const knob = KNOB_OF[key]
          const values: readonly number[] = knob ? KNOB_CHOICES[knob] : REVIEW_OFFSET_CHOICES
          return {
            key,
            label: row.label,
            sentence: row.sentence,
            mode: settings.modes[key],
            knobLabel: row.knobLabel,
            knob: knob ? settings.knobs[knob] : lotD.reviewRequestOffsetHours,
            options: values.map((value) => ({ value, label: row.knobOption(value) })),
            example: examples[key],
            note:
              key === "prospecting" && !outreachDomain()
                ? "L'envoi des e-mails de prospection n'est pas encore disponible : rien ne part."
                : key === "prospecting" && noPlan
                  ? "Aucun plan de la semaine validé : Flow ne prépare pas de nouveaux e-mails tant que vous n'avez pas validé le plan."
                  : null,
          }
        })}
        followups={followups.map((f) => ({
          id: f.id,
          name: f.name,
          date: f.sentAt.toLocaleDateString("fr-FR", { timeZone: company?.timezone || "Europe/Paris" }),
        }))}
        sent={outreach.slice(0, 50).map((o) => ({
          id: o.id,
          name: o.name,
          email: o.email,
          status: `${o.step === 2 ? "relance, " : ""}${STATUS[o.status] ?? o.status}`,
          replied: o.repliedAt !== null,
        }))}
      />
    </div>
  )
}
