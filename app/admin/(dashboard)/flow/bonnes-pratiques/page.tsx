import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getFlowGuide, getFlowPractices } from "@/lib/flow/packs"
import { PracticesView } from "@/components/flow/practices-view"

export const metadata: Metadata = { title: "Bonnes pratiques" }
export const dynamic = "force-dynamic"

/** L129 — « Bonnes pratiques » (pack métier, aucune donnée du tenant). Réservé OWNER / ADMIN (D11). */
export default async function FlowPracticesPage({ searchParams }: { searchParams: Promise<{ tenant?: string; theme?: string }> }) {
  const { tenant: company } = await requireCompanyMember(["OWNER", "ADMIN"])
  if (!showFlow({ customSiteKey: company.customSiteKey ?? null })) notFound()
  if (!(await canUseFeature(company.id, "flow"))) notFound()
  const { tenant, theme } = await searchParams
  return <PracticesView data={getFlowPractices()} theme={typeof theme === "string" ? theme : ""} tenant={tenant ?? null} guide={getFlowGuide()} />
}
