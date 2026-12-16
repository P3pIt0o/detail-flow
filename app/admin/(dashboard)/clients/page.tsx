import type { Metadata } from "next"
import Link from "next/link"
import { UserPlus } from "lucide-react"
import { requireCompanyMember } from "@/lib/admin"
import { ALL_ROLES } from "@/lib/team/permissions"
import { getMergedClients } from "@/lib/admin/queries"
import { canUseCampaignFeature } from "@/lib/campaigns/store"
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
  const { tenant: company, role, isSuperAdmin } = await requireCompanyMember(ALL_ROLES)
  // L93 — fiches clients en lecture seule pour le Collaborateur.
  const canManage = isSuperAdmin || role !== "EMPLOYEE"
  const { tenant, relance } = await searchParams
  const showProspects = await prospectsTabVisible(company.id, role, isSuperAdmin).catch(() => false)
  const lapsedOnly = relance === "1"
  // L93 — la liste « à relancer » vient de l'Accueil, fermé au Collaborateur : gérant seulement.
  if (lapsedOnly) await requireCompanyMember()
  const clients = lapsedOnly
    ? await loadLapsedClients(company.id, { timezone: company.timezone })
    : await getMergedClients(company.id)
  const newHref = withTenant("/admin/clients/new", tenant ?? null)
  // Liste vide hors relance : l'état vide porte déjà « Ajouter un client ».
  const emptyWithButton = !lapsedOnly && clients.length === 0
  // L90 — lien « Campagnes » seulement si l'offre le permet (contrôle aussi côté serveur).
  const campaignsAllowed = await canUseCampaignFeature(company.id, "client_campaigns").catch(() => false)
  const campaignsHref = withTenant("/admin/clients/campagnes", tenant ?? null)

  return (
    <div className="space-y-6 pb-24 lg:pb-0">
      {showProspects ? (
        <ClientsTabs active="clients" clientsHref={withTenant("/admin/clients", tenant ?? null)} prospectsHref={withTenant("/admin/clients/prospects", tenant ?? null)} />
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">{lapsedOnly ? "Clients à relancer" : "Clients"}</h1>
          <p className="text-sm text-muted-foreground">
            {lapsedOnly
              ? `Sans visite depuis plus de ${RELAUNCH_AFTER_DAYS} jours et sans rendez-vous à venir.`
              : "Tous vos clients, sans doublon."}
          </p>
        </div>
        {/* Téléphone : fixé en bas, au-dessus de la barre d'onglets ; ordinateur : en haut.
            Liste vide (hors relance) : le bouton est déjà dans la carte, pas de doublon. */}
        {emptyWithButton || !canManage ? null : (
          <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-border bg-background/95 px-4 pt-3 pb-6 backdrop-blur lg:static lg:z-auto lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
            <Link href={newHref} className={cn(buttonVariants(), "h-11 w-full lg:w-auto")}>
              <UserPlus className="size-4" aria-hidden="true" />
              Ajouter un client
            </Link>
            {campaignsAllowed && !lapsedOnly ? (
              <Link href={campaignsHref} className={cn(buttonVariants({ variant: "outline" }), "mt-2 h-11 w-full lg:mt-0 lg:ml-2 lg:w-auto")}>
                Campagnes
              </Link>
            ) : null}
          </div>
        )}
      </div>
      {lapsedOnly ? (
        <Link
          href={withTenant("/admin/clients", tenant ?? null)}
          className={cn(buttonVariants({ variant: "outline" }), "min-h-11")}
        >
          Voir tous les clients
        </Link>
      ) : null}
      <ClientsTable
        clients={clients}
        canManage={canManage}
        newHref={lapsedOnly || !canManage ? undefined : newHref}
        emptyText={lapsedOnly ? "Aucun client à relancer pour le moment." : "Aucun client pour le moment."}
      />
    </div>
  )
}
