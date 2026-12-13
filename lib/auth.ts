import { betterAuth, type BetterAuthOptions } from "better-auth"
import { magicLink } from "better-auth/plugins/magic-link"
import { pool } from "@/lib/db"
import { getSettings } from "@/lib/booking/queries"
import { sendEmail } from "@/lib/email/send"
import { accountExistsEmail, magicLinkEmail, resetPasswordEmail, verificationEmail } from "@/lib/email/templates"
import { siteConfig } from "@/config/site"

/**
 * Envoi du lien « mot de passe oublié ». Toute erreur est capturée et journalisée :
 * Better Auth attend cette fonction, une erreur ne visant que les comptes existants
 * révélerait qu'une adresse a un compte.
 */
export async function sendResetPasswordEmail({
  user,
  url,
}: {
  user: { email: string; name?: string | null }
  url: string
}) {
  try {
    const brand = siteConfig.brand.name
    const { subject, html } = resetPasswordEmail({ url, name: user.name, businessName: brand })
    const res = await sendEmail({ to: user.email, subject, html, fromName: brand })
    // Le détail (pouvant contenir l'adresse) est déjà tracé par sendEmail.
    if (!res.ok && !res.skipped) console.error("[auth] Email de réinitialisation non envoyé")
  } catch (e) {
    console.error("[auth] Email de réinitialisation non envoyé :", e instanceof Error ? e.message : e)
  }
}

/**
 * L175 — lien de connexion par e-mail (centre de formation gratuit).
 * Même règle que le mot de passe oublié : aucune erreur n'est renvoyée (elle n'apparaîtrait que pour
 * certaines adresses). Un compte créé ainsi n'a AUCUNE entreprise : il ne voit aucune donnée de tenant.
 */
export async function sendMagicLinkEmail({ email, url }: { email: string; url: string }) {
  try {
    const brand = siteConfig.brand.name
    const { subject, html } = magicLinkEmail({ url, businessName: brand })
    const res = await sendEmail({ to: email, subject, html, fromName: brand })
    if (!res.ok && !res.skipped) console.error("[auth] Lien de connexion non envoyé")
  } catch (e) {
    console.error("[auth] Lien de connexion non envoyé :", e instanceof Error ? e.message : e)
  }
}

/**
 * L178 — inscription avec une adresse déjà connue : Better Auth répond comme un succès sans rien envoyer.
 * Un compte créé par lien de connexion n'a pas de mot de passe : sans cet e-mail, la personne reste bloquée.
 */
export async function sendAccountExistsEmail(
  { user }: { user: { email: string; name?: string | null } },
  request?: Request,
) {
  try {
    const brand = siteConfig.brand.name
    const base = process.env.BETTER_AUTH_URL || new URL(request!.url).origin
    const url = new URL("/admin/mot-de-passe-oublie", base).toString()
    const { subject, html } = accountExistsEmail({ url, name: user.name, businessName: brand })
    const res = await sendEmail({ to: user.email, subject, html, fromName: brand })
    if (!res.ok && !res.skipped) console.error("[auth] E-mail « compte existant » non envoyé")
  } catch (e) {
    console.error("[auth] E-mail « compte existant » non envoyé :", e instanceof Error ? e.message : e)
  }
}

/** Durée du lien de connexion par e-mail : 15 minutes, usage unique (Better Auth consomme le jeton). */
export const MAGIC_LINK_TTL_SECONDS = 60 * 15

/**
 * Configuration Better Auth (authentification email + mot de passe).
 *
 * Utilisée pour :
 *  - le dashboard administrateur (le professionnel),
 *  - plus tard, l'espace client optionnel.
 *
 * Le même Pool PostgreSQL que Drizzle est réutilisé (une seule connexion).
 */
