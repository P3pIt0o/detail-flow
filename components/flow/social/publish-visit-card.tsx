import "server-only"
import Link from "next/link"
import { isSocialPublishingConfigured } from "@/lib/flow/social/config"
import { getFlowSocialPack } from "@/lib/flow/social/pack"
import { getAccount, getCompletedVisit } from "@/lib/flow/social/store"
import { withTenant } from "@/lib/tenant-link"

/**
 * L127 — « Publier sur Instagram » à la fin d'une visite (fiche du rendez-vous, facture).
 * Visible seulement : clés configurées, rôle OWNER/ADMIN, visite TERMINÉE de cette entreprise
 * et Instagram connecté. `companyId` est fourni par la page depuis requireCompanyMember().
 */
export async function PublishVisitCard({
  companyId,
  bookingId,
  canPublish,
  tenant,
}: {
  companyId: number
  bookingId: number | null | undefined
  canPublish: boolean
  tenant: string | null
}) {
  if (!canPublish || !bookingId || !isSocialPublishingConfigured()) return null
  try {
    const [account, visit] = await Promise.all([getAccount(companyId), getCompletedVisit(companyId, bookingId)])
    if (!account || !visit) return null
  } catch {
    return null
  }
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <b className="text-foreground">{getFlowSocialPack().visitCard.title}</b>
      <Link
        href={withTenant(`/admin/flow/instagram/nouvelle?visite=${bookingId}`, tenant)}
        className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground"
      >
        Publier sur Instagram
      </Link>
    </section>
  )
}
