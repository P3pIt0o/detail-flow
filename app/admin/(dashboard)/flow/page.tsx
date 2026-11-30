import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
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
import { canUseFeature } from "@/lib/licensing/enforce"
import { loadFlowPage } from "@/lib/flow/server"
import { showFlow } from "@/lib/admin/nav"
import { FlowPageView } from "@/components/flow/flow-page-view"
import { FlowBadge } from "@/components/flow/flow-ui"
import { loadDailyView } from "@/lib/flow/daily/service"
import { missingDebriefs } from "@/lib/flow/debrief/store"
import { getFlowDailyPack, getFlowDebriefPack } from "@/lib/flow/packs"
import { DailyBrief, DailySettingsRow } from "@/components/flow/daily-brief"
import { DailyActivate } from "@/components/flow/daily-activate"

export const metadata: Metadata = { title: "Flow" }
export const dynamic = "force-dynamic"

/**
 * Page Flow : plan de la semaine et réglages (L125, droit `flow` vérifié côté serveur), point après les prestations
 * (L128, OWNER seulement) et carte Instagram (L127, OWNER/ADMIN). companyId depuis la session uniquement (requireCompanyMember).
 */
export default async function FlowPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const ctx = await requireCompanyMember()
  const { tenant } = await searchParams
  const company = ctx.tenant
  const isOwner = ctx.isSuperAdmin || ctx.role === "OWNER"
  if (!showFlow({ customSiteKey: company.customSiteKey ?? null })) notFound()

  // L125 — plan de la semaine (questionnaire, actions)
  const flowAllowed = await canUseFeature(company.id, "flow")
  const flowData = flowAllowed
    ? await loadFlowPage(company.id, { timezone: company.timezone, fallbackName: company.name ?? "" })
    : null
  // L129 — point du jour : OWNER / ADMIN (D11), droit `flow`, migration appliquée (sinon rien).
  // Jamais pour un super-admin en assistance : afficher le point le créerait (envois autorisés compris).
  const canDaily = flowAllowed && !ctx.isSuperAdmin && (ctx.role === "OWNER" || ctx.role === "ADMIN")
  const dailyView = canDaily
    ? await loadDailyView(company.id, { timezone: company.timezone, fallbackName: company.name ?? "", phone: company.phone })
    : null
  const dpack = getFlowDailyPack()
  const dailyNode = dailyView ? (
    dailyView.memory.enabled ? (
      <DailyBrief
        point={dailyView.point}
        nextAt={dailyView.nextAt}
        tenant={tenant ?? null}
        texts={{ openQuestion: dpack.openQuestion, quietLine: dpack.quietLine, calibrationIntro: dpack.calibrationIntro }}
      />
    ) : (
      <DailyActivate intro={dpack.calibrationIntro} defaultTime={dailyView.memory.briefTime} smsPossible={dailyView.smsPossible} hideLater />
    )
  ) : null
  const dailySettings = dailyView?.memory.enabled ? (
    <DailySettingsRow enabled time={dailyView.memory.briefTime} sms={dailyView.memory.smsEnabled} smsPossible={dailyView.smsPossible} />
  ) : null
  const debriefPack = getFlowDebriefPack()
  const debriefTexts = {
    title: debriefPack.title,
    durationLabel: debriefPack.durationLabel,
    issueLabel: debriefPack.issueLabel,
    durations: debriefPack.durations,
    noIssue: debriefPack.noIssue,
    issues: debriefPack.issues,
    notePlaceholder: debriefPack.notePlaceholder,
    save: debriefPack.save,
    noThanks: debriefPack.noThanks,
  }

  const flowMessage = (text: string) => (
    <div className="flex flex-col gap-2">
      <FlowBadge />
      <p className="text-base text-foreground">{text}</p>
    </div>
  )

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
  // L129 — point du soir : le débrief s'ajoute pour les visites qui n'en ont pas.
  const debriefIds = calls && dailyView ? await missingDebriefs(company.id, calls[1].map((i) => i.id)) : []

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      {flowData ? (
        <FlowPageView
          profile={flowData.profile}
          plan={flowData.plan}
          tenant={tenant ?? null}
          daily={dailyNode}
          dailySettings={dailySettings}
          memoryHref={dailyView ? withTenant("/admin/flow/memoire", tenant ?? null) : null}
          practicesHref={canDaily ? withTenant("/admin/flow/bonnes-pratiques", tenant ?? null) : null}
        />
      ) : (
        <>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Flow</h1>
          {flowMessage(flowAllowed ? "Flow arrive très bientôt dans votre espace." : "Flow n'est pas disponible avec votre formule.")}
        </>
      )}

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
          <FlowCheckin
            items={calls[1]}
            photosHref={withTenant("/admin/parametres?tab=gallery", tenant ?? null)}
            debriefIds={debriefIds}
            debriefTexts={debriefTexts}
            tenant={tenant ?? null}
          />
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
