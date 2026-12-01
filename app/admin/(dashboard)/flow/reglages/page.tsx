import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { outreachDomain } from "@/lib/brand"
import { getAutomationPack } from "@/lib/flow/automation/pack"
import { followupMessage, weatherMessage } from "@/lib/flow/automation/messages"
import { flowSchemaReady, getFlowCompany, listServiceFollowups } from "@/lib/flow/automation/store"
import { getAgentPack } from "@/lib/flow/agent/pack"
import { AUTOMATIONS, KNOB_CHOICES, type AutomationKey, type KnobKey } from "@/lib/flow/agent/settings"
import { agentSchemaReady } from "@/lib/flow/agent/settings-store"
import { listOutreach } from "@/lib/flow/agent/outreach"
import { loadSettings } from "@/lib/flow/agent/service"
import { getLotDSettings } from "@/lib/notifications/settings-store"
import { REVIEW_OFFSET_CHOICES } from "@/lib/notifications/schedule"
import { AgentSettingsScreen } from "@/components/flow/agent-settings"

export const metadata: Metadata = { title: "Ce que Flow fait pour moi" }
export const dynamic = "force-dynamic"

const MANAGERS: Role[] = ["OWNER", "ADMIN"]
const KNOB_OF: Partial<Record<AutomationKey, KnobKey>> = { prospecting: "perDay", followups: "idleMonths", weather: "slots", instagram: "postDay", plan: "planHour" }
const STATUS: Record<string, string> = { pending: "en attente", sending: "envoi en cours", sent: "envoyé", failed: "échec", dismissed: "annulé" }

/** L137 — réglages de Flow (gérant seulement). `companyId` : session uniquement. */
export default async function FlowSettingsPage() {
  const { tenant } = await requireCompanyMember(MANAGERS)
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

  const [settings, lotD, services, company, outreach] = await Promise.all([
    loadSettings(companyId),
    getLotDSettings(companyId),
    listServiceFollowups(companyId),
    getFlowCompany(companyId),
    listOutreach(companyId),
  ])
  const pack = getAgentPack()
  const name = company?.name ?? ""
  const example = { name: "Camille Martin", companyName: name, bookingUrl: "(votre lien de réservation)", unsubscribeUrl: "(lien de désinscription)" }
  const mail = pack.outreach({ business: name, city: company?.city ?? null, pitch: pack.angles.find((a) => a.pitch)?.pitch ?? "", followUp: false })
  const examples: Record<AutomationKey, string> = {
    prospecting: [`Objet : ${mail.subject}`, ...mail.lines].join("\n"),
    followups: followupMessage({ ...example, serviceName: services[0]?.name ?? "prestation" }).text,
    weather: weatherMessage({
      ...example,
      kind: "rain",
      whenLabel: "jeudi à 10:00",
      manageUrl: null,
      reschedule: { url: "(lien pour choisir)", slotLabels: ["vendredi à 09:00", "lundi à 14:00"] },
    }).text,
    ...pack.examples,
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {title}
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
            note: key === "prospecting" && !outreachDomain() ? "L'envoi des e-mails de prospection n'est pas encore disponible : rien ne part." : null,
          }
        })}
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
