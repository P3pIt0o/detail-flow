import type { Metadata } from "next"
import Link from "next/link"
import { requireCompanyMember } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { CampaignsSchemaNotReadyError, listCampaigns, zoneOf, type CampaignListItem } from "@/lib/ad-campaigns/store"
import { campaignTitle, shortDate } from "@/lib/ad-campaigns/model"
import { businessToday } from "@/lib/analytics/periods"
import { withTenant } from "@/lib/tenant-link"
import { CampaignsInitializing, CampaignsLocked } from "@/components/admin/ad-campaigns/campaigns-states"

export const metadata: Metadata = {
  title: "Campagnes pub · DetailFlow",
  description: "Préparez votre publicité, lancez-la sur Meta, mesurez ce qu'elle rapporte.",
}

export default async function CampaignsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const ctx = await requireCompanyMember()
  const companyId = ctx.tenant.id
  const sp = await searchParams
  const tenant = typeof sp.tenant === "string" ? sp.tenant : null
  const allowed = await canUseFeature(companyId, "ad_campaigns")

  const header = (
    <header className="flex flex-col gap-1">
      <h1 className="text-2xl font-bold tracking-tight text-foreground">Campagnes pub</h1>
      <p className="text-sm text-muted-foreground">Préparez votre publicité, lancez-la sur Meta, mesurez ce qu&apos;elle rapporte.</p>
    </header>
  )
  const shell = (body: React.ReactNode) => <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6">{header}{body}</div>

  if (!allowed) return shell(<CampaignsLocked href={withTenant("/admin/abonnement", tenant)} />)

  let items: CampaignListItem[]
  try {
    items = await listCampaigns(companyId)
  } catch (err) {
    if (err instanceof CampaignsSchemaNotReadyError) return shell(<CampaignsInitializing />)
    throw err
  }

  const tz = ctx.tenant.timezone
  return shell(
    <>
      <Link
        href={withTenant("/admin/campagnes/nouvelle", tenant)}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 sm:w-fit"
      >
        Préparer une campagne
      </Link>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune campagne pour l&apos;instant.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((c) => (
            <li key={c.id}>
              <Link
                href={withTenant(`/admin/campagnes/${c.id}`, tenant)}
                className="block rounded-xl border border-border bg-card p-3 hover:bg-muted/50"
              >
                <b className="text-foreground">{campaignTitle(c.serviceName, zoneOf(c))}</b>
                <span className="block text-sm text-muted-foreground">
                  {c.launchedAt ? `Lancée le ${shortDate(businessToday(c.launchedAt, tz))}` : "À lancer"} · {c.bookings}{" "}
                  {c.bookings > 1 ? "réservations" : "réservation"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>,
  )
}