export const authOptions = {
  database: pool,
  // On ne fige `baseURL` que si elle est explicitement fournie. Sinon Better
  // Auth la déduit de la requête entrante — indispensable derrière le proxy
  // d'aperçu v0 (domaines *.vercel.run / *.vusercontent.net) et sur le futur
  // domaine personnalisé du professionnel, sans configuration.
  ...(process.env.BETTER_AUTH_URL ? { baseURL: process.env.BETTER_AUTH_URL } : {}),
  emailAndPassword: {
    enabled: true,
    // Inscription publique ouverte : n'importe qui peut créer un compte, mais
    // l'adresse email doit être confirmée avant de pouvoir se connecter.
    requireEmailVerification: true,
    autoSignIn: true,
    // Mot de passe oublié : flux natif Better Auth (jeton à usage unique, 1 h),
    // puis toutes les sessions de l'utilisateur sont supprimées.
    sendResetPassword: sendResetPasswordEmail,
    resetPasswordTokenExpiresIn: 60 * 60,
    revokeSessionsOnPasswordReset: true,
    onExistingUserSignUp: sendAccountExistsEmail,
  },
  // Route HTTP fermée : le lien de connexion ne part que par `requestFormationLink`, limité en débit.
  disabledPaths: ["/sign-in/magic-link"],
  emailVerification: {
    // Envoi automatique du lien de confirmation à l'inscription.
    sendOnSignUp: true,
    // Connexion automatique une fois l'email confirmé (atterrissage sur /admin).
    autoSignInAfterVerification: true,
    expiresIn: 60 * 60 * 24, // lien valable 24h
    sendVerificationEmail: async ({ user: u, url }) => {
      // Coordonnées de l'entreprise pour l'expéditeur / le pied de page.
      const settings = await getSettings().catch(() => null)
      const businessName = settings?.businessName || "DetailFlow"
      const { subject, html } = verificationEmail({
        url,
        name: u.name,
        businessName,
        businessEmail: settings?.businessEmail,
        businessPhone: settings?.businessPhone,
      })
      await sendEmail({ to: u.email, subject, html, fromName: businessName })
    },
  },
  // `trustedOrigins` est une fonction : l'app admin et son API d'auth sont
  // TOUJOURS servies depuis le même hôte. On fait donc confiance à toute
  // requête strictement same-origin (origin.host === host de la requête),
  // quel que soit le domaine (aperçu v0, *.vercel.app, domaine client custom).
  // On ajoute aussi les origines connues via variables d'environnement.
  trustedOrigins: async (request) => {
    const origins = new Set<string>(["http://localhost:3000", "http://127.0.0.1:3000"])
    if (process.env.V0_RUNTIME_URL) origins.add(process.env.V0_RUNTIME_URL)
    if (process.env.BETTER_AUTH_URL) origins.add(process.env.BETTER_AUTH_URL)
    if (process.env.VERCEL_URL) origins.add(`https://${process.env.VERCEL_URL}`)
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
      origins.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
    }
    // App multi-tenant servie sur le domaine racine ET tout sous-domaine
    // d'entreprise ({slug}.detailflow.fr). On fait donc confiance à l'apex,
    // au www et à tous les sous-domaines (wildcard supporté par Better Auth),
    // pour que connexion/inscription/callback fonctionnent quel que soit l'hôte.
    const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim()
    if (root) {
      origins.add(`https://${root}`)
      origins.add(`https://www.${root}`)
      origins.add(`https://*.${root}`)
    }
    try {
      const origin = request?.headers.get("origin")
      const host = request?.headers.get("host")
      if (origin && host && new URL(origin).host === host) {
        origins.add(origin)
      }
    } catch {
      // origin non parsable : on ignore, la liste statique s'applique.
    }
    return Array.from(origins)
  },
  plugins: [
    magicLink({
      expiresIn: MAGIC_LINK_TTL_SECONDS,
      sendMagicLink: async ({ email, url }) => {
        await sendMagicLinkEmail({ email, url })
      },
    }),
  ],
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 jours
    updateAge: 60 * 60 * 24, // 1 jour
  },
  ...(process.env.NODE_ENV === "development"
    ? {
        advanced: {
          // En dev, l'aperçu v0 est affiché dans une iframe cross-site. Pour
          // que le navigateur accepte ET renvoie le cookie de session, il faut :
          //  - sameSite: "none" + secure    → autorisé en contexte cross-site,
          //  - partitioned: true (CHIPS)    → requis par Chrome depuis le blocage
          //    des cookies tiers, sinon le cookie est purement ignoré dans l'iframe.
          // En production (domaine propre du professionnel, same-origin), ces
          // réglages ne s'appliquent pas : Better Auth utilise SameSite=Lax.
          defaultCookieAttributes: {
            sameSite: "none" as const,
            secure: true,
            partitioned: true,
          },
        },
      }
    : {}),
} satisfies BetterAuthOptions

export const auth = betterAuth(authOptions)
