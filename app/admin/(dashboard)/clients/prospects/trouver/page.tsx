import type { Metadata } from "next"
import Link from "next/link"
import { ChevronLeft } from "lucide-react"
import { withTenant } from "@/lib/tenant-link"
import { requireProspectionPage } from "@/lib/prospection/page-access"
import { SearchPanel } from "@/components/admin/prospection/search-panel"

export const metadata: Metadata = { title: "Trouver des pros près de chez moi" }
export const dynamic = "force-dynamic"

export default async function FindProsPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { ready } = await requireProspectionPage()
  const { tenant } = await searchParams
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link href={withTenant("/admin/clients/prospects", tenant ?? null)} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
        <ChevronLeft className="size-4" aria-hidden="true" />
        Prospects pros
      </Link>
      <h1 className="text-2xl font-semibold text-foreground">Trouver des pros près de chez moi</h1>
      {ready ? <SearchPanel /> : <p className="text-sm text-muted-foreground">La prospection pro est indisponible pour le moment.</p>}
    </div>
  )
}
