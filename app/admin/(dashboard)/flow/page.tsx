import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { loadFlowPage } from "@/lib/flow/server"
import { showFlow } from "@/lib/admin/nav"
import { FlowPageView } from "@/components/flow/flow-page-view"
import { FlowBadge } from "@/components/flow/flow-ui"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Flow" }

/**
 * L125 — Page Flow : plan de la semaine et réglages. `companyId` résolu côté
 * serveur ; droit `flow` vérifié côté serveur (pas seulement masqué).
 */
export default async function FlowPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { tenant } = await searchParams
  const { tenant: company } = await requireCompanyMember()
  if (!showFlow({ customSiteKey: company.customSiteKey ?? null })) notFound()

  const message = (text: string) => (
    <div className="mx-auto flex max-w-2xl flex-col gap-2">
      <FlowBadge />
      <p className="text-base text-foreground">{text}</p>
    </div>
  )

  if (!(await canUseFeature(company.id, "flow"))) {
    return message("Flow n'est pas disponible avec votre formule.")
  }
  const data = await loadFlowPage(company.id, { timezone: company.timezone, fallbackName: company.name ?? "" })
  if (!data) return message("Flow arrive très bientôt dans votre espace.")

  return <FlowPageView profile={data.profile} plan={data.plan} tenant={tenant ?? null} />
}
