import { TodayScreen } from "@/components/admin/today/today-screen"
import { buildTodayModel, shouldShareReservation } from "@/lib/admin/today"
import { loadTodayData } from "@/lib/admin/today-query"
import { humanReservationUrl, humanSiteUrl } from "@/lib/admin/public-link"
import { firstNameOf } from "@/lib/admin/person-name"
import { withTenant } from "@/lib/tenant-link"
import { requireCompanyMember, getCompanyOwnerName, getCompanyMemberContext } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { resolveDashboardIntent } from "@/lib/onboarding/intent"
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

export const dynamic = "force-dynamic"

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string; start?: string }>
}) {
  const { tenant, start } = await searchParams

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
  const [canStats, canLeads, canProducts] = await Promise.all([
    canUseFeature(companyId, "business_stats"),
    canUseFeature(companyId, "leads_crm"),
    canUseFeature(companyId, PRODUCTS_FEATURE),
  ])

  // UNE seule requête groupée pour tout l'écran, filtrée par `companyId`.
  const data = await loadTodayData(companyId, { timezone: company.timezone, canStats, canLeads })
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
  const automationBrief = flowBrief ? <AutomationBrief brief={flowBrief} settingsHref={href("/admin/flow/automatisations")} /> : null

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

  return (
    <TodayScreen
      model={model}
      firstName={firstName}
      tenant={tenant ?? null}
      statsHref={href("/admin/analyse")}
      flow={flow}
      dayBrief={<DayBrief brief={brief} productsHref={href("/admin/produits")} />}
      automationBrief={automationBrief}
      coachCard={coach ? <CoachCard view={coach} /> : null}
    />
  )
}
