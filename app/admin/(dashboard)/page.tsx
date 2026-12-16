import { TodayScreen } from "@/components/admin/today/today-screen"
import { buildTodayModel, shouldShareReservation } from "@/lib/admin/today"
import { loadTodayData } from "@/lib/admin/today-query"
import { humanReservationUrl, humanSiteUrl } from "@/lib/admin/public-link"
import { firstNameOf } from "@/lib/admin/person-name"
import { withTenant } from "@/lib/tenant-link"
import { requireCompanyMember, getCompanyOwnerName, getCompanyMemberContext } from "@/lib/admin"
import { ALL_ROLES } from "@/lib/team/permissions"
import { redirect } from "next/navigation"
import { canUseFeature } from "@/lib/licensing/enforce"
import { resolveDashboardIntent } from "@/lib/onboarding/intent"
import type React from "react"
import { FlowToday } from "@/components/flow/flow-today"
import { outreachDomain } from "@/lib/brand"
import { buildWeekPlan, frontBlocked, frontEvent, frontKey, pickFront, proposalType, usableModes, withoutAutomated, withoutReviewed } from "@/lib/flow/plan"
import { loadAutomationModes } from "@/lib/flow/agent/view"
import { loadMission } from "@/lib/flow/agent/results"
import { loadReviewedNames, loadWeekDoneCounts } from "@/lib/flow/home-store"
import { buildWeekDone } from "@/lib/flow/week-done"
import { contextFromRaw, profileFromRaw } from "@/lib/flow/query"
import { getFlowPack } from "@/lib/flow/packs"
import { defaultProfile } from "@/lib/flow/types"
import { flowSchemaReady, getFlowSettings, ownerSmsReady } from "@/lib/flow/calls-store"
import { flowInviteVisible } from "@/lib/flow/calls"
import { getVoiceProvider } from "@/lib/flow/voice"
import { SpiritDashboardHome } from "./spirit-dashboard-home"
import { loadDayBrief, PRODUCTS_FEATURE } from "@/lib/flow/store"
import { DayBrief } from "@/components/admin/flow/day-brief"
import { getFlowBrief } from "@/lib/flow/automation/run"
import { AutomationBrief } from "@/components/flow/automation-brief"
import { getCoachCard } from "@/lib/coach/send"
import { CoachCard } from "@/components/admin/today/coach-card"
import { briefHasContent, FLOW_INTRO_KEY } from "@/lib/flow/home"
import { TourMap, TravelFees } from "@/components/admin/today/tour-map"
import { ShareTour } from "@/components/admin/today/share-tour"
import { planTour, shareText, shouldShowTour, tourStops, travelFeesLabel } from "@/lib/admin/day-tour"
import { listDueReminders, prospectionSchemaReady } from "@/lib/prospection/store"
import { RemindersCard } from "@/components/admin/prospection/reminders-card"
import { beforePhotosFor } from "@/lib/visits/store"
import { loadDailyView } from "@/lib/flow/daily/service"
import { getFlowDailyPack, getFlowTipsPack } from "@/lib/flow/packs"
import { loadWeekTip } from "@/lib/flow/tips/service"
import { TipOfWeek } from "@/components/flow/tip-of-week"
import { DailyBrief } from "@/components/flow/daily-brief"
import { DailyActivate } from "@/components/flow/daily-activate"

