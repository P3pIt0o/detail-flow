"use server"

import { redirect } from "next/navigation"
import { getSession } from "@/lib/admin"
import { acceptInvitation } from "@/lib/team/invitations"

/**
 * L93 — acceptation d'une invitation. Le jeton vient de l'URL (secret à usage unique), l'utilisateur UNIQUEMENT de la
 * session. Le tenant rejoint est celui de l'invitation ; l'e-mail du compte doit être celui invité.
 */
export async function acceptInvitationAction(token: string): Promise<void> {
  const session = await getSession()
  if (!session?.user) redirect("/admin/login")
  const res = await acceptInvitation(token, {
    id: session.user.id,
    email: session.user.email,
    emailVerified: Boolean(session.user.emailVerified),
  })
  if (!res.ok) redirect(`/admin/invitation/${encodeURIComponent(token)}?erreur=${session.user.emailVerified ? "1" : "verif"}`)
  redirect("/admin")
}
