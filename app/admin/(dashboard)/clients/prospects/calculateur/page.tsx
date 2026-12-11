import type { Metadata } from "next"
import Link from "next/link"
import { ChevronLeft } from "lucide-react"
import { withTenant } from "@/lib/tenant-link"
import { requireProspectionPage } from "@/lib/prospection/page-access"
import { listKitServices } from "@/lib/prospection/store"
import { OFFRE_PRO } from "@/lib/prospection/conseils"
import { FleetCalculator } from "@/components/admin/prospection/fleet-calculator"
import { TipCard } from "@/components/admin/prospection/tip-card"

export const metadata: Metadata = { title: "Prix pour une flotte" }
export const dynamic = "force-dynamic"

export default async function FleetPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { companyId } = await requireProspectionPage()
  const { tenant } = await searchParams
  const services = (await listKitServices(companyId)).map((s) => ({ id: s.id, name: s.name, priceCents: s.priceCents }))
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link href={withTenant("/admin/clients/prospects", tenant ?? null)} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
        <ChevronLeft className="size-4" aria-hidden="true" />
        Prospects pros
      </Link>
      <h1 className="text-2xl font-semibold text-foreground">Prix pour une flotte</h1>
      <FleetCalculator services={services} />
      <TipCard text={OFFRE_PRO[2]} />
      <TipCard text={OFFRE_PRO[3]} />
    </div>
  )
}
