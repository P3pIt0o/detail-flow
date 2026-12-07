import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ChevronRight } from "lucide-react"
import { requireCompanyMember } from "@/lib/admin"
import { FlowCallSettings } from "@/components/flow/call-settings"
import { FlowCheckin } from "@/components/flow/checkin"
import { eachModeAvailable, flowSchemaReady, getFlowSettings, listPendingCheckins, ownerSmsReady } from "@/lib/flow/calls-store"
import { ownerMobile } from "@/lib/flow/calls"
import { getFlowPack, getFlowProspectsPack } from "@/lib/flow/pack"
import { prospectCounts } from "@/lib/flow/prospects-store"
import { getFlowPack as getFlowPlanPack } from "@/lib/flow/packs"
import { getVoiceProvider } from "@/lib/flow/voice"
import { isSocialPublishingConfigured } from "@/lib/flow/social/config"
import { COMING_SOON } from "@/lib/flow/social/messages"
import { getFlowSocialPack } from "@/lib/flow/social/pack"
import { getAccount } from "@/lib/flow/social/store"
import { getFlowBrief } from "@/lib/flow/automation/run"
import { buildFlowHome, buildJournal, shouldShowIntro, singleSearchEntry } from "@/lib/flow/home"
import { buildCheckinPreview } from "@/lib/flow/automation/previews"
import { FlowOffer } from "@/components/flow/flow-intro"
import { lastSocialPostAt, loadFlowJournal, loadReviewedNames, loadWeekDoneCounts } from "@/lib/flow/home-store"
import { withTenant } from "@/lib/tenant-link"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getFlowProfile, loadFlowPage } from "@/lib/flow/server"
import { showFlow } from "@/lib/admin/nav"
import { FlowPageView } from "@/components/flow/flow-page-view"
import { FlowJournal } from "@/components/flow/flow-home"
import { loadDailyView } from "@/lib/flow/daily/service"
import { missingDebriefs } from "@/lib/flow/debrief/store"
import { getFlowDailyPack, getFlowDebriefPack, getFlowGuide } from "@/lib/flow/packs"
import { DailyBrief, DailySettingsRow, GapCard } from "@/components/flow/daily-brief"
import { getGapView } from "@/lib/flow/gaps/run"
import { GAP_MAX_CHOICES, GAP_PER_WEEK_CHOICES } from "@/lib/flow/gaps/rules"
import { DailyActivate } from "@/components/flow/daily-activate"
import { loadAgentView } from "@/lib/flow/agent/view"
import { loadResultCounts } from "@/lib/flow/agent/results"
import { WeekPlanCard } from "@/components/flow/week-plan"
import { FlowWeekTiles } from "@/components/flow/flow-week-tiles"
import { frontEvent, proposalType, usableModes } from "@/lib/flow/plan"
import { outreachDomain } from "@/lib/brand"
import { buildWeekDone } from "@/lib/flow/week-done"
import { FlowBilans } from "@/components/flow/bilan-sheet"
import { loadBilans } from "@/lib/flow/bilans/facts"
import { listPriceChanges } from "@/lib/flow/bilans/store"
import { localToday } from "@/lib/flow/daily/service"

export const metadata: Metadata = { title: "Flow" }
export const dynamic = "force-dynamic"

const FLOW_TITLE = "Flow"

/**
 * Page Flow (L132) : Flow parle en premier — « Bonjour <prénom> », sa phrase, 3 actions du jour
 * au maximum (OWNER/ADMIN), « Ce que j'ai fait pour vous », puis les réglages repliés : plan
 * L125 (droit `flow`), point après les prestations L128 (OWNER), météo et relances L130,
 * Instagram L127. companyId depuis la session uniquement (requireCompanyMember).
 */
