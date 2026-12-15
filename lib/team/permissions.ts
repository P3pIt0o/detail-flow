/**
 * L93 — Droits par rôle de l'espace entreprise : UN seul fichier.
 *
 * Rôles : OWNER / ADMIN = « gérant » ; EMPLOYEE = « Collaborateur ».
 * Refus par défaut : `requireCompanyMember()` sans liste de rôles n'accepte que les gérants.
 * Une page ou action n'est ouverte au Collaborateur que si elle passe `ALL_ROLES` ET figure
 * dans `EMPLOYEE_OPEN_FILES` (vérifié par tests/l93-permissions.test.ts).
 */

export type TeamRole = "OWNER" | "ADMIN" | "EMPLOYEE"

export const MANAGER_ROLES: readonly TeamRole[] = ["OWNER", "ADMIN"]
export const ALL_ROLES: readonly TeamRole[] = ["OWNER", "ADMIN", "EMPLOYEE"]

export const CAPABILITIES = [
  "calendar",
  "bookings",
  "visit_photos",
  "clients_read",
  "dashboard_light",
  "blog_drafts",
  "clients_write",
  "settings",
  "billing",
  "invoices",
  "stats",
  "export",
  "offers",
  "campaigns",
  "gift_cards",
  "leads",
  "catalog",
  "team",
  "public_site",
] as const
export type Capability = (typeof CAPABILITIES)[number]

const EMPLOYEE_CAPABILITIES: ReadonlySet<Capability> = new Set([
  "calendar",
  "bookings",
  "visit_photos",
  "clients_read",
  "dashboard_light",
  "blog_drafts",
])

/** Vrai si le rôle a la capacité. Rôle inconnu = refus ; gérants = tout. */
export function can(role: string | null | undefined, capability: Capability): boolean {
  if (role === "OWNER" || role === "ADMIN") return true
  if (role === "EMPLOYEE") return EMPLOYEE_CAPABILITIES.has(capability)
  return false
}

/** Gérer l'équipe (inviter, annuler, retirer). */
export function canManageTeam(role: string | null | undefined): boolean {
  return can(role, "team")
}

/** `?suite=` après connexion : seul un lien d'invitation est suivi (pas de redirection ouverte). */
export function safeInviteSuite(raw: unknown): string | null {
  return typeof raw === "string" && /^\/admin\/invitation\/[A-Za-z0-9_-]+$/.test(raw) ? raw : null
}

/** Rôle assignable par une invitation : uniquement Collaborateur. */
export const INVITABLE_ROLE: TeamRole = "EMPLOYEE"

/**
 * Seuls fichiers autorisés à passer `ALL_ROLES` (ouverts au Collaborateur).
 * Un test de source refuse tout autre appelant. Préfixes de dossier terminés par « / ».
 */
export const EMPLOYEE_OPEN_FILES: readonly string[] = [
  "app/admin/(dashboard)/layout.tsx",
  "app/admin/(dashboard)/page.tsx",
  "app/admin/(dashboard)/calendrier/",
  "app/admin/(dashboard)/reservations/",
  "app/admin/(dashboard)/clients/page.tsx",
  "app/admin/(dashboard)/clients/[id]/page.tsx",
  "app/admin/(dashboard)/clients/reservation/[bookingId]/page.tsx",
  "app/admin/(dashboard)/blog/",
  "app/admin/invitation/[token]/",
  "app/api/admin/visit-photo/",
  "app/admin/(dashboard)/actions.ts", // updateBookingStatus : « terminé » seulement
  "lib/invoice/actions.ts", // facture et encaissement d'une visite terminée seulement
]
