import Link from "next/link"
import { requireSuperAdmin } from "@/lib/admin"
import { listCompanies, listBetaLeads, listPendingSmsRecharges } from "@/lib/super-admin/queries"
import { loadRelanceData, loadSnapshots, relanceStore } from "@/lib/relances/store"
import { BLOCKER_LABELS, firstNameOf, pillBlocker, relanceState } from "@/lib/relances/rules"
import { newsletterConfig } from "@/lib/newsletter/send"
import { buttonVariants } from "@/components/ui/button"
import { Plus } from "lucide-react"
import { ClientsList, type ClientRow } from "@/components/super-admin/companies-list"
import { BetaLeadsSection } from "@/components/super-admin/beta-leads-section"
import { SmsRechargesSection } from "@/components/super-admin/sms-recharges-section"

export const dynamic = "force-dynamic"

const ROOT_DOMAIN = process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? null

export default async function SuperAdminDashboard() {
  // Garde dans la page aussi : le layout seul peut ne pas être réexécuté (rendu partiel).
  await requireSuperAdmin()
  const [companies, leads, smsRecharges, relanceData, sendingEnabled] = await Promise.all([
    listCompanies(),
    listBetaLeads(),
    listPendingSmsRecharges(),
    loadRelanceData(),
    relanceStore.isSendingEnabled().then((on) => on && newsletterConfig().ready),
  ])
  const snapshots = new Map((await loadSnapshots(undefined, relanceData)).map((s) => [s.companyId, s]))
  const requested = new Set(relanceData.accounts.filter((a) => a.fillRequestedAt).map((a) => a.companyId))
  const now = new Date()

  const rows: ClientRow[] = companies.map((c) => {
    const snapshot = snapshots.get(c.id)
    const blocker = snapshot ? pillBlocker(snapshot, now) : null
    return {
      id: c.id,
      name: c.name,
      slug: c.slug,
      ownerEmail: snapshot?.ownerEmail ?? c.ownerEmail,
      city: c.city,
      contact: firstNameOf(snapshot?.ownerName),
      createdAt: c.createdAt,
      billingMode: c.billingMode,
      subscriptionStatus: c.subscriptionStatus,
      status: c.status,
      blockerLabel: blocker ? BLOCKER_LABELS[blocker] : null,
      state: snapshot && relanceData.available ? relanceState(snapshot, now, sendingEnabled) : null,
      // La demande reste affichée tant que les prestations ne sont pas là.
      fillRequested: requested.has(c.id) && snapshot?.serviceCount === 0,
    }
  })

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Clients</h1>
        <Link href="/super-admin/companies/new" className={buttonVariants({ className: "min-h-11" })}>
          <Plus className="size-4" aria-hidden="true" />
          Créer une entreprise
        </Link>
      </div>

      {/* Recharges SMS en attente de validation manuelle (paiement Revolut) */}
      {smsRecharges.length > 0 && <SmsRechargesSection requests={smsRecharges} />}

      <ClientsList
        rows={rows}
        requests={<BetaLeadsSection leads={leads} rootDomain={ROOT_DOMAIN} />}
        requestCount={leads.filter((l) => l.status === "new").length}
      />
    </div>
  )
}
