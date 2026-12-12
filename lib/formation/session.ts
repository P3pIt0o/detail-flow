import "server-only"
/**
 * L175 — Identité de l'utilisateur de la formation, lue UNIQUEMENT dans la session serveur.
 * Un compte « formation » est un utilisateur sans appartenance : il n'ouvre ni /admin ni /super-admin
 * (garde existante `requireCompanyMember`, inchangée).
 */
import { headers } from "next/headers"
import { auth } from "@/lib/auth"
import { siteConfig } from "@/config/site"

type LinkBody = { email: string; name: string; callbackURL: string }
type LinkAuth = {
  api: { signInMagicLink: (input: { body: LinkBody; headers: Headers }) => Promise<unknown> }
  handler: (request: Request) => Promise<Response>
}

/** Adresse de repli, FIXE : jamais tirée de l'en-tête « host » du visiteur (le lien ne doit pas pouvoir pointer ailleurs). */
function fallbackOrigin(): string {
  if (process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`
  return process.env.NODE_ENV === "development" ? "http://localhost:3000" : siteConfig.seo.url
}

/**
 * Demande du lien de connexion depuis le serveur. Sans `BETTER_AUTH_URL`, un appel direct `auth.api` n'a pas
 * d'adresse de base et échoue : on passe alors par le handler avec l'adresse de repli. Lève en cas d'échec.
 */
export async function requestMagicLink(body: LinkBody, requestHeaders: Headers, instance: LinkAuth = auth): Promise<void> {
  if (process.env.BETTER_AUTH_URL) {
    await instance.api.signInMagicLink({ body, headers: requestHeaders })
    return
  }
  const origin = fallbackOrigin()
  const forwarded = requestHeaders.get("x-forwarded-for")
  const res = await instance.handler(
    new Request(`${origin}/api/auth/sign-in/magic-link`, {
      method: "POST",
      headers: { "content-type": "application/json", origin, ...(forwarded ? { "x-forwarded-for": forwarded } : {}) },
      body: JSON.stringify(body),
    }),
  )
  if (!res.ok) throw new Error(`Demande de lien refusée (${res.status})`)
}

export type FormationUser = { id: string; name: string; email: string }

export async function getFormationUser(): Promise<FormationUser | null> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return null
  return { id: session.user.id, name: session.user.name, email: session.user.email }
}
