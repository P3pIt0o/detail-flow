import Link from "next/link"
import { getSession } from "@/lib/admin"
import { Button } from "@/components/ui/button"
import { acceptInvitationAction } from "./actions"

export const metadata = { title: "Invitation", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

const ERREURS: Record<string, string> = {
  "1": "Cette invitation est invalide, expirée, déjà utilisée, ou elle a été envoyée à une autre adresse e-mail.",
  verif: "Vérifiez d'abord votre adresse e-mail, puis rouvrez ce lien.",
}

export default async function InvitationPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>
  searchParams: Promise<{ erreur?: string }>
}) {
  const { token } = await params
  const { erreur } = await searchParams
  const session = await getSession()
  const accept = acceptInvitationAction.bind(null, token)

  return (
    <main className="mx-auto max-w-md space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Invitation à rejoindre une équipe</h1>
      {erreur && ERREURS[erreur] ? <p className="text-sm text-destructive">{ERREURS[erreur]}</p> : null}
      {session?.user ? (
        <form action={accept} className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Vous êtes connecté avec {session.user.email}. L&apos;invitation ne fonctionne qu&apos;avec l&apos;adresse à
            laquelle elle a été envoyée.
          </p>
          <Button type="submit">Accepter l&apos;invitation</Button>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">
          Connectez-vous (ou <Link className="underline" href="/admin/signup">créez un compte</Link> avec l&apos;adresse
          invitée), puis rouvrez ce lien. <Link className="underline" href="/admin/login">Se connecter</Link>
        </p>
      )}
    </main>
  )
}
