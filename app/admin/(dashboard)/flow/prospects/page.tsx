import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { todayInTimezone } from "@/lib/admin/queries"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getFlowProspectsPack } from "@/lib/flow/pack"
import { getFlowProfile } from "@/lib/flow/server"
import { firstNameOf, prospectView, rankCategories } from "@/lib/flow/angles"
import { PROSPECT_ERRORS, placesMaxPerDay } from "@/lib/flow/prospects"
import { listFlowProspects, loadProspectSetup, prospectsReady, remainingSearches } from "@/lib/flow/prospects-store"
import { FlowBadge } from "@/components/flow/flow-ui"
import { FlowTabs } from "@/components/flow/flow-tabs"
import { ProspectsFinder } from "@/components/flow/prospects-finder"

export const metadata: Metadata = { title: "Trouver des prospects" }
export const dynamic = "force-dynamic"

/**
 * L126 — Flow trouve les prospects pros. companyId depuis la session uniquement
 * (requireCompanyMember) ; droit `flow` vérifié côté serveur ; la clé Google
 * reste côté serveur (seul un booléen « activée » est utilisé ici).
 */
export default async function FlowProspectsPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const ctx = await requireCompanyMember()
  const { tenant } = await searchParams
  const company = ctx.tenant
  if (!showFlow({ customSiteKey: company.customSiteKey ?? null })) notFound()

  const message = (text: string) => (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-2">
      <FlowBadge />
      <h1 className="text-2xl font-bold tracking-tight text-foreground">Trouver des prospects</h1>
      <p className="text-base text-foreground">{text}</p>
    </div>
  )
  if (!(await canUseFeature(company.id, "flow"))) return message(PROSPECT_ERRORS.denied)
  if ((await getFlowProfile(company.id))?.permissions.prospecting === false) return message(PROSPECT_ERRORS.notAllowed)
  if (!(await prospectsReady())) return message(PROSPECT_ERRORS.notReady)

  const now = new Date()
  const texts = getFlowProspectsPack()
  const maxPerDay = placesMaxPerDay()
  const [setup, list] = await Promise.all([
    loadProspectSetup(company.id, company.name ?? ""),
    listFlowProspects(company.id, now),
  ])
  // Lecture du quota en échec : on laisse chercher, la réservation atomique garde le dernier mot.
  const remaining = (await remainingSearches(company.id, todayInTimezone(company.timezone, now), maxPerDay)) ?? maxPerDay
  const enabled = Boolean(process.env.GOOGLE_MAPS_API_KEY?.trim()) && maxPerDay > 0
  const disabledReason = !enabled
    ? { text: PROSPECT_ERRORS.disabled }
    : !setup.center
      ? { text: PROSPECT_ERRORS.noAddress, needsAddress: true }
      : null

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 lg:max-w-4xl">
      <FlowTabs active="pros" tenant={tenant ?? null} managers={ctx.isSuperAdmin || ctx.role === "OWNER" || ctx.role === "ADMIN"} />
      <ProspectsFinder
        categories={rankCategories(texts, setup.catalog, setup.mobile).map(({ category }) => ({
          id: category.id,
          label: category.label,
          hint: category.hint,
        }))}
        address={setup.address}
        remaining={remaining}
        quotaText={PROSPECT_ERRORS.quota(maxPerDay)}
        disabledReason={disabledReason}
        prospects={list.map((p) => prospectView(p, texts, { ...setup, firstName: firstNameOf(ctx.user?.name) }))}
        tenant={tenant ?? null}
      />
    </div>
  )
}
