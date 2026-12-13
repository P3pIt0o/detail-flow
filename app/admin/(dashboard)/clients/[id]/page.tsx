import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember, ALL_ROLES } from "@/lib/admin"
import { getClientProfileByClientId } from "@/lib/admin/client-profile"
import { ClientProfileView } from "@/components/admin/client-profile-view"
import { visibleBookingIds } from "@/lib/team/staff"
import { ClientAutomationJournal } from "@/components/admin/automations/client-journal"

export const metadata: Metadata = { title: "Fiche client" }
export const dynamic = "force-dynamic"

export default async function ClientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tenant?: string }>
}) {
  // Tenant résolu côté serveur (jamais depuis le navigateur).
  const member = await requireCompanyMember(ALL_ROLES)
  const { tenant } = member
  const { id } = await params
  const { tenant: tenantParam } = await searchParams
  const clientId = Number(id)
  if (!Number.isInteger(clientId) || clientId <= 0) notFound()

  // Profil calculé, STRICTEMENT scopé au tenant courant. Un id d'une autre
  // entreprise renvoie null → notFound (résultat neutre, aucune fuite).
  const profile = await getClientProfileByClientId(clientId, tenant.id)
  if (!profile) notFound()

  // L94 : le Collaborateur ne voit que ses rendez-vous, sans montants ni factures.
  const employee =
    member.role === "EMPLOYEE" && !member.isSuperAdmin ? { bookingIds: await visibleBookingIds(tenant.id, member) } : undefined

  return (
    <>
      <ClientProfileView profile={profile} tenantParam={tenantParam ?? null} tenantSlug={tenant.slug} employee={employee} />
      {!employee && (
        <ClientAutomationJournal companyId={tenant.id} timeZone={tenant.timezone || "Europe/Paris"} email={profile.email} phone={profile.phone} />
      )}
    </>
  )
}