export const dynamic = "force-dynamic"

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string; start?: string }>
}) {
  const { tenant, start } = await searchParams

  // L93 : le Collaborateur n'a pas l'accueil entreprise (chiffres, Flow) : il arrive sur l'agenda.
  // Sans appartenance (null) on laisse la garde ci-dessous trancher ; les gérants ne sont pas redirigés.
  const early = await getCompanyMemberContext(ALL_ROLES)
  if (early?.role === "EMPLOYEE" && !early.isSuperAdmin) redirect(withTenant("/admin/calendrier", tenant ?? null))

  // Contexte résolu CÔTÉ SERVEUR (jamais depuis le client). Sert à la fois à
  // l'isolation tenant et à l'évaluation des droits via le moteur central.
  // NB: `tenant` (ci-dessus) = slug d'URL ; `company` = entité résolue serveur.
  const { tenant: company, user, isSuperAdmin } = await requireCompanyMember()
  const companyId = company.id

  // Prénom pour l'accueil « Bonjour … ». Un super-admin en assistance voit le
  // prénom du PROPRIÉTAIRE du tenant consulté, jamais le sien. On n'invente
  // jamais un prénom (email ou vide → accueil neutre).
  const greetingSourceName = isSuperAdmin ? await getCompanyOwnerName(companyId) : user.name
  const firstName = firstNameOf(greetingSourceName)

  // Spirit ACS (site sur mesure, sans réservation) garde son écran, strictement
  // gaté par `customSiteKey`.
  const isSpirit = company.customSiteKey === "spirit-acs"
  if (isSpirit) {
    return <SpiritDashboardHome company={company} firstName={firstName} tenant={tenant ?? null} />
  }

  // Droits (moteur central) : les chiffres ne sont calculés qu'avec
  // `business_stats`, les prospects qu'avec `leads_crm`.
  const [canStats, canLeads, canProducts, canFlow] = await Promise.all([
    canUseFeature(companyId, "business_stats"),
    canUseFeature(companyId, "leads_crm"),
    canUseFeature(companyId, PRODUCTS_FEATURE),
    canUseFeature(companyId, "flow"),
  ])

  // UNE seule requête groupée pour tout l'écran, filtrée par `companyId`.
  const data = await loadTodayData(companyId, { timezone: company.timezone, canStats, canLeads, canFlow })
  // L131 : point du jour Flow (tournée, produits). Ne lève jamais.
  const brief = await loadDayBrief(companyId, { day: data.today, companyCreatedAt: company.createdAt ?? null, canProducts })

  const intent = resolveDashboardIntent({
    persisted: company.onboardingIntent,
    customSiteKey: company.customSiteKey,
    transport: start ?? null,
  })
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN
  const reservationUrl = humanReservationUrl(company.slug, rootDomain)
  const pageUrl = humanSiteUrl(company.slug, rootDomain)
  const href = (path: string) => withTenant(path, tenant ?? null)

  const model = buildTodayModel(data, {
    href,
    intent,
    customSiteKey: company.customSiteKey,
    distributionMode: company.bookingDistributionMode,
    siteTextComplete: Boolean(company.heroTitle?.trim() || company.heroSubtitle?.trim()),
    paymentsEnabled: company.paymentsEnabled,
    siteUrl: pageUrl,
    // Page non publiée, « réservation seule », widget ou site sur mesure : le lien de réservation.
    shareUrl: shouldShareReservation({ publishedPage: data.publishedPage, intent, distributionMode: company.bookingDistributionMode, customSiteKey: company.customSiteKey }) ? reservationUrl : pageUrl,
  })

  // L130 — bloc Flow (météo, relances, offre de saison). Masqué sans la migration.
  // Réservé au gérant : les actions refusent un employé, on ne lui montre pas de boutons morts.
  // (rôle relu à part : la ligne de contexte ci-dessus est verrouillée par tests/l77-corrections.test.ts)
  const { role } = await requireCompanyMember()
  const flowBrief = role !== "EMPLOYEE" || isSuperAdmin ? await getFlowBrief(companyId) : null
  // L132 : bloc vide (seulement son lien de réglages) → non rendu.
  const automationBrief = briefHasContent(flowBrief) ? <AutomationBrief brief={flowBrief} settingsHref={href("/admin/flow/reglages")} /> : null

  // L128 : encart / lien Flow, propriétaire seulement ; sans migration ou en erreur : rien.
  const flow = await (async () => {
    const member = await getCompanyMemberContext()
    if (member?.role !== "OWNER" || member.tenant.id !== companyId || !(await flowSchemaReady())) return null
    const s = await getFlowSettings(companyId)
    const voice = getVoiceProvider() != null
    return {
      invite: await flowInviteVisible({ ...s, phone: company.phone, voice, smsReady: () => ownerSmsReady(companyId) }),
      callTime: s.callTime,
      voice,
      href: href("/admin/flow"),
    }
  })().catch(() => null)

  // L110 — conseil du jour (masqué sans migration ; Spirit est déjà sorti plus haut).
  // Un super-admin en consultation le voit sans rien enregistrer.
  const coach = await getCoachCard({
    companyId,
    userId: user.id,
    role,
    timezone: company.timezone,
    customSiteKey: company.customSiteKey,
    href,
  })

  // L129 : point du jour (OWNER / ADMIN, droit `flow`, migration appliquée ; sinon rien).
  // Jamais pour un super-admin en assistance : afficher le point le créerait (envois autorisés compris).
  const dailyView =
    canFlow && !isSuperAdmin && (role === "OWNER" || role === "ADMIN")
      ? await loadDailyView(companyId, { timezone: company.timezone, fallbackName: company.name ?? "", phone: company.phone })
      : null
  // L155 : « Astuce de la semaine » (OWNER / ADMIN, droit `flow`, jamais pour un super-admin en assistance).
  const tipCard = await (async () => {
    const tp = getFlowTipsPack()
    if (!tp || !canFlow || isSpirit || isSuperAdmin || (role !== "OWNER" && role !== "ADMIN")) return null
    const tip = await loadWeekTip(companyId, tp, company.timezone)
    return tip ? <TipOfWeek title={tip.titre} text={tip.texte} texts={tp.texts} href={href("/admin/flow/bonnes-pratiques")} /> : null
  })().catch(() => null)
  const dpack = getFlowDailyPack()
  const daily = dailyView ? (
    dailyView.memory.enabled ? (
      <DailyBrief
        compact
        point={dailyView.point}
        nextAt={dailyView.nextAt}
        tenant={tenant ?? null}
        texts={{ openQuestion: dpack.openQuestion, quietLine: dpack.quietLine, calibrationIntro: dpack.calibrationIntro }}
      />
    ) : (
      <DailyActivate intro={dpack.calibrationIntro} defaultTime={dailyView.memory.briefTime} smsPossible={dailyView.smsPossible} />
    )
  ) : null

  // L125 : bloc Flow (règles, aucune IA), à partir des données de la même requête.
  let flowPlan: React.ReactNode = null
  if (canFlow && data.flow) {
    const profile = profileFromRaw(data.flow)
    const context = contextFromRaw(
      data.flow,
      {
        businessName: data.settings.businessName,
        city: data.settings.workshopCity || null,
        serviceCount: data.serviceCount,
        openDayCount: data.openDayCount,
        unpaidCount: data.unpaid.count,
        paymentsReady: Boolean(company.paymentsEnabled && company.stripeChargesEnabled && company.stripeAccountId),
      },
      data.today,
      company.name ?? "",
    )
    // L151 : modes (« Automatique » / « Arrêté » jamais proposés), avis seulement aux clients sans demande,
    // une seule proposition en tête, un type au plus une fois par semaine.
    const now = new Date()
    const manager = !isSuperAdmin && (role === "OWNER" || role === "ADMIN")
    const [rawModes, reviewed, weekCounts] = await Promise.all([
      loadAutomationModes(companyId),
      loadReviewedNames(companyId),
      manager ? loadWeekDoneCounts(companyId, now) : null,
    ])
    const modes = usableModes(rawModes, Boolean(outreachDomain()))
    const ruled = withoutReviewed(context, reviewed)
    const plan = withoutAutomated(buildWeekPlan(profile ?? defaultProfile(), ruled, getFlowPack(), now), modes)
    const memory = profile?.actions ?? {}
    const { front, rest } = pickFront(plan, memory, now, (k) => frontEvent(k, ruled), company.timezone ?? undefined)
    const hp = getFlowPack().home
    const mission = front || !manager ? null : await loadMission(companyId, modes?.prospecting ?? "ask", null)
    flowPlan = (
      <>
        {daily}
        <FlowToday
          profile={profile}
          next={front}
          count={plan.length}
          // « Pas maintenant » promeut la suivante : seulement une proposition non bloquée cette semaine.
          then={rest.filter((a) => !frontBlocked(memory, a.key, frontEvent(a.key, ruled), now, company.timezone ?? undefined)).slice(0, 3)}
          weekDone={buildWeekDone(weekCounts, hp.weekDone)}
          whyToday={front && !memory[frontKey(proposalType(front.key))] ? hp.whyNew : null}
          mark={front && manager ? { type: proposalType(front.key), event: frontEvent(front.key, ruled) } : null}
          nothingNew={front ? null : { line: hp.nothingNew, mission: mission?.next ?? null }}
          tenant={tenant ?? null}
          // Jamais d'ouverture automatique pour un super-admin en assistance, ni avant la
          // présentation de Flow (L136).
          autoOpen={!isSuperAdmin && Boolean(profile?.actions[FLOW_INTRO_KEY])}
        />
      </>
    )
  }

  // L105 : tournée du jour, seulement pour les detailers qui se déplacent et avec au moins
  // un rendez-vous à domicile déjà géolocalisé (aucun géocodage ici). Ne lève jamais.
  const dayTour = await (async () => {
    const stops = tourStops(
      data.todayBookings
        .filter((b) => !b.isDemo)
        .map((b) => ({
          id: b.id,
          time: b.startTime,
          customerName: b.customerName,
          vehicle: vehicleOf(b.items),
          address: b.address,
          lat: b.lat ?? null,
          lng: b.lng ?? null,
          atWorkshop: b.locationType ? b.locationType === "workshop" : !data.settings.mobileEnabled,
        })),
    )
    if (!shouldShowTour(data.settings.mobileEnabled, stops)) return null
    const { baseLat, baseLng } = data.settings
    const origin = baseLat != null && baseLng != null && Number.isFinite(baseLat) && Number.isFinite(baseLng) ? { lat: baseLat, lng: baseLng } : null
    const [plan, photos] = await Promise.all([planTour({ origin, stops }), beforePhotosFor(companyId, stops.map((s) => s.id))])
    const number = new Map(stops.map((s, i) => [s.id, i + 1]))
    const travelHref = href("/admin/parametres?tab=travel")
    const orderNote =
      stops.length < 2
        ? null
        : plan.differsFromSchedule
          ? `Ordre proposé : ${plan.orderIds.map((id) => number.get(id)).join(" puis ")}${
              plan.savedKm >= 1 ? ` (environ ${plan.savedKm} km de moins)` : ""
            }. Vos horaires ne changent pas.`
          : "L'ordre de vos horaires est déjà le plus court."
    return {
      route: { km: plan.km, minutes: plan.minutes, approximate: plan.approximate },
      fees: (
        <TravelFees
          label={travelFeesLabel({ pricePerKmCents: data.settings.pricePerKmCents ?? 0, freeDistanceKm: data.settings.freeDistanceKm ?? 0 })}
          href={travelHref}
        />
      ),
      share: (
        <ShareTour
          text={shareText({ dateLabel: model.dateLabel, stops, withAddresses: false })}
          fullText={shareText({ dateLabel: model.dateLabel, stops, withAddresses: true })}
        />
      ),
      map: (
          <TourMap
            origin={origin}
            stops={stops.map((s) => ({
              id: s.id,
              n: number.get(s.id) ?? 0,
              initial: (firstNameOf(s.customerName) ?? "?").charAt(0).toUpperCase(),
              photoUrl: photos.has(s.id) ? `/api/admin/visit-photo/media?p=${encodeURIComponent(photos.get(s.id) as string)}` : null,
              lat: s.lat,
              lng: s.lng,
              time: s.time,
            }))}
            orderNote={orderNote}
            originHref={origin ? null : travelHref}
          />
      ),
    }
  })().catch((err) => {
    console.error("[today] tournée ignorée", err)
    return null
  })

  // L121 : rappels de prospection du jour (gérant, droit pro_prospecting). Ne lève jamais.
  const reminders = await (async () => {
    if (role === "EMPLOYEE" && !isSuperAdmin) return null
    if (!(await canUseFeature(companyId, "pro_prospecting")) || !(await prospectionSchemaReady())) return null
    const r = await listDueReminders(companyId, data.today)
    return r.items.length > 0 ? r : null
  })().catch(() => null)

  return (
    <TodayScreen
      model={model}
      firstName={firstName}
      tenant={tenant ?? null}
      statsHref={href("/admin/analyse")}
      flow={flow}
      dayBrief={
        <>
          <DayBrief brief={brief} productsHref={href("/admin/produits")} />
          {reminders ? (
            <RemindersCard
              items={reminders.items}
              total={reminders.total}
              hrefFor={(id) => href(`/admin/clients/prospects/${id}`)}
              listHref={href("/admin/clients/prospects")}
            />
          ) : null}
        </>
      }
      automationBrief={automationBrief}
      coachCard={coach ? <CoachCard view={coach} /> : null}
      flowPlan={flowPlan}
      tipCard={tipCard}
      route={dayTour?.route ?? null}
      tourMap={dayTour?.map ?? null}
      tourShare={dayTour?.share ?? null}
      tourFees={dayTour?.fees ?? null}
    />
  )
}

/** Véhicule affiché dans le partage : marque et modèle, sinon gabarit. */
function vehicleOf(items: { brand: string | null; model: string | null; type: string | null }[]): string | null {
  const names = items.map((i) => [i.brand, i.model].filter(Boolean).join(" ").trim() || i.type || "").filter(Boolean)
  return Array.from(new Set(names)).join(", ") || null
}
