import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { canUseCampaignFeature } from "@/lib/campaigns/store"
import { CAMPAIGNS_DISABLED_MESSAGE, CAMPAIGNS_MIGRATION_MESSAGE, campaignHourlyLimit, campaignsEnabled } from "@/lib/campaigns/core"
import { campaignsSchemaReady, listCompanyServices } from "@/lib/campaigns/store"
import { CampaignWizard } from "@/components/admin/campaigns/campaign-wizard"

export const metadata: Metadata = { title: "Nouvelle campagne" }
export const dynamic = "force-dynamic"

export default async function NewCampaignPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  // Propriétaire ou administrateur ; droits revérifiés par les actions serveur.
  const ctx = await requireCompanyMember(["OWNER", "ADMIN"])
  const companyId = ctx.tenant.id
  const { tenant } = await searchParams
  const q = tenant ? `?tenant=${encodeURIComponent(tenant)}` : ""
  const historyHref = `/admin/clients/campagnes${q}`

  if (!(await canUseCampaignFeature(companyId, "client_campaigns"))) redirect(historyHref)
  const ready = await campaignsSchemaReady()
  const enabled = campaignsEnabled()
  const [services, smsAllowed] = ready && enabled ? await Promise.all([listCompanyServices(companyId), canUseCampaignFeature(companyId, "sms")]) : [[], false]

  return (
    <div className="max-w-[640px] space-y-4">
      <Link href={historyHref} className="text-sm text-muted-foreground hover:text-foreground">
        ← Campagnes
      </Link>
      {!ready ? (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">{CAMPAIGNS_MIGRATION_MESSAGE}</p>
      ) : !enabled ? (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">{CAMPAIGNS_DISABLED_MESSAGE}</p>
      ) : (
        <CampaignWizard
          services={services}
          smsAllowed={smsAllowed}
          historyHref={historyHref}
          emailHourlyLimit={campaignHourlyLimit("email")}
          smsSettingsHref={tenant ? `/admin/parametres?tab=sms&tenant=${encodeURIComponent(tenant)}` : "/admin/parametres?tab=sms"}
        />
      )}
    </div>
  )
}
