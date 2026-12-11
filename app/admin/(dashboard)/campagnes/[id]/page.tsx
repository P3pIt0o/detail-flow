import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { humanReservationUrl } from "@/lib/admin/public-link"
import {
  CampaignsSchemaNotReadyError,
  getCampaign,
  getCampaignMeasure,
  loadCampaignAccent,
  zoneOf,
} from "@/lib/ad-campaigns/store"
import { campaignLink, campaignTitle, formatEuros, shortDate, spendTargetWeek, zoneLabel } from "@/lib/ad-campaigns/model"
import { withTenant } from "@/lib/tenant-link"
import { CampaignsInitializing, CampaignsLocked } from "@/components/admin/ad-campaigns/campaigns-states"
import { CampaignLaunchGuide } from "@/components/admin/ad-campaigns/campaign-launch-guide"
import { CampaignSpendForm } from "@/components/admin/ad-campaigns/campaign-spend-form"
import { CampaignDeleteButton } from "@/components/admin/ad-campaigns/campaign-delete-button"

export const metadata: Metadata = { title: "Campagne · DetailFlow" }

export default async function CampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const ctx = await requireCompanyMember()
  const companyId = ctx.tenant.id
  const [{ id }, sp] = await Promise.all([params, searchParams])
  const tenant = typeof sp.tenant === "string" ? sp.tenant : null
  const wrap = (body: React.ReactNode) => <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6">{body}</div>

  if (!(await canUseFeature(companyId, "ad_campaigns"))) {
    return wrap(
      <>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Campagnes pub</h1>
        <CampaignsLocked href={withTenant("/admin/abonnement", tenant)} />
      </>,
    )
  }

  let campaign
  try {
    campaign = await getCampaign(companyId, Number(id))
  } catch (err) {
    if (err instanceof CampaignsSchemaNotReadyError) return wrap(<CampaignsInitializing />)
    throw err
  }
  // Campagne absente OU d'un autre tenant : même réponse.
  if (!campaign) notFound()

  const zone = zoneOf(campaign)
  const link = campaignLink(humanReservationUrl(ctx.tenant.slug, process.env.NEXT_PUBLIC_ROOT_DOMAIN), campaign.code)
  const guide = (
    <CampaignLaunchGuide
      campaignId={campaign.id}
      zone={zoneLabel(zone)}
      adText={campaign.adText}
      link={link}
      photoUrls={campaign.photoUrls}
      visual={{
        title: campaign.serviceName,
        price: formatEuros(campaign.fromPriceCents),
        zone: zoneLabel(zone),
        accent: await loadCampaignAccent(companyId),
      }}
      launched={campaign.launchedAt != null}
    />
  )
  const back = withTenant("/admin/campagnes", tenant)
  const title = <h1 className="text-2xl font-bold tracking-tight text-foreground">{campaignTitle(campaign.serviceName, zone)}</h1>
  const footer = (
    <div className="flex flex-wrap items-center gap-4 pt-2">
      <Link href={back} className="text-sm font-medium text-primary hover:underline">
        Toutes mes campagnes
      </Link>
      <CampaignDeleteButton campaignId={campaign.id} backHref={back} />
    </div>
  )

  const measure = await getCampaignMeasure(companyId, campaign, ctx.tenant.timezone)
  if (!measure || sp.guide === "1") return wrap(<>{title}{guide}{footer}</>)

  const { current, weeks, advice } = measure
  const target = spendTargetWeek(weeks)
  return wrap(
    <>
      <div>
        {title}
        <p className="text-sm text-muted-foreground">
          Semaine {current.week} · du {shortDate(current.start)} au {shortDate(current.end)}
        </p>
      </div>
      {/* Aperçu validé : budget avant les compteurs sur mobile, après sur ordinateur. */}
      <div className="flex flex-col gap-5">
        <div className="grid max-w-xl grid-cols-3 gap-2">
          <Kpi value={String(current.clicks)} label={current.clicks > 1 ? "ouvertures du lien" : "ouverture du lien"} />
          <Kpi value={String(current.bookings)} label={current.bookings > 1 ? "réservations" : "réservation"} />
          <Kpi value={current.costCents == null ? "—" : formatEuros(current.costCents)} label="coût d'une réservation" />
        </div>
        <div className="order-first max-w-xl rounded-xl border border-border bg-card p-3 sm:order-none">
          <CampaignSpendForm
            key={target.week}
            campaignId={campaign.id}
            week={target.week === current.week ? undefined : target.week}
            label={target.week === current.week ? undefined : `Budget dépensé en semaine ${target.week} (€)`}
            initial={target.spendCents == null ? "" : centsToInput(target.spendCents)}
          />
        </div>
      </div>
      <div className="max-w-xl rounded-xl border-2 border-primary bg-card p-3">
        <h2 className="mb-1 text-sm font-semibold text-foreground">Conseil de la semaine</h2>
        <p className="text-sm text-foreground">{advice.text}</p>
      </div>
      {weeks.length > 1 ? (
        <ul className="flex max-w-xl flex-col gap-1">
          {weeks
            .slice(0, -1)
            .reverse()
            .map((w) => (
              <li key={w.week} className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">
                Semaine {w.week} · {w.spendCents == null ? "budget non saisi" : formatEuros(w.spendCents)} ·{" "}
                {w.clicks} {w.clicks > 1 ? "ouvertures" : "ouverture"} ·{" "}
                {w.bookings} {w.bookings > 1 ? "réservations" : "réservation"}
                {w.costCents == null ? "" : ` · ${formatEuros(w.costCents)}`}
                <details className="mt-1">
                  <summary className="cursor-pointer text-primary">Corriger le budget</summary>
                  <div className="mt-2">
                    <CampaignSpendForm
                      campaignId={campaign.id}
                      week={w.week}
                      label={`Budget dépensé en semaine ${w.week} (€)`}
                      initial={w.spendCents == null ? "" : centsToInput(w.spendCents)}
                    />
                  </div>
                </details>
              </li>
            ))}
        </ul>
      ) : null}
      <Link
        href={withTenant(`/admin/campagnes/${campaign.id}?guide=1`, tenant)}
        className="inline-flex min-h-10 w-fit items-center rounded-lg border border-border px-4 text-sm font-medium text-foreground hover:bg-muted"
      >
        Revoir le guide de lancement
      </Link>
      {footer}
    </>,
  )
}

function Kpi({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3 text-center">
      <b className="block text-xl text-foreground">{value}</b>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  )
}

/** « 70 » ou « 70,50 » pour pré-remplir le champ. */
function centsToInput(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, "0")}`
}
