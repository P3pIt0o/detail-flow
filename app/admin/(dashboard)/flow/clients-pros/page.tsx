import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { withTenant } from "@/lib/tenant-link"
import { loadAgentView } from "@/lib/flow/agent/view"
import { prospectCounts } from "@/lib/flow/prospects-store"
import { getFlowProfile } from "@/lib/flow/server"
import { PROSPECT_ERRORS } from "@/lib/flow/prospects"
import { lastWeekSentence, loadLastWeek, outreachToCopy } from "@/lib/flow/pros"
import { outreachDomain } from "@/lib/brand"
import { getFlowCompany } from "@/lib/flow/automation/store"
import { btnPrimary } from "@/components/admin/booking-hub/styles"
import { FlowTabs } from "@/components/flow/flow-tabs"
import { flowCardClass } from "@/components/flow/flow-ui"
import { ProsSteps } from "@/components/flow/pros-view"
import { WeekPlanCard } from "@/components/flow/week-plan"

export const metadata: Metadata = { title: "Clients pros" }
export const dynamic = "force-dynamic"

/**
 * L156 — Flow, onglet « Clients pros ». `companyId` : session uniquement ; droit `flow` côté serveur.
 * Objectif et étapes : OWNER / ADMIN. En assistance, l'affichage ne crée rien.
 */
export default async function FlowProsPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const ctx = await requireCompanyMember()
  const tenant = (await searchParams).tenant ?? null
  const company = ctx.tenant
  if (!showFlow({ customSiteKey: company.customSiteKey ?? null })) notFound()
  const canAct = ctx.isSuperAdmin || ctx.role === "OWNER" || ctx.role === "ADMIN"
  const shell = "mx-auto flex w-full max-w-2xl flex-col gap-6"
  const tabs = <FlowTabs active="pros" tenant={tenant} managers={canAct} />
  const message = (text: string) => (
    <div className={shell}>
      {tabs}
      <p className="text-base text-foreground">{text}</p>
    </div>
  )
  if (!(await canUseFeature(company.id, "flow"))) return message(PROSPECT_ERRORS.denied)
  if ((await getFlowProfile(company.id))?.permissions.prospecting === false) return message(PROSPECT_ERRORS.notAllowed)

  const now = new Date()
  const view = canAct ? await loadAgentView(company.id, company.timezone, now, ctx.isSuperAdmin) : null
  const [counts, lastWeek] = await Promise.all([
    prospectCounts(company.id, now).catch(() => null),
    view ? loadLastWeek(company.id, company.timezone, now) : null,
  ])
  const sentence = lastWeek ? lastWeekSentence(lastWeek) : null
  // Sans adresse d'envoi, l'étape 2 donne le message à copier (le vrai modèle, rempli avec l'entreprise).
  const pro = view && !outreachDomain() ? await getFlowCompany(company.id).catch(() => null) : null
  const copyMessage = pro ? outreachToCopy({ business: pro.name ?? "", city: pro.city ?? null }) : null

  return (
    <div className={shell}>
      {tabs}
      {view ? (
        <>
          {view.paused ? (
            <p role="status" className="rounded-xl border border-border bg-card p-3 text-sm font-semibold text-foreground">
              Flow est en pause : rien n&apos;est envoyé ni publié.
            </p>
          ) : null}
          <WeekPlanCard view={view} tenant={tenant} />
          <ProsSteps view={view} found={counts?.total ?? 0} tenant={tenant} copyMessage={copyMessage} />
          {sentence || view.review ? (
            <section aria-labelledby="flow-last-week" className="flex flex-col gap-2">
              <h2 id="flow-last-week" className="text-lg font-semibold text-foreground">
                {sentence ? "Bilan de la semaine dernière" : "Bilan de la semaine"}
              </h2>
              {sentence ? <p className={flowCardClass}>{sentence}</p> : null}
              {view.review ? <p className={flowCardClass}>{view.review}</p> : null}
            </section>
          ) : null}
        </>
      ) : (
        <Link href={withTenant("/admin/flow/prospects", tenant)} className={btnPrimary}>
          Trouver des prospects
        </Link>
      )}
    </div>
  )
}
