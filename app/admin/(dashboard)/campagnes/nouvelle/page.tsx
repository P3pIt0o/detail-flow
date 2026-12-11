import type { Metadata } from "next"
import { requireCompanyMember } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { loadCampaignSetup } from "@/lib/ad-campaigns/store"
import { withTenant } from "@/lib/tenant-link"
import { CampaignsLocked } from "@/components/admin/ad-campaigns/campaigns-states"
import { CampaignWizard } from "@/components/admin/ad-campaigns/campaign-wizard"

export const metadata: Metadata = { title: "Préparer une campagne · DetailFlow" }

export default async function NewCampaignPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const ctx = await requireCompanyMember()
  const sp = await searchParams
  const tenant = typeof sp.tenant === "string" ? sp.tenant : null
  const allowed = await canUseFeature(ctx.tenant.id, "ad_campaigns")

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6">
      <h1 className="text-2xl font-bold tracking-tight text-foreground">Préparer une campagne</h1>
      {allowed ? (
        <CampaignWizard {...(await loadCampaignSetup(ctx.tenant.id))} tenant={tenant} />
      ) : (
        <CampaignsLocked href={withTenant("/admin/abonnement", tenant)} />
      )}
    </div>
  )
}
