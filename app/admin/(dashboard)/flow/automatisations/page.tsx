import { requireCompanyMember, type Role } from "@/lib/admin"
import { getAutomationPack } from "@/lib/flow/automation/pack"
import { flowSchemaReady, getFlowSettings, listServiceFollowups } from "@/lib/flow/automation/store"
import { AutomationSettings } from "@/components/flow/automation-settings"

export const dynamic = "force-dynamic"

/** Réglages réservés au gérant (un employé est refusé). */
const FLOW_MANAGERS: Role[] = ["OWNER", "ADMIN"]

/** Réglages de Flow (L130) : météo, relances d'entretien, délai par prestation. */
export default async function FlowAutomationsPage() {
  const { tenant } = await requireCompanyMember(FLOW_MANAGERS)
  const companyId = tenant.id
  const ready = await flowSchemaReady()

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-bold tracking-tight text-foreground">Flow</h1>
      {ready ? (
        <div className="mt-4">
          <AutomationSettings
            initial={await getFlowSettings(companyId)}
            services={(await listServiceFollowups(companyId)).map((s) => ({ id: s.id, name: s.name, months: s.months }))}
            choices={[...getAutomationPack().followupChoices]}
          />
        </div>
      ) : (
        <p className="mt-4 text-base text-muted-foreground">Bientôt disponible.</p>
      )}
    </div>
  )
}
