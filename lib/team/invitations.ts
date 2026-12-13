import "server-only"
import { createHash, randomBytes } from "node:crypto"
import { and, eq, gt, isNull, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { companyMembers, teamInvitations, user } from "@/lib/db/schema"
import { canCreateWithinLimit, canUseFeature } from "@/lib/licensing/enforce"
import { removeUserSubscriptions } from "@/lib/push/store"
import { INVITABLE_ROLE } from "@/lib/team/permissions"
import { isMissingTableError } from "@/lib/team/staff"
import { teamStaff } from "@/lib/team/staff-schema"

/**
 * L93 — invitations de collaborateurs. TOUTES les fonctions reçoivent un `companyId` résolu côté serveur
 * (requireCompanyMember) ; aucun identifiant du navigateur n'est cru sans filtre `companyId`.
 */

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000

export type TeamResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex")
export const newToken = () => randomBytes(32).toString("base64url")
const normEmail = (e: string) => e.trim().toLowerCase()

export async function createInvitation(input: {
  companyId: number
  invitedBy: string
  email: string
}): Promise<TeamResult<{ token: string; email: string }>> {
  const email = normEmail(input.email)
  if (!EMAIL_RE.test(email) || email.length > 254) return { ok: false, error: "Adresse e-mail invalide." }
  // Droit vérifié côté serveur (l'écran n'est qu'un affichage).
  if (!(await canUseFeature(input.companyId, "team_members"))) {
    return { ok: false, error: "Les comptes collaborateurs ne sont pas inclus dans votre formule." }
  }

  const now = new Date()
  const [members] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(companyMembers)
    .where(eq(companyMembers.companyId, input.companyId))
  const [pending] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(teamInvitations)
    .where(
      and(eq(teamInvitations.companyId, input.companyId), isNull(teamInvitations.usedAt), gt(teamInvitations.expiresAt, now)),
    )
  const count = (members?.n ?? 0) + (pending?.n ?? 0)
  if (!(await canCreateWithinLimit(input.companyId, "maxTeamMembers", count))) {
    return { ok: false, error: "Le nombre maximum de membres de votre équipe est atteint." }
  }

  const [already] = await db
    .select({ id: companyMembers.id })
    .from(companyMembers)
    .innerJoin(user, eq(user.id, companyMembers.userId))
    .where(and(eq(companyMembers.companyId, input.companyId), sql`lower(${user.email}) = ${email}`))
    .limit(1)
  if (already) return { ok: false, error: "Cette personne fait déjà partie de l'équipe." }

  const [dup] = await db
    .select({ id: teamInvitations.id })
    .from(teamInvitations)
    .where(
      and(
        eq(teamInvitations.companyId, input.companyId),
        eq(teamInvitations.email, email),
        isNull(teamInvitations.usedAt),
        gt(teamInvitations.expiresAt, now),
      ),
    )
    .limit(1)
  if (dup) return { ok: false, error: "Une invitation est déjà en attente pour cette adresse." }

  const token = newToken()
  await db.insert(teamInvitations).values({
    companyId: input.companyId,
    email,
    role: INVITABLE_ROLE,
    tokenHash: hashToken(token),
    invitedBy: input.invitedBy,
    expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
  })
  return { ok: true, token, email }
}

/** Annule une invitation en attente DE CE TENANT (id d'un autre tenant : aucun effet). */
export async function cancelInvitation(companyId: number, invitationId: number): Promise<TeamResult> {
  const rows = await db
    .delete(teamInvitations)
    .where(
      and(eq(teamInvitations.id, invitationId), eq(teamInvitations.companyId, companyId), isNull(teamInvitations.usedAt)),
    )
    .returning({ id: teamInvitations.id })
  return rows.length > 0 ? { ok: true } : { ok: false, error: "Invitation introuvable." }
}

/**
 * Retire un Collaborateur de CE tenant. Le propriétaire (et les administrateurs) ne sont jamais retirés ici.
 * `requireCompanyMember` relit l'appartenance à chaque requête : l'accès est coupé immédiatement.
 */
export async function removeMember(companyId: number, userId: string): Promise<TeamResult> {
  const rows = await db
    .delete(companyMembers)
    .where(
      and(eq(companyMembers.companyId, companyId), eq(companyMembers.userId, userId), eq(companyMembers.role, "EMPLOYEE")),
    )
    .returning({ id: companyMembers.id })
  if (rows.length === 0) return { ok: false, error: "Ce membre ne peut pas être retiré." }
  await removeUserSubscriptions(companyId, userId)
  // L94 : son agenda est délié et désactivé (les rendez-vous restent attribués pour l'historique).
  try {
    await db.transaction(async (tx) => {
      await tx.update(teamStaff).set({ active: false, userId: null }).where(and(eq(teamStaff.companyId, companyId), eq(teamStaff.userId, userId)))
    })
  } catch (e) {
    if (!isMissingTableError(e)) throw e
  }
  return { ok: true }
}

/**
 * Accepte une invitation. Consommation ATOMIQUE (`UPDATE … WHERE usedAt IS NULL AND expiresAt > now() AND
 * e-mail = celui du compte RETURNING`) : deux acceptations simultanées → une seule réussit. Un compte dont l'e-mail
 * diffère ne consomme pas le jeton. Le rôle est toujours Collaborateur.
 */
export async function acceptInvitation(
  token: string,
  account: { id: string; email: string; emailVerified: boolean },
): Promise<TeamResult<{ companyId: number }>> {
  const refus = { ok: false as const, error: "Invitation invalide, expirée ou déjà utilisée." }
  if (!token || token.length > 200) return refus
  if (!account.emailVerified) return { ok: false, error: "Vérifiez d'abord votre adresse e-mail, puis rouvrez le lien." }

  // L94 — formule rétrogradée depuis l'envoi : refus, sans consommer le jeton.
  const [invitation] = await db
    .select({ companyId: teamInvitations.companyId })
    .from(teamInvitations)
    .where(eq(teamInvitations.tokenHash, hashToken(token)))
    .limit(1)
  if (!invitation) return refus
  if (!(await canUseFeature(invitation.companyId, "team_members"))) return refus

  return db.transaction(async (tx) => {
    const [used] = await tx
      .update(teamInvitations)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(teamInvitations.tokenHash, hashToken(token)),
          isNull(teamInvitations.usedAt),
          gt(teamInvitations.expiresAt, new Date()),
          eq(teamInvitations.email, normEmail(account.email)),
        ),
      )
      .returning({ companyId: teamInvitations.companyId })
    if (!used) return refus
    await tx
      .insert(companyMembers)
      .values({ companyId: used.companyId, userId: account.id, role: INVITABLE_ROLE })
      .onConflictDoNothing()
    return { ok: true as const, companyId: used.companyId }
  })
}

export type TeamOverview = {
  members: { userId: string; name: string; email: string; role: string }[]
  invitations: { id: number; email: string; expiresAt: Date }[]
}

export async function listTeam(companyId: number): Promise<TeamOverview> {
  const members = await db
    .select({ userId: companyMembers.userId, name: user.name, email: user.email, role: companyMembers.role })
    .from(companyMembers)
    .innerJoin(user, eq(user.id, companyMembers.userId))
    .where(eq(companyMembers.companyId, companyId))
    .orderBy(companyMembers.createdAt)
  const invitations = await db
    .select({ id: teamInvitations.id, email: teamInvitations.email, expiresAt: teamInvitations.expiresAt })
    .from(teamInvitations)
    .where(
      and(eq(teamInvitations.companyId, companyId), isNull(teamInvitations.usedAt), gt(teamInvitations.expiresAt, new Date())),
    )
  return { members, invitations }
}
