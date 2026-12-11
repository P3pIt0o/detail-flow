import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { FlowCheckin } from "@/components/flow/checkin"
import { flowSchemaReady as callsReady, listPendingCheckins } from "@/lib/flow/calls-store"
import { getFlowPack } from "@/lib/flow/pack"
import { getFlowPack as getFlowPlanPack, getFlowDailyPack, getFlowDebriefPack } from "@/lib/flow/packs"
import { isSocialPublishingConfigured } from "@/lib/flow/social/config"
import { COMING_SOON } from "@/lib/flow/social/messages"
import { getAccount } from "@/lib/flow/social/store"
import { buildFlowHome } from "@/lib/flow/home"
import { FlowOffer } from "@/components/flow/flow-intro"
import { lastSocialPostAt, loadReviewedNames } from "@/lib/flow/home-store"
import { withTenant } from "@/lib/tenant-link"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getFlowProfile, loadFlowPage } from "@/lib/flow/server"
import { showFlow } from "@/lib/admin/nav"
import { loadDailyView, localToday } from "@/lib/flow/daily/service"
import { missingDebriefs } from "@/lib/flow/debrief/store"
import { DailyBrief } from "@/components/flow/daily-brief"
import { DailyActivate } from "@/components/flow/daily-activate"
import { loadAutomationModes } from "@/lib/flow/agent/view"
import { agentSchemaReady, isPaused } from "@/lib/flow/agent/settings-store"
import { flowSchemaReady } from "@/lib/flow/automation/store"
import { loadResultCounts } from "@/lib/flow/agent/results"
import { frontEvent, proposalType, usableModes } from "@/lib/flow/plan"
import { outreachDomain } from "@/lib/brand"
import { FlowBilans } from "@/components/flow/bilan-sheet"
import { loadBilans } from "@/lib/flow/bilans/facts"
import { listPriceChanges } from "@/lib/flow/bilans/store"
import { listProposals } from "@/lib/flow/proposals"
import { loadEarnings } from "@/lib/flow/earnings"
import { loadDone } from "@/lib/flow/done-journal"
import { loadLines } from "@/lib/flow/lines-store"
import { FlowTabs } from "@/components/flow/flow-tabs"
import { EarningsBanner } from "@/components/flow/earnings-banner"
import { ProposalList } from "@/components/flow/proposal-list"
import { DoneJournal, MoreBlock, UpToDate } from "@/components/flow/today-view"
import { FlowSetup } from "@/components/flow/onboarding"

export const metadata: Metadata = { title: "Flow" }
export const dynamic = "force-dynamic"

/**
 * L156 — Flow, onglet « Aujourd'hui » : ce que Flow a rapporté, les propositions à valider, ce qu'il a fait.
 * `companyId` : session uniquement (requireCompanyMember). Envois et montants : OWNER / ADMIN, droit `flow`.
 */
