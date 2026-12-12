import "server-only"
/**
 * L175 — Identité de l'utilisateur de la formation, lue UNIQUEMENT dans la session serveur.
 * Un compte « formation » est un utilisateur sans appartenance : il n'ouvre ni /admin ni /super-admin
 * (garde existante `requireCompanyMember`, inchangée).
 */
import { headers } from "next/headers"
import { auth } from "@/lib/auth"

export type FormationUser = { id: string; name: string; email: string }

export async function getFormationUser(): Promise<FormationUser | null> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return null
  return { id: session.user.id, name: session.user.name, email: session.user.email }
}
