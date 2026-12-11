import Link from "next/link"
import { requireSuperAdmin } from "@/lib/admin"
import { listCompanies, listBetaLeads, listPendingSmsRecharges } from "@/lib/super-admin/queries"
import { buttonVariants } from "@/components/ui/button"
import { Plus } from "lucide-react"
import { CompaniesList } from "@/components/super-admin/companies-list"
import { BetaLeadsSection } from "@/components/super-admin/beta-leads-section"
import { SmsRechargesSection } from "@/components/super-admin/sms-recharges-section"

export const dynamic = "force-dynamic"

const ROOT_DOMAIN = process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? null

export default async function SuperAdminDashboard() {
  // Garde dans la page aussi : le layout seul peut ne pas être réexécuté (rendu partiel).
  await requireSuperAdmin()
  const [companies, leads, smsRecharges] = await Promise.all([
    listCompanies(),
    listBetaLeads(),
    listPendingSmsRecharges(),
  ])

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Entreprises</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Gérez les entreprises de la plateforme, les demandes beta et les accès clients.
          </p>
        </div>
        <Link href="/super-admin/companies/new" className={buttonVariants()}>
          <Plus className="size-4" aria-hidden="true" />
          Créer une entreprise
        </Link>
      </div>

      {/* Workflow de validation des demandes beta */}
      <BetaLeadsSection leads={leads} rootDomain={ROOT_DOMAIN} />

      {/* Recharges SMS en attente de validation manuelle (paiement Revolut) */}
      <SmsRechargesSection requests={smsRecharges} />

      {/* Tableau de bord des entreprises */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">Toutes les entreprises</h2>
        <CompaniesList companies={companies} rootDomain={ROOT_DOMAIN} now={Date.now()} />
      </section>
    </div>
  )
}
