import type { Metadata } from "next"
import Link from "next/link"
import { UserPlus } from "lucide-react"
import { requireCompanyMember } from "@/lib/admin"
import { getMergedClients } from "@/lib/admin/queries"
import { canUseCampaignFeature } from "@/lib/campaigns/store"
import { ClientsTable } from "@/components/admin/clients-table"
import { buttonVariants } from "@/components/ui/button"

export const metadata: Metadata = { title: "Clients" }
export const dynamic = "force-dynamic"

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string }>
}) {
  const ctx = await requireCompanyMember()
  const clients = await getMergedClients()
  const { tenant } = await searchParams
  const newHref = tenant ? `/admin/clients/new?tenant=${tenant}` : "/admin/clients/new"
  // L90 — bouton « Campagnes » seulement si l'offre le permet (contrôle aussi côté serveur).
  const campaignsAllowed = await canUseCampaignFeature(ctx.tenant.id, "client_campaigns").catch(() => false)
  const campaignsHref = tenant ? `/admin/clients/campagnes?tenant=${encodeURIComponent(tenant)}` : "/admin/clients/campagnes"

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Clients</h1>
          <p className="text-sm text-muted-foreground">
            Vos fiches clients et les clients issus des réservations, dédoublonnés.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={newHref} className={buttonVariants()}>
            <UserPlus className="size-4" aria-hidden="true" />
            Ajouter un client
          </Link>
          {campaignsAllowed && (
            <Link href={campaignsHref} className={buttonVariants({ variant: "outline" })}>
              Campagnes
            </Link>
          )}
        </div>
      </div>
      <ClientsTable clients={clients} />
    </div>
  )
}
