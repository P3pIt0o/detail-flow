import type { Metadata } from "next"
import Link from "next/link"
import { UserPlus } from "lucide-react"
import { requireCompanyMember } from "@/lib/admin"
import { getMergedClients } from "@/lib/admin/queries"
import { RELAUNCH_AFTER_DAYS } from "@/lib/admin/today"
import { loadLapsedClients } from "@/lib/admin/today-query"
import { withTenant } from "@/lib/tenant-link"
import { ClientsTable } from "@/components/admin/clients-table"
import { buttonVariants } from "@/components/ui/button"

export const metadata: Metadata = { title: "Clients" }
export const dynamic = "force-dynamic"

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string; relance?: string }>
}) {
  const { tenant: company } = await requireCompanyMember()
  const { tenant, relance } = await searchParams
  const lapsedOnly = relance === "1"
  const clients = lapsedOnly
    ? await loadLapsedClients(company.id, { timezone: company.timezone })
    : await getMergedClients(company.id)
  const newHref = tenant ? `/admin/clients/new?tenant=${tenant}` : "/admin/clients/new"

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Clients</h1>
          <p className="text-sm text-muted-foreground">
            Vos fiches clients et les clients issus des réservations, dédoublonnés.
          </p>
        </div>
        <Link href={newHref} className={buttonVariants()}>
          <UserPlus className="size-4" aria-hidden="true" />
          Ajouter un client
        </Link>
      </div>
      {lapsedOnly ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-4 py-3">
          <p className="text-sm text-foreground">
            Liste filtrée : clients à relancer, sans visite depuis plus de {RELAUNCH_AFTER_DAYS} jours et sans rendez-vous à
            venir.
          </p>
          <Link href={withTenant("/admin/clients", tenant ?? null)} className={buttonVariants({ variant: "outline" })}>
            Voir tous les clients
          </Link>
        </div>
      ) : null}
      <ClientsTable clients={clients} />
    </div>
  )
}
