import { redirect } from "next/navigation"
import { requireCompanyMember, type Role } from "@/lib/admin"
import { agentSchemaReady } from "@/lib/flow/agent/settings-store"
import { withTenant } from "@/lib/tenant-link"
import { getAutomationPack } from "@/lib/flow/automation/pack"
import { flowSchemaReady, getFlowCompany, getFlowSettings, getFollowupOverrides, listServiceFollowups } from "@/lib/flow/automation/store"
import { buildClientPreviews } from "@/lib/flow/automation/previews"
import { AutomationSettings } from "@/components/flow/automation-settings"

export const dynamic = "force-dynamic"

/** Réglages réservés au gérant (un employé est refusé). */
const FLOW_MANAGERS: Role[] = ["OWNER", "ADMIN"]

/** Réglages de Flow (L130) : météo, relances d'entretien, délai par prestation. */
export default async function FlowAutomationsPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { tenant } = await requireCompanyMember(FLOW_MANAGERS)
  const companyId = tenant.id
  // L137 : une fois sa migration appliquée, l'écran unique remplace celui-ci.
  if (await agentSchemaReady()) redirect(withTenant("/admin/flow/reglages", (await searchParams).tenant ?? null))
  const ready = await flowSchemaReady()
  const [company, services] = ready ? await Promise.all([getFlowCompany(companyId), listServiceFollowups(companyId)]) : [null, []]
  const chosen = ready ? await getFollowupOverrides(companyId) : new Map<number, number | null>()
  const pack = getAutomationPack()
  // L136 : « Voir le message » avec une vraie prestation relancée de l'entreprise, sinon l'exemple du pack.
  const previews = company
    ? buildClientPreviews({ company, serviceName: services.find((s) => s.months !== null)?.name })
    : undefined

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-bold tracking-tight text-foreground">Flow</h1>
      {ready ? (
        <div className="mt-4">
          <AutomationSettings
            initial={await getFlowSettings(companyId)}
            services={services.map((s) => ({
              id: s.id,
              name: s.name,
              months: s.months,
              proposed: !chosen.has(s.id) && pack.defaultFollowupNeedsApproval(s.name),
            }))}
            previews={previews}
            choices={[...pack.followupChoices]}
          />
        </div>
      ) : (
        <p className="mt-4 text-base text-muted-foreground">Bientôt disponible.</p>
      )}
    </div>
  )
}
