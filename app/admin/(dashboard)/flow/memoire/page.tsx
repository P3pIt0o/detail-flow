import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { showFlow } from "@/lib/admin/nav"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getFlowProfile } from "@/lib/flow/server"
import { getMemory, profileLine } from "@/lib/flow/memory/store"
import { getFlowDailyPack } from "@/lib/flow/packs"
import { MemoryView } from "@/components/flow/memory-view"

export const metadata: Metadata = { title: "Ce que Flow sait de moi" }
export const dynamic = "force-dynamic"

/**
 * L129 — « Ce que Flow sait de moi ». Réservé OWNER / ADMIN (D11) ; companyId depuis
 * la session uniquement ; droit `flow` vérifié côté serveur. Sans migration : 404.
 */
export default async function FlowMemoryPage() {
  const { tenant } = await requireCompanyMember(["OWNER", "ADMIN"])
  if (!showFlow({ customSiteKey: tenant.customSiteKey ?? null })) notFound()
  if (!(await canUseFeature(tenant.id, "flow"))) notFound()
  const memory = await getMemory(tenant.id)
  if (!memory) notFound()
  const profile = await getFlowProfile(tenant.id).catch(() => null)
  const pack = getFlowDailyPack()
  const label = (k: string) => (pack.topics as Record<string, { label: string }>)[k]?.label ?? k
  return (
    <MemoryView
      profile={profileLine(profile)}
      rules={memory.rules.map((r) => ({ id: r.id, text: r.text }))}
      never={Object.entries(memory.topics)
        .filter(([, t]) => t.state === "never")
        .map(([key]) => ({ key, label: label(key) }))}
      worked={memory.outcomes.map((o) => o.text)}
      notes={memory.notes}
    />
  )
}
