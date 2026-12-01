import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getFlowGuide } from "@/lib/flow/packs"
import { GuideView } from "@/components/flow/guide-view"

export const metadata: Metadata = { title: "Le guide du detailer" }
export const dynamic = "force-dynamic"

/** L143 — « Le guide du detailer » (pack métier, aucune donnée du tenant). Même accès que « Bonnes pratiques » : OWNER / ADMIN. */
export default async function FlowGuidePage({ searchParams }: { searchParams: Promise<{ tenant?: string; q?: string; type?: string }> }) {
  const { tenant: company } = await requireCompanyMember(["OWNER", "ADMIN"])
  if (!showFlow({ customSiteKey: company.customSiteKey ?? null })) notFound()
  if (!(await canUseFeature(company.id, "flow"))) notFound()
  const { tenant, q, type } = await searchParams
  return (
    <GuideView
      guide={getFlowGuide()}
      q={typeof q === "string" ? q.slice(0, 80) : ""}
      type={typeof type === "string" ? type : ""}
      tenant={tenant ?? null}
    />
  )
}
