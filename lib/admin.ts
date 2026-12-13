import "server-only"
import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { user, companyMembers } from "@/lib/db/schema"
import { and, count, eq } from "drizzle-orm"
import { headers } from "next/headers"
import { redirect, notFound } from "next/navigation"
import { getCurrentTenant, getTenantFromMembership, type Tenant } from "@/lib/tenant"
import { ALL_ROLES, MANAGER_ROLES } from "@/lib/team/permissions"

// L93 : refus par défaut pour EMPLOYEE (Collaborateur). Les appelants ouverts passent ALL_ROLES.
export { ALL_ROLES, MANAGER_ROLES }

/**
 * Authentification + autorisation multi-tenant du dashboard.
 *
 * Règles d'isolation :
 *  - un utilisateur ne peut accéder à l'admin QUE des entreprises dont il est
 *    membre (table company_members) ;
 *  - un super-administrateur de la plateforme (`user.superAdmin`) peut accéder
 *    à toute entreprise (mode assistance) ;
 *  - les contrôles sont TOUJOURS effectués côté serveur, jamais par masquage UI.
 */

export type Role = "OWNER" | "ADMIN" | "EMPLOYEE"

export type MemberContext = {
  user: { id: string; email: string; name: string }
  tenant: Tenant
  role: Role
  isSuperAdmin: boolean
}

/**
 * L94 — un compte Collaborateur n'a accès que si la formule inclut `team_members` (après une rétrogradation,
 * plus d'accès). Import dynamique : les gérants ne chargent ni ne lisent rien de plus.
 */
async function roleIncluded(role: Role, companyId: number): Promise<boolean> {
  if (role !== "EMPLOYEE") return true
  const { canUseFeature } = await import("@/lib/licensing/enforce")
  return canUseFeature(companyId, "team_members")
}

/** Renvoie la session courante (ou null). */
export async function getSession() {
  return auth.api.getSession({ headers: await headers() })
}

/** Vrai si un compte utilisateur existe déjà (contrôle du 1er lancement). */
export async function adminExists(): Promise<boolean> {
  const rows = await db.select({ n: count() }).from(user)
  return (rows[0]?.n ?? 0) > 0
}

/** Vrai si l'utilisateur est rattaché à au moins une entreprise. */
async function userHasAnyMembership(userId: string): Promise<boolean> {
  const rows = await db
    .select({ n: count() })
    .from(companyMembers)
    .where(eq(companyMembers.userId, userId))
  return (rows[0]?.n ?? 0) > 0
}

/** Charge le drapeau super-admin depuis la base (jamais depuis la session). */
async function isSuperAdmin(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ superAdmin: user.superAdmin })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1)
  return row?.superAdmin ?? false
}

/**
 * Garde principale de l'espace entreprise.
 * Vérifie : session + appartenance à l'entreprise courante (ou super-admin).
 * Renvoie le contexte complet (tenant, rôle, super-admin).
 *
 * @param roles  rôles autorisés (le super-admin passe toujours). Par défaut (L93) :
 *               OWNER et ADMIN seulement — le Collaborateur doit être admis
 *               explicitement avec `ALL_ROLES`.
 */
export async function requireCompanyMember(
  roles: readonly Role[] = MANAGER_ROLES,
): Promise<MemberContext> {
  const session = await getSession()
  if (!session?.user) redirect("/admin/login")

  const superAdmin = await isSuperAdmin(session.user.id)

  // Tenant EXPLICITE depuis l'hôte (sous-domaine / ?tenant=). S'il est présent,
  // l'accès est strictement limité à cette entreprise : jamais de bascule
  // silencieuse vers une autre (sécurité multi-tenant).
  const explicitTenant = await getCurrentTenant()
  const tenant = explicitTenant ?? (await getTenantFromMembership())

  // Aucun tenant : un super-admin sans entreprise est renvoyé vers la console
  // plateforme. Un utilisateur fraîchement inscrit (aucune appartenance) est
  // dirigé vers la création de son espace (parcours self-service). Sinon
  // (appartenance existante mais entreprise inaccessible, ex. ARCHIVED) : 404.
  if (!tenant) {
    if (superAdmin) redirect("/super-admin")
    const hasMembership = await userHasAnyMembership(session.user.id)
    if (!hasMembership) redirect("/admin/creer-mon-espace")
    notFound()
  }

  const effectiveTenant = tenant
  const [membership] = await db
    .select({ role: companyMembers.role })
    .from(companyMembers)
    .where(
      and(
        eq(companyMembers.userId, session.user.id),
        eq(companyMembers.companyId, effectiveTenant.id),
      ),
    )
    .limit(1)

  // Ni membre de cette entreprise, ni super-admin → 404 neutre (ne révèle rien).
  // Aucun repli vers une autre entreprise : un tenant explicite dont
  // l'utilisateur n'est pas membre doit toujours être refusé.
  if (!membership && !superAdmin) notFound()

  const role: Role = (membership?.role as Role) ?? "OWNER" // super-admin => OWNER virtuel

  if (!superAdmin && !roles.includes(role)) notFound()
  if (!superAdmin && !(await roleIncluded(role, effectiveTenant.id))) notFound()

  return {
    user: {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
    },
    tenant: effectiveTenant,
    role,
    isSuperAdmin: superAdmin,
  }
}

