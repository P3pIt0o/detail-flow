import { redirect } from "next/navigation"
import { getSession } from "@/lib/admin"
import { AdminAuthForm } from "@/components/admin/admin-auth-form"
import { safeInviteSuite } from "@/lib/team/permissions"

export const metadata = { title: "Connexion", robots: { index: false, follow: false } }

// Rendu dynamique : la redirection dépend de la session courante.
export const dynamic = "force-dynamic"

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reinitialise?: string; suite?: string }>
}) {
  const { reinitialise, suite: rawSuite } = await searchParams
  const suite = safeInviteSuite(rawSuite) ?? undefined
  // Déjà connecté : aller directement au dashboard (ou à l'invitation).
  const session = await getSession()
  if (session?.user) redirect(suite ?? "/admin")

  return (
    <AdminAuthForm
      mode="login"
      suite={suite}
      notice={reinitialise === "1" ? "Mot de passe modifié, vous pouvez vous connecter." : undefined}
    />
  )
}