export default async function FlowPage({ searchParams }: { searchParams: Promise<{ tenant?: string; bilan?: string }> }) {
  const ctx = await requireCompanyMember()
  const { tenant: tenantParam, bilan } = await searchParams
  const tenant = tenantParam ?? null
  const company = ctx.tenant
  const isOwner = ctx.isSuperAdmin || ctx.role === "OWNER"
  const canAct = isOwner || ctx.role === "ADMIN"
  if (!showFlow({ customSiteKey: company.customSiteKey ?? null })) notFound()

  const flowAllowed = await canUseFeature(company.id, "flow")
  const shell = "mx-auto flex w-full max-w-2xl flex-col gap-6"
  if (!flowAllowed) {
    return (
      <div className={shell}>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Flow</h1>
        <FlowOffer
          plansHref={canAct ? withTenant("/admin/abonnement", tenant) : null}
          instagramNote={isSocialPublishingConfigured() ? null : COMING_SOON}
        />
      </div>
    )
  }

  const manager = canAct && !ctx.isSuperAdmin
  // Mise en route : une seule fois par entreprise, gérants seulement, jamais en assistance.
  const view = manager && (await flowSchemaReady()) && (await agentSchemaReady()) ? await loadLines(company.id).catch(() => null) : null
  if (view && !view.setupDone) {
    return (
      <div className={shell}>
        <FlowSetup
          autoNow={Object.values(view.lines).filter((l) => l.state === "auto" && !l.soon).map((l) => l.key)}
          instagramSoon={view.lines.instagram.soon}
          locked={Object.values(view.lines).filter((l) => l.locked).map((l) => l.key)}
        />
      </div>
    )
  }

  const now = new Date()
  const [proposals, earnings, done, paused] = canAct
    ? await Promise.all([
        // En assistance, aucune lecture des propositions : leur préparation retire les périmées.
        manager ? listProposals(company.id, now) : [],
        loadEarnings(company.id, company.timezone, now),
        loadDone(company.id, company.timezone, now),
        isPaused(company.id).catch(() => false),
      ])
    : [[], null, [], false]

  // Point après les prestations en attente (propriétaire).
  const checkins = isOwner && (await callsReady()) ? await listPendingCheckins(company.id) : []
  // Jamais pour un super-admin en assistance : afficher le point du jour le créerait (envois autorisés compris).
  const dailyView = manager
    ? await loadDailyView(company.id, { timezone: company.timezone, fallbackName: company.name ?? "", phone: company.phone })
    : null
  const debriefIds = checkins.length && dailyView ? await missingDebriefs(company.id, checkins.map((i) => i.id)) : []
  const d = getFlowDebriefPack()
  const debriefTexts = {
    title: d.title,
    durationLabel: d.durationLabel,
    issueLabel: d.issueLabel,
    durations: d.durations,
    noIssue: d.noIssue,
    issues: d.issues,
    notePlaceholder: d.notePlaceholder,
    save: d.save,
    noThanks: d.noThanks,
  }

  // Une seule idée utile quand rien n'attend.
  let idea: ReturnType<typeof buildFlowHome>["front"] = null
  let mark: { type: string; event: string } | null = null
  if (canAct && proposals.length === 0) {
    const reviewed = await loadReviewedNames(company.id)
    const data = await loadFlowPage(company.id, { timezone: company.timezone, fallbackName: company.name ?? "", reviewed })
    const account = isSocialPublishingConfigured() ? await getAccount(company.id) : null
    // L153 : ce qui a réellement rapporté à CE pro passe devant (les propositions sont classées de même).
    const earned = await loadResultCounts(company.id, now).catch(() => null)
    idea = buildFlowHome(
      {
        canAct,
        plan: data?.plan ?? [],
        proposal: null,
        checkinCount: 0,
        instagram: { connected: Boolean(account), lastPostAt: account ? await lastSocialPostAt(company.id) : undefined },
        now,
        memory: data ? data.profile?.actions : (await getFlowProfile(company.id))?.actions,
        modes: usableModes(await loadAutomationModes(company.id), Boolean(outreachDomain())),
        eventOf: (k) => (data ? frontEvent(k, data.context) : ""),
        timezone: company.timezone,
        yields: earned ? { followups: (earned.followupCents ?? 0) + (earned.gapCents ?? 0) } : undefined,
      },
      getFlowPlanPack(),
    ).front
    if (idea?.kind === "plan" && data && !ctx.isSuperAdmin) {
      mark = { type: proposalType(idea.action.key), event: frontEvent(idea.action.key, data.context) }
    }
  }

  // L141 — bilans : OWNER / ADMIN ; une lecture en échec masque la carte, pas la page.
  const bilans = canAct
    ? await Promise.all([
        loadBilans(company.id, { today: localToday(now, company.timezone).date, now }),
        listPriceChanges(company.id),
      ]).catch(() => {
        console.error("[flow] bilans_error", { companyId: company.id })
        return null
      })
    : null
  const dpack = getFlowDailyPack()

  return (
    <div className={shell}>
      <FlowTabs active="today" tenant={tenant} managers={canAct} />

      {paused ? (
        <p role="status" className="rounded-xl border border-border bg-card p-3 text-sm font-semibold text-foreground">
          Flow est en pause : rien n&apos;est envoyé ni publié.
        </p>
      ) : null}

      {earnings ? <EarningsBanner earnings={earnings} /> : null}

      <ProposalList proposals={proposals} />
      {/* En assistance les propositions ne sont pas lues : rien n'affirme que tout est à jour. */}
      {manager && proposals.length === 0 && checkins.length === 0 ? <UpToDate idea={idea} tenant={tenant} canSnooze={!ctx.isSuperAdmin} mark={mark} /> : null}

      {checkins.length > 0 ? (
        <section id="flow-points" aria-labelledby="flow-points-title" className="flex scroll-mt-20 flex-col gap-3">
          <h2 id="flow-points-title" className="text-lg font-semibold text-foreground">
            {getFlowPack().calls.checkin.title}
          </h2>
          <FlowCheckin
            items={checkins}
            photosHref={withTenant("/admin/parametres?tab=gallery", tenant)}
            debriefIds={debriefIds}
            debriefTexts={debriefTexts}
            tenant={tenant}
          />
        </section>
      ) : null}

      <DoneJournal lines={done} />

      {dailyView || bilans ? (
        <MoreBlock key={bilan ?? ""} open={bilan === "prix"}>
          {dailyView ? (
            dailyView.memory.enabled ? (
              <DailyBrief
                point={dailyView.point}
                nextAt={dailyView.nextAt}
                tenant={tenant}
                texts={{ openQuestion: dpack.openQuestion, quietLine: dpack.quietLine, calibrationIntro: dpack.calibrationIntro }}
              />
            ) : (
              <DailyActivate intro={dpack.calibrationIntro} defaultTime={dailyView.memory.briefTime} smsPossible={dailyView.smsPossible} hideLater />
            )
          ) : null}
          {bilans ? (
            <FlowBilans
              data={bilans[0]}
              changes={bilans[1].map((c) => ({ id: c.id, serviceName: c.serviceName, field: c.field }))}
              tenant={tenant}
              readOnly={ctx.isSuperAdmin}
              initialOpen={bilan === "prix" ? "prices" : null}
            />
          ) : null}
        </MoreBlock>
      ) : null}
    </div>
  )
}