/**
 * Nom du PROPRIÉTAIRE (OWNER) d'une entreprise — destiné UNIQUEMENT à l'accueil
 * humain du dashboard (« Bonjour … »). Strictement filtré par `companyId`
 * (isolation tenant) : jamais de « premier OWNER global », jamais de repli sur
 * un autre tenant. Renvoie le nom brut (jamais transformé) ou `null` si
 * introuvable/vide. N'affecte NI la session, NI les rôles, NI les autorisations :
 * c'est un simple libellé d'affichage. En cas de plusieurs OWNER (rare), on
 * retient le plus ancien (createdAt) pour un rendu déterministe.
 */
export async function getCompanyOwnerName(companyId: number): Promise<string | null> {
  const [row] = await db
    .select({ name: user.name })
    .from(companyMembers)
    .innerJoin(user, eq(companyMembers.userId, user.id))
    .where(and(eq(companyMembers.companyId, companyId), eq(companyMembers.role, "OWNER")))
    .orderBy(companyMembers.createdAt)
    .limit(1)
  const name = (row?.name ?? "").trim()
  return name.length > 0 ? name : null
}

/**
 * Protège une page/action du dashboard entreprise.
 * Rétro-compatible : renvoie l'utilisateur connecté (comme avant), mais applique
 * désormais l'isolation par entreprise.
 */
export async function requireAdmin(roles: readonly Role[] = MANAGER_ROLES) {
  const ctx = await requireCompanyMember(roles)
  return ctx.user
}

/** Restreint aux rôles donnés (ex. OWNER pour la gestion des membres/domaines). */
export async function requireCompanyRole(roles: readonly Role[]) {
  return requireCompanyMember(roles)
}

/**
 * Variante NON bloquante de requireCompanyMember, destinée aux Route Handlers
 * (qui doivent renvoyer un JSON plutôt que de lever redirect()/notFound()).
 * Renvoie le contexte membre, ou `null` si non authentifié / non membre /
 * hors contexte tenant.
 */
export async function getCompanyMemberContext(
  roles: readonly Role[] = MANAGER_ROLES,
): Promise<MemberContext | null> {
  const session = await getSession()
  if (!session?.user) return null

  // Tenant EXPLICITE depuis l'hôte, sinon repli sur l'appartenance (domaine
  // racine). Aucune bascule silencieuse si un tenant explicite est refusé.
  const explicitTenant = await getCurrentTenant()
  const tenant = explicitTenant ?? (await getTenantFromMembership())
  if (!tenant) return null

  const superAdmin = await isSuperAdmin(session.user.id)
  const effectiveTenant = tenant
  const [membership] = await db
    .select({ role: companyMembers.role })
    .from(companyMembers)
    .where(
      and(
        eq(companyMembers.userId, session.user.id),
        eq(companyMembers.companyId, effectiveTenant.id),
      ),
    )
    .limit(1)

  if (!membership && !superAdmin) return null

  const role: Role = (membership?.role as Role) ?? "OWNER"
  if (!superAdmin && !roles.includes(role)) return null
  if (!superAdmin && !(await roleIncluded(role, effectiveTenant.id))) return null

  return {
    user: { id: session.user.id, email: session.user.email, name: session.user.name },
    tenant: effectiveTenant,
    role,
    isSuperAdmin: superAdmin,
  }
}

/**
 * Amorçage du premier super-admin : si l'email connecté figure dans
 * SUPER_ADMIN_EMAILS (liste séparée par des virgules) et que le drapeau n'est
 * pas encore posé, on le promeut automatiquement. Permet d'ouvrir l'espace
 * plateforme sans intervention SQL manuelle.
 */
async function bootstrapSuperAdminIfNeeded(userId: string, email: string): Promise<boolean> {
  const allowlist = (process.env.SUPER_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  if (!allowlist.includes(email.trim().toLowerCase())) return false

  await db.update(user).set({ superAdmin: true, updatedAt: new Date() }).where(eq(user.id, userId))
  return true
}

/** Protège les routes de super-administration de la plateforme. */
export async function requireSuperAdmin() {
  const session = await getSession()
  if (!session?.user) redirect("/admin/login")
  let superAdmin = await isSuperAdmin(session.user.id)
  if (!superAdmin) {
    // Tentative d'amorçage via allowlist d'emails (variable d'environnement).
    superAdmin = await bootstrapSuperAdminIfNeeded(session.user.id, session.user.email)
  }
  if (!superAdmin) notFound()
  return session.user
}

/** Ré-export pratique pour les pages admin. */
export { getCurrentTenant, requireTenant } from "@/lib/tenant"
