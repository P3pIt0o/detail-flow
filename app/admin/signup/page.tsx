import { redirect } from "next/navigation"
import { getSession } from "@/lib/admin"
import { AdminAuthForm } from "@/components/admin/admin-auth-form"
import { safeInviteSuite } from "@/lib/team/permissions"

export const metadata = { title: "Créer un compte", robots: { index: false, follow: false } }

// Rendu dynamique : dépend de la session courante.
export const dynamic = "force-dynamic"

export default async function AdminSignupPage({ searchParams }: { searchParams: Promise<{ suite?: string }> }) {
  const suite = safeInviteSuite((await searchParams).suite) ?? undefined
  // Déjà connecté : inutile de s'inscrire.
  const session = await getSession()
  if (session?.user) redirect(suite ?? "/admin")

  return <AdminAuthForm mode="signup" suite={suite} />
}
