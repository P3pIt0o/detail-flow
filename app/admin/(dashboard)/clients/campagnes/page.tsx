import type { Metadata } from "next"
import Link from "next/link"
import { requireCompanyMember } from "@/lib/admin"
import { canUseCampaignFeature } from "@/lib/campaigns/store"
import {
  CAMPAIGNS_DISABLED_MESSAGE,
  CAMPAIGNS_LOCKED_MESSAGE,
  CAMPAIGNS_MIGRATION_MESSAGE,
  campaignsEnabled,
} from "@/lib/campaigns/core"
import { campaignsSchemaReady, getCompanyInfo, listCampaigns } from "@/lib/campaigns/store"
import { CampaignHistory } from "@/components/admin/campaigns/campaign-history"
import { buttonVariants } from "@/components/ui/button"

export const metadata: Metadata = { title: "Campagnes" }
export const dynamic = "force-dynamic"

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">{children}</p>
}

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const ctx = await requireCompanyMember()
  const companyId = ctx.tenant.id
  const { tenant } = await searchParams
  const q = tenant ? `?tenant=${encodeURIComponent(tenant)}` : ""
  const canManage = ctx.role === "OWNER" || ctx.role === "ADMIN"

  const allowed = await canUseCampaignFeature(companyId, "client_campaigns")
  const ready = allowed ? await campaignsSchemaReady() : false
  const enabled = campaignsEnabled()
  const [items, company] = ready ? await Promise.all([listCampaigns(companyId), getCompanyInfo(companyId)]) : [[], null]

  return (
    <div className="max-w-[640px] space-y-4">
      <Link href={`/admin/clients${q}`} className="text-sm text-muted-foreground hover:text-foreground">
        ← Clients
      </Link>
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Campagnes</h1>
        <p className="text-sm text-muted-foreground">Relancez vos clients par e-mail ou SMS et suivez les résultats.</p>
      </div>
      {!allowed ? (
        <Notice>{CAMPAIGNS_LOCKED_MESSAGE}</Notice>
      ) : !ready ? (
        <Notice>{CAMPAIGNS_MIGRATION_MESSAGE}</Notice>
      ) : (
        <>
          {!enabled ? (
            <Notice>{CAMPAIGNS_DISABLED_MESSAGE}</Notice>
          ) : canManage ? (
            <Link href={`/admin/clients/campagnes/nouvelle${q}`} className={buttonVariants({ className: "w-full" })}>
              Nouvelle campagne
            </Link>
          ) : null}
          <CampaignHistory items={items} timeZone={company?.timezone ?? "Europe/Paris"} canCancel={canManage} />
        </>
      )}
    </div>
  )
}
