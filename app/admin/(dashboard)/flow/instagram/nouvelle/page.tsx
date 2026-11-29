import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { getMetaConfig } from "@/lib/flow/social/config"
import { nextEveningSlot, slotLabel } from "@/lib/flow/social/schedule"
import { suggestCaption } from "@/lib/flow/social/service"
import { getAccount, getCompletedVisit } from "@/lib/flow/social/store"
import { withTenant } from "@/lib/tenant-link"
import { NewPostWizard } from "@/components/flow/social/new-post-wizard"

export const metadata: Metadata = { title: "Nouvelle publication" }
export const dynamic = "force-dynamic"
/** « Publier maintenant » : publication bornée à 30 s avant report (+ 20 s max pour l'appel final). */
export const maxDuration = 60

/**
 * L127 — « Nouvelle publication ». OWNER/ADMIN. La visite (?visite=) est revérifiée comme
 * appartenant à l'entreprise et terminée ; sinon la publication part sans visite liée.
 */
export default async function NewSocialPostPage({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string; visite?: string }>
}) {
  const ctx = await requireCompanyMember(["OWNER", "ADMIN"])
  const companyId = ctx.tenant.id
  const { tenant, visite } = await searchParams
  const backHref = withTenant("/admin/flow/instagram", tenant ?? null)
  const account = getMetaConfig() ? await getAccount(companyId) : null
  if (!account) redirect(backHref)

  const visit = visite ? await getCompletedVisit(companyId, Number(visite)) : null
  const now = new Date()
  const tz = ctx.tenant.timezone

  return (
    <NewPostWizard
      companyId={companyId}
      suggestedCaption={suggestCaption({ serviceName: visit?.serviceName ?? null, city: ctx.tenant.city })}
      eveningLabel={slotLabel(nextEveningSlot(now, tz), now, tz)}
      autoPublish={account.autoPublish}
      bookingId={visit?.id ?? null}
      backHref={backHref}
    />
  )
}
