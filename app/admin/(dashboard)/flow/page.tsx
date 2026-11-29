import type { Metadata } from "next"
import { requireCompanyMember } from "@/lib/admin"
import { FlowCallSettings } from "@/components/flow/call-settings"
import { FlowCheckin } from "@/components/flow/checkin"
import { eachModeAvailable, flowSchemaReady, getFlowSettings, listPendingCheckins, ownerSmsReady } from "@/lib/flow/calls-store"
import { ownerMobile } from "@/lib/flow/calls"
import { getFlowPack } from "@/lib/flow/pack"
import { getVoiceProvider } from "@/lib/flow/voice"
import { withTenant } from "@/lib/tenant-link"

export const metadata: Metadata = { title: "Flow" }
export const dynamic = "force-dynamic"

export default async function FlowPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { tenant } = await searchParams
  // Réservé au propriétaire ; companyId depuis la session uniquement.
  const { tenant: company } = await requireCompanyMember(["OWNER"])
  const t = getFlowPack().calls

  if (!(await flowSchemaReady())) {
    return (
      <div className="mx-auto max-w-2xl">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Flow</h1>
        <p className="mt-2 text-base text-muted-foreground">{t.settings.migrationPending}</p>
      </div>
    )
  }

  const [settings, items, smsReady, eachAvailable] = await Promise.all([
    getFlowSettings(company.id),
    listPendingCheckins(company.id),
    ownerSmsReady(company.id),
    eachModeAvailable(),
  ])
  const hasPhone = ownerMobile(company.phone) != null
  const smsOnly = getVoiceProvider() == null

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t.checkin.title}</h1>
        {settings.enabled && !hasPhone ? (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {t.checkin.noPhone}
          </p>
        ) : settings.enabled && !smsReady ? (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {t.checkin.noSms}
          </p>
        ) : settings.enabled && smsOnly ? (
          <p className="mt-1 text-sm text-muted-foreground">{t.checkin.smsOnly}</p>
        ) : null}
      </header>
      <FlowCheckin items={items} photosHref={withTenant("/admin/parametres?tab=gallery", tenant ?? null)} />
      <FlowCallSettings settings={settings} eachAvailable={eachAvailable} />
    </div>
  )
}
