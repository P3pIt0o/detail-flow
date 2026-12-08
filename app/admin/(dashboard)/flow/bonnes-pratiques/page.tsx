import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getFlowGuide, getFlowPractices, getFlowTipsPack } from "@/lib/flow/packs"
import { keptTips } from "@/lib/flow/tips/service"
import { PracticesView } from "@/components/flow/practices-view"

export const metadata: Metadata = { title: "Bonnes pratiques" }
export const dynamic = "force-dynamic"

/** L129 — « Bonnes pratiques » (pack métier). L155 : recherche tolérante et « Mes astuces gardées » (état de l'entreprise de la session). Réservé OWNER / ADMIN (D11). */
export default async function FlowPracticesPage({ searchParams }: { searchParams: Promise<{ tenant?: string; theme?: string; q?: string }> }) {
  const { tenant: company } = await requireCompanyMember(["OWNER", "ADMIN"])
  if (!showFlow({ customSiteKey: company.customSiteKey ?? null })) notFound()
  if (!(await canUseFeature(company.id, "flow"))) notFound()
  const { tenant, theme, q } = await searchParams
  const tipsPack = getFlowTipsPack()
  const kept = tipsPack ? await keptTips(company.id, tipsPack) : []
  return (
    <PracticesView
      data={getFlowPractices()}
      theme={typeof theme === "string" ? theme : ""}
      tenant={tenant ?? null}
      guide={getFlowGuide()}
      q={typeof q === "string" ? q.slice(0, 80) : ""}
      tips={tipsPack ? { texts: tipsPack.texts, kept } : null}
    />
  )
}
