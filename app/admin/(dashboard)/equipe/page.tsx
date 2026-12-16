import type { Metadata } from "next"
import { requireCompanyMember } from "@/lib/admin"
import { canUseFeature } from "@/lib/licensing/enforce"
import { getLimit } from "@/lib/licensing/server"
import { listTeam } from "@/lib/team/invitations"
import { TeamPanel } from "@/components/admin/team-panel"

export const metadata: Metadata = { title: "Équipe" }
export const dynamic = "force-dynamic"

export default async function TeamPage() {
  // Gérants seulement (refus par défaut du Collaborateur). Sans le droit (formule changée), la liste et le
  // retrait restent accessibles : seule l'invitation est fermée (revérifiée côté serveur dans l'action).
  const ctx = await requireCompanyMember()
  const canInvite = await canUseFeature(ctx.tenant.id, "team_members")
  const limit = canInvite ? await getLimit(ctx.tenant.id, "maxTeamMembers") : null

  let team: Awaited<ReturnType<typeof listTeam>> | null = null
  try {
    team = await listTeam(ctx.tenant.id)
  } catch {
    team = null // migration team-invitations-migration.sql pas encore appliquée
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Équipe</h1>
        <p className="text-sm text-muted-foreground">
          Invitez des collaborateurs : ils voient l&apos;agenda, les rendez-vous et les fiches clients, sans accéder aux
          réglages ni à la facturation.
        </p>
      </div>
      {team ? (
        <TeamPanel
          members={team.members}
          invitations={team.invitations.map((i) => ({ ...i, expiresAt: i.expiresAt.toISOString() }))}
          currentUserId={ctx.user.id}
          canInvite={canInvite}
          limit={limit}
        />
      ) : (
        <p className="text-sm text-muted-foreground">Cette fonction n&apos;est pas encore disponible.</p>
      )}
    </div>
  )
}
