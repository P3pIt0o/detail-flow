import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCompanyMember } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { listTeam } from "@/lib/team/invitations"
import { TeamPanel } from "@/components/admin/team-panel"
import { TeamStaffPanel, type StaffView } from "@/components/admin/team-staff-panel"
import { db } from "@/lib/db"
import { getServices } from "@/lib/booking/queries"
import { listStaff, loadStaffProfiles } from "@/lib/team/staff"

export const metadata: Metadata = { title: "Équipe" }
export const dynamic = "force-dynamic"

export default async function TeamPage() {
  // Gérants seulement (refus par défaut du Collaborateur) ; le droit est revérifié côté serveur.
  const ctx = await requireCompanyMember()
  if (!(await canUseFeature(ctx.tenant.id, "team_members"))) notFound()

  let team: Awaited<ReturnType<typeof listTeam>> | null = null
  try {
    team = await listTeam(ctx.tenant.id)
  } catch {
    team = null // migration team-invitations-migration.sql pas encore appliquée
  }

  // L94 — agendas : tout est lu pour CETTE entreprise ; tables absentes (migration) → bloc masqué.
  const [staffRows, profiles, services] = await Promise.all([
    listStaff(ctx.tenant.id),
    loadStaffProfiles(db, ctx.tenant.id, false).catch(() => []),
    getServices(ctx.tenant.id),
  ])
  const staffView: StaffView[] = staffRows.map((r) => {
    const p = profiles.find((x) => x.id === r.id)
    return { id: r.id, name: r.displayName, userId: r.userId, active: r.active, hours: p?.hours ?? [], timeOff: (p?.timeOff ?? []).flatMap((o) => (o.id == null ? [] : [{ ...o, id: o.id }])), serviceIds: p?.serviceIds ?? [] }
  })

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Équipe</h1>
        <p className="text-sm text-muted-foreground">
          Invitez des collaborateurs : ils voient l&apos;agenda, les rendez-vous et les fiches clients. Ils peuvent terminer et
          encaisser leurs rendez-vous, sans accéder aux réglages ni aux autres factures. Sans agenda créé, cela vaut pour tous les
          rendez-vous.
        </p>
      </div>
      {team ? (
        <TeamPanel
          members={team.members}
          invitations={team.invitations.map((i) => ({ ...i, expiresAt: i.expiresAt.toISOString() }))}
          currentUserId={ctx.user.id}
        />
      ) : (
        <p className="text-sm text-muted-foreground">Cette fonction n&apos;est pas encore disponible.</p>
      )}
      <TeamStaffPanel
        staff={staffView}
        services={services.map((s) => ({ id: s.id, name: s.name }))}
        accounts={(team?.members ?? []).map((m) => ({ userId: m.userId, name: m.name || m.email }))}
      />

    </div>
  )
}
