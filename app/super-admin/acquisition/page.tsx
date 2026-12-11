import { requireSuperAdmin } from "@/lib/admin"
import { loadTenantFacts } from "@/lib/super-admin/acquisition-queries"
import { AcquisitionDashboard } from "@/components/super-admin/acquisition-dashboard"

export const metadata = { title: "Acquisition — Super-admin", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

export default async function AcquisitionPage() {
  await requireSuperAdmin() // défense en profondeur (le layout le fait aussi) : sinon 404
  const tenants = await loadTenantFacts()
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Acquisition</h1>
        <p className="text-sm text-muted-foreground">12 dernières semaines<span className="hidden sm:inline"> — lecture seule, visible uniquement par vous.</span></p>
      </div>
      <AcquisitionDashboard tenants={tenants} now={new Date()} />
    </div>
  )
}