export default async function FlowPage({ searchParams }: { searchParams: Promise<{ tenant?: string; bilan?: string }> }) {
  const ctx = await requireCompanyMember()
  const { tenant, bilan } = await searchParams
  const company = ctx.tenant
  const isOwner = ctx.isSuperAdmin || ctx.role === "OWNER"
  const canAct = isOwner || ctx.role === "ADMIN"
  if (!showFlow({ customSiteKey: company.customSiteKey ?? null })) notFound()
  const home = getFlowPlanPack().home

  // L125 — plan de la semaine (questionnaire, actions)
  const flowAllowed = await canUseFeature(company.id, "flow")
  const reviewed = flowAllowed ? await loadReviewedNames(company.id) : new Set<string>()
  const flowData = flowAllowed
    ? await loadFlowPage(company.id, { timezone: company.timezone, fallbackName: company.name ?? "", reviewed })
    : null
  // L129 — point du jour : OWNER / ADMIN (D11), droit `flow`, migration appliquée (sinon rien).
  // Jamais pour un super-admin en assistance : afficher le point le créerait (envois autorisés compris).
  const canDaily = flowAllowed && !ctx.isSuperAdmin && (ctx.role === "OWNER" || ctx.role === "ADMIN")
  const dailyView = canDaily
    ? await loadDailyView(company.id, { timezone: company.timezone, fallbackName: company.name ?? "", phone: company.phone })
    : null
  // L152 — jours creux : mêmes droits que le point du jour (gérant, droit `flow`, jamais en assistance).
  const gapView = canDaily ? await getGapView(company.id) : null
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


  // L127 — Instagram
  const pack = getFlowSocialPack()
  const configured = isSocialPublishingConfigured()
  const account = configured && canAct ? await getAccount(company.id) : null
  const status = !configured ? COMING_SOON : account ? `Connecté : @${account.username}` : "Pas encore connecté."
  // L136 : la présentation ne promet pas Instagram tant que la publication n'est pas activée.
  const instagramNote = configured ? null : COMING_SOON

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

  // L130 (proposition) + L127 (dernière publication) + journal : lectures filtrées par companyId.
  const now = new Date()
  const [brief, lastPostAt, journal] = await Promise.all([
    canAct ? getFlowBrief(company.id, now) : null,
    account ? lastSocialPostAt(company.id) : undefined,
    loadFlowJournal(company.id),
  ])
  const locked = flowData ? null : flowAllowed ? "Flow arrive très bientôt dans votre espace." : "Flow n'est pas disponible avec votre formule."
  // L141 — bilans : OWNER / ADMIN, droit `flow` ; une lecture en échec masque la carte, pas la page.
  const bilans =
    flowAllowed && canAct
      ? await Promise.all([
          loadBilans(company.id, { today: localToday(now, company.timezone).date, now }),
          listPriceChanges(company.id),
        ]).catch(() => {
          console.error("[flow] bilans_error", { companyId: company.id })
          return null
        })
      : null
  const agent = canAct && flowData ? await loadAgentView(company.id, company.timezone, now, ctx.isSuperAdmin) : null
  // L153 : les propositions sont classées selon ce qu'elles ont réellement rapporté à CE pro.
  const earned = canAct && flowData ? await loadResultCounts(company.id, now).catch(() => null) : null
  // L151 : « Automatique » et « Arrêté » ne sont jamais proposés ; un type de proposition en tête au plus une fois par semaine.
  const day = buildFlowHome(
    {
      canAct,
      locked,
      plan: flowData?.plan ?? [],
      proposal: brief?.proposal ?? null,
      checkinCount: calls?.[1].length ?? 0,
      instagram: { connected: Boolean(account), lastPostAt },
      now,
      // Sans le droit `flow`, les reports des lignes affichées sont quand même relus.
      memory: flowData ? flowData.profile?.actions : (await getFlowProfile(company.id))?.actions,
      modes: usableModes(agent?.modes ?? null, Boolean(outreachDomain())),
      eventOf: (k) => (flowData ? frontEvent(k, flowData.context) : ""),
      timezone: company.timezone,
      yields: earned ? { followups: (earned.followupCents ?? 0) + (earned.gapCents ?? 0) } : undefined,
    },
    getFlowPlanPack(),
  )
  const weekDone = canAct && flowData ? buildWeekDone(await loadWeekDoneCounts(company.id, now), home.weekDone) : null
  const frontKeyOfDay = day.front?.kind === "plan" ? day.front.action.key : null
  const mark =
    frontKeyOfDay && flowData && !ctx.isSuperAdmin
      ? { type: proposalType(frontKeyOfDay), event: frontEvent(frontKeyOfDay, flowData.context) }
      : day.front?.kind === "proposal" && flowData && !ctx.isSuperAdmin
        ? { type: "followups", event: "" }
        : null
  // L126 : compteurs de prospects (filtrés par companyId).
  const prospects = flowData ? await prospectCounts(company.id, now) : null
  const onHome = new Set(day.items.flatMap((i) => (i.kind === "plan" ? [i.action.key] : [])))
  // L136 : une seule entrée vers la recherche (action du jour OU carte).
  const search = singleSearchEntry(
    day.items,
    (flowData?.plan ?? []).filter((a) => !onHome.has(a.key)),
    Boolean(flowData) && flowData?.profile?.permissions.prospecting !== false,
  )
  // L136 : présentation une seule fois (propriétaire / admin, jamais en assistance).
  const showIntro = shouldShowIntro({
    canAct,
    isSuperAdmin: ctx.isSuperAdmin,
    available: Boolean(flowData),
    actions: flowData?.profile?.actions ?? {},
  })

  const checkin = calls ? (
    <FlowCheckin
      items={calls[1]}
      photosHref={withTenant("/admin/parametres?tab=gallery", tenant ?? null)}
      debriefIds={debriefIds}
      debriefTexts={debriefTexts}
      tenant={tenant ?? null}
    />
  ) : null

  const settings = (
    <>
      {calls ? (
        <section className="flex flex-col gap-4">
          <header>
            <h2 className="text-base font-semibold text-foreground">{t.checkin.title}</h2>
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
          {calls[1].length === 0 ? checkin : null}
          <FlowCallSettings settings={calls[0]} eachAvailable={calls[3]} smsOnly={smsOnly} preview={buildCheckinPreview()} />
        </section>
      ) : isOwner ? (
        <p className="text-base text-muted-foreground">{t.settings.migrationPending}</p>
      ) : null}

      {canAct ? (
        <Link
          href={withTenant(agent ? "/admin/flow/reglages" : "/admin/flow/automatisations", tenant ?? null)}
          className="flex min-h-14 items-center justify-between gap-3 border-y border-border text-base text-foreground"
        >
          {agent ? "Ce que Flow fait pour moi" : home.automationLink}
          <ChevronRight className="size-4 text-primary" aria-hidden="true" />
        </Link>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold text-foreground">Instagram</h2>
        <p className="text-sm text-muted-foreground">{home.instagramExplain}</p>
        {canAct ? (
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
      </section>
    </>
  )

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      {/* L151 — « Flow » + une phrase, « Cette semaine » en tuiles, UNE action « À faire maintenant ». */}
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight text-foreground text-balance">{FLOW_TITLE}</h1>
        <p className="text-sm text-muted-foreground">{home.tagline}</p>
      </header>

      <FlowWeekTiles view={weekDone} title={home.page.thisWeek} />

      <FlowPageView
        profile={flowData?.profile ?? null}
        plan={search.week}
        ideas={day.later}
        todoTitle={home.page.todo}
        nothingNew={flowAllowed && canAct && flowData && !day.front ? { line: home.nothingNew, mission: agent?.mission?.next ?? null } : null}
        mark={mark}
        settingsHref={canAct && agent ? withTenant("/admin/flow/reglages", tenant ?? null) : null}
        planCard={agent ? <WeekPlanCard view={agent} tenant={tenant ?? null} /> : null}
        intro={showIntro ? { storageKey: `flow_intro_seen:${company.id}`, note: instagramNote } : null}
        offer={
          flowAllowed ? null : (
            <FlowOffer plansHref={canAct ? withTenant("/admin/abonnement", tenant ?? null) : null} instagramNote={instagramNote} />
          )
        }
        canSnooze={!ctx.isSuperAdmin}
        tenant={tenant ?? null}
        items={day.front ? [day.front] : []}
        locked={locked}
        settings={settings}
        daily={
          dailyNode || gapView ? (
            <>
              {dailyNode}
              {gapView ? <GapCard view={gapView} maxChoices={GAP_MAX_CHOICES} perWeekChoices={GAP_PER_WEEK_CHOICES} /> : null}
            </>
          ) : null
        }
        dailySettings={dailySettings}
        memoryHref={dailyView ? withTenant("/admin/flow/memoire", tenant ?? null) : null}
        practicesHref={canDaily ? withTenant("/admin/flow/bonnes-pratiques", tenant ?? null) : null}
        guideHref={canDaily ? withTenant("/admin/flow/guide", tenant ?? null) : null}
        guideLabel={getFlowGuide().texts.title}
      >
        {bilans ? (
          <FlowBilans
            // « ?bilan=prix » (point du jour) remonte le composant avec la fenêtre ouverte.
            key={bilan ?? ""}
            data={bilans[0]}
            changes={bilans[1].map((c) => ({ id: c.id, serviceName: c.serviceName, field: c.field }))}
            tenant={tenant ?? null}
            readOnly={ctx.isSuperAdmin}
            initialOpen={bilan === "prix" ? "prices" : null}
          />
        ) : null}
        {/* L126 — Trouver des prospects (une touche pour ouvrir la recherche), masquée si « Prospection » est retirée. */}
        {search.showCard ? (
          <section aria-labelledby="flow-prospects-title" className="flex flex-col gap-3 rounded-xl border-2 border-primary bg-card p-4">
            <h2 id="flow-prospects-title" className="text-base font-semibold text-foreground">Trouver des prospects</h2>
            <p className="text-sm text-muted-foreground">{getFlowProspectsPack().cardHint}</p>
            {prospects && prospects.total > 0 ? (
              <p className="text-sm text-muted-foreground">
                {prospects.total} prospect{prospects.total > 1 ? "s" : ""}
                {prospects.due > 0 ? ` · ${prospects.due} à relancer` : ""}
              </p>
            ) : null}
            <Link
              href={withTenant("/admin/flow/prospects", tenant ?? null)}
              className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground"
            >
              Chercher autour de moi
            </Link>
          </section>
        ) : null}
        {calls && calls[1].length > 0 ? (
          <section id="flow-points" aria-labelledby="flow-points-title" className="flex scroll-mt-20 flex-col gap-3">
            <h2 id="flow-points-title" className="text-base font-semibold text-foreground">
              {t.checkin.title}
            </h2>
            {checkin}
          </section>
        ) : null}
        <FlowJournal lines={buildJournal(journal, now, company.timezone, getFlowPlanPack())} />
      </FlowPageView>
    </div>
  )
}
