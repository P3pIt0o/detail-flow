import Link from "next/link"
import { getSession } from "@/lib/admin"
import { Button, buttonVariants } from "@/components/ui/button"
import { ACCEPT_ERRORS, previewInvitation, type AcceptRefusal } from "@/lib/team/invitations"
import { cn } from "@/lib/utils"
import { acceptInvitationAction } from "./actions"

export const metadata = { title: "Invitation", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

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
  // Table absente (migration non appliquée) : même message qu'un lien invalide.
  const invitation = await previewInvitation(token).catch(() => null)
  const message =
    erreur && Object.hasOwn(ACCEPT_ERRORS, erreur)
      ? ACCEPT_ERRORS[erreur as AcceptRefusal]
      : invitation
        ? null
        : ACCEPT_ERRORS.invalide
  // La connexion et l'inscription ramènent ici.
  const suite = `?suite=${encodeURIComponent(`/admin/invitation/${token}`)}`

  return (
    <main className="mx-auto max-w-md space-y-4 p-6">
      <h1 className="text-2xl font-semibold text-balance">
        {invitation ? `Rejoignez l'équipe de ${invitation.companyName}` : "Invitation à rejoindre une équipe"}
      </h1>
      {message ? (
        <p className="text-sm text-destructive" role="alert">
          {message}
        </p>
      ) : null}
      {!invitation ? null : session?.user ? (
        <form action={accept} className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Invitation envoyée à <strong className="text-foreground">{invitation.email}</strong>. Vous êtes connecté avec{" "}
            {session.user.email}.
          </p>
          <Button type="submit" className="min-h-11 w-full">
            Accepter l&apos;invitation
          </Button>
        </form>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Pour accepter, connectez-vous ou créez un compte avec l&apos;adresse{" "}
            <strong className="text-foreground">{invitation.email}</strong>.
          </p>
          <Link href={`/admin/signup${suite}`} className={cn(buttonVariants(), "min-h-11 w-full")}>
            Créer un compte
          </Link>
          <Link href={`/admin/login${suite}`} className={cn(buttonVariants({ variant: "outline" }), "min-h-11 w-full")}>
            Se connecter
          </Link>
        </div>
      )}
    </main>
  )
}
