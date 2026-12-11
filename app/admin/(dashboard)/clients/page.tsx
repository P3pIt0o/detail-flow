import type { Metadata } from "next"
import Link from "next/link"
import { UserPlus } from "lucide-react"
import { requireCompanyMember } from "@/lib/admin"
import { getMergedClients } from "@/lib/admin/queries"
import { RELAUNCH_AFTER_DAYS } from "@/lib/admin/today"
import { loadLapsedClients } from "@/lib/admin/today-query"
import { withTenant } from "@/lib/tenant-link"
import { ClientsTabs } from "@/components/admin/prospection/clients-tabs"
import { prospectsTabVisible } from "@/lib/prospection/page-access"
import { ClientsTable } from "@/components/admin/clients-table"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Clients" }
export const dynamic = "force-dynamic"

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string; relance?: string }>
}) {
  const { tenant: company, role, isSuperAdmin } = await requireCompanyMember()
  const { tenant, relance } = await searchParams
  const showProspects = await prospectsTabVisible(company.id, role, isSuperAdmin)
  const lapsedOnly = relance === "1"
  const clients = lapsedOnly
    ? await loadLapsedClients(company.id, { timezone: company.timezone })
    : await getMergedClients(company.id)
  const newHref = tenant ? `/admin/clients/new?tenant=${tenant}` : "/admin/clients/new"

  return (
    <div className="space-y-6">
      {showProspects ? (
        <ClientsTabs active="clients" clientsHref={withTenant("/admin/clients", tenant ?? null)} prospectsHref={withTenant("/admin/clients/prospects", tenant ?? null)} />
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">{lapsedOnly ? "Clients à relancer" : "Clients"}</h1>
          <p className="text-sm text-muted-foreground">
            {lapsedOnly
              ? `Sans visite depuis plus de ${RELAUNCH_AFTER_DAYS} jours et sans rendez-vous à venir.`
              : "Vos fiches clients et les clients issus des réservations, dédoublonnés."}
          </p>
        </div>
        <Link href={newHref} className={buttonVariants()}>
          <UserPlus className="size-4" aria-hidden="true" />
          Ajouter un client
        </Link>
      </div>
      {lapsedOnly ? (
        <Link
          href={withTenant("/admin/clients", tenant ?? null)}
          className={cn(buttonVariants({ variant: "outline" }), "min-h-11")}
        >
          Voir tous les clients
        </Link>
      ) : null}
      <ClientsTable clients={clients} />
    </div>
  )
}
