import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { getMetaConfig } from "@/lib/flow/social/config"
import { getFlowSocialPack } from "@/lib/flow/social/pack"
import { safeBrandColor, textOn } from "@/lib/flow/social/render"
import { nextEveningSlot, slotLabel } from "@/lib/flow/social/schedule"
import { suggestPost } from "@/lib/flow/social/service"
import { getAccount, getVisitPostDetails } from "@/lib/flow/social/store"
import { withTenant } from "@/lib/tenant-link"
import { NewPostWizard } from "@/components/flow/social/new-post-wizard"

export const metadata: Metadata = { title: "Nouvelle publication" }
export const dynamic = "force-dynamic"
/** « Publier maintenant » : publication bornée à 30 s avant report (+ 20 s max pour l'appel final). */
export const maxDuration = 60

/**
 * L127 — « Nouvelle publication ». OWNER/ADMIN. La visite (?visite=) est revérifiée comme
 * appartenant à l'entreprise et terminée ; sinon la publication part sans visite liée.
 * L134 — légende et format proposés par la bibliothèque du pack (rotation propre à l'entreprise).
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

  const visit = visite ? await getVisitPostDetails(companyId, Number(visite)) : null
  const suggestion = await suggestPost(companyId, { visit, city: ctx.tenant.city })
  const { visuals } = getFlowSocialPack()
  const now = new Date()
  const tz = ctx.tenant.timezone
  // Même couleur d'étiquette que l'image générée par le serveur (sinon pastille sombre).
  const brand = safeBrandColor(ctx.tenant.brandPrimary)

  return (
    <NewPostWizard
      companyId={companyId}
      suggestedCaption={suggestion.caption}
      defaultLayout={suggestion.layout}
      texts={{
        before: visuals.before,
        after: visuals.after,
        swipeHint: visuals.swipeHint,
        reminder: visuals.reminder,
        sideBySide: visuals.layouts.sideBySide,
        swipe: visuals.layouts.swipe,
      }}
      labelColors={brand ? { background: brand, color: textOn(brand) } : null}
      eveningLabel={slotLabel(nextEveningSlot(now, tz), now, tz)}
      autoPublish={account.autoPublish}
      bookingId={visit?.id ?? null}
      backHref={backHref}
    />
  )
}
