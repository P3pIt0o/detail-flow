import type { Metadata } from "next"
import Link from "next/link"
import { requireCompanyMember } from "@/lib/admin"
import { FlowCallSettings } from "@/components/flow/call-settings"
import { FlowCheckin } from "@/components/flow/checkin"
import { eachModeAvailable, flowSchemaReady, getFlowSettings, listPendingCheckins, ownerSmsReady } from "@/lib/flow/calls-store"
import { ownerMobile } from "@/lib/flow/calls"
import { getFlowPack } from "@/lib/flow/pack"
import { getVoiceProvider } from "@/lib/flow/voice"
import { isSocialPublishingConfigured } from "@/lib/flow/social/config"
import { COMING_SOON } from "@/lib/flow/social/messages"
import { getFlowSocialPack } from "@/lib/flow/social/pack"
import { getAccount } from "@/lib/flow/social/store"
import { withTenant } from "@/lib/tenant-link"

export const metadata: Metadata = { title: "Flow" }
export const dynamic = "force-dynamic"

/**
 * Page Flow : carte Instagram (L127, OWNER/ADMIN) + point après les prestations (L128, OWNER seulement).
 * companyId depuis la session uniquement (requireCompanyMember). L125 y ajoutera son plan à sa fusion.
 */
export default async function FlowPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const ctx = await requireCompanyMember()
  const { tenant } = await searchParams
  const company = ctx.tenant
  const isOwner = ctx.isSuperAdmin || ctx.role === "OWNER"

  // L127 — Instagram
  const pack = getFlowSocialPack()
  const configured = isSocialPublishingConfigured()
  const canPublish = isOwner || ctx.role === "ADMIN"
  const account = configured && canPublish ? await getAccount(company.id) : null
  const status = !configured ? COMING_SOON : account ? `Connecté : @${account.username}` : "Pas encore connecté."

  // L128 — point après les prestations (propriétaire, migration appliquée)
  const t = getFlowPack().calls
  const callsReady = isOwner && (await flowSchemaReady())
  const calls = callsReady
    ? await Promise.all([
        getFlowSettings(company.id),
        listPendingCheckins(company.id),
        ownerSmsReady(company.id),
        eachModeAvailable(),
      ])
    : null
  const hasPhone = ownerMobile(company.phone) != null
  const smsOnly = getVoiceProvider() == null

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight text-foreground">Flow</h1>

      {calls ? (
        <section className="flex flex-col gap-4">
          <header>
            <h2 className="text-lg font-bold text-foreground">{t.checkin.title}</h2>
            {calls[0].enabled && !hasPhone ? (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {t.checkin.noPhone}
              </p>
            ) : calls[0].enabled && !calls[2] ? (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {t.checkin.noSms}
              </p>
            ) : calls[0].enabled && smsOnly ? (
              <p className="mt-1 text-sm text-muted-foreground">{t.checkin.smsOnly}</p>
            ) : null}
          </header>
          <FlowCheckin items={calls[1]} photosHref={withTenant("/admin/parametres?tab=gallery", tenant ?? null)} />
          <FlowCallSettings settings={calls[0]} eachAvailable={calls[3]} />
        </section>
      ) : isOwner ? (
        <p className="text-base text-muted-foreground">{t.settings.migrationPending}</p>
      ) : null}

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        <b className="text-foreground">Instagram</b>
        <p className="text-sm text-muted-foreground">{pack.menuHint}</p>
        {canPublish ? (
          <>
            <p className="text-sm text-muted-foreground">{status}</p>
            <Link
              href={withTenant("/admin/flow/instagram", tenant ?? null)}
              className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground"
            >
              {account ? "Ouvrir" : "Commencer"}
            </Link>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Réservé au responsable de l&apos;entreprise.</p>
        )}
      </div>
    </div>
  )
}
