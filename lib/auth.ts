import { createHash } from "node:crypto"
import { betterAuth, type BetterAuthOptions } from "better-auth"
import { magicLink } from "better-auth/plugins/magic-link"
import { pool } from "@/lib/db"
import { getSettings } from "@/lib/booking/queries"
import { sendEmail } from "@/lib/email/send"
import { magicLinkEmail, partnerLinkEmail, resetPasswordEmail, verificationEmail } from "@/lib/email/templates"
import { findPartnerByEmail, markLinkFailed } from "@/lib/shop/partner"
import { siteConfig } from "@/config/site"
import { fallbackOrigin } from "@/lib/formation/seo"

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
    // Appel direct `auth.api` sans `BETTER_AUTH_URL` : Better Auth rend un chemin relatif, mort dans un e-mail.
    const link = url.startsWith("/") ? `${fallbackOrigin()}/api/auth${url}` : url
    const { subject, html } = resetPasswordEmail({ url: link, name: user.name, businessName: brand })
    const res = await sendEmail({ to: user.email, subject, html, fromName: brand })
    // Le détail (pouvant contenir l'adresse) est déjà tracé par sendEmail.
    if (!res.ok && !res.skipped) console.error("[auth] Email de réinitialisation non envoyé")
  } catch (e) {
    console.error("[auth] Email de réinitialisation non envoyé :", e instanceof Error ? e.message : e)
  }
}

/**
 * L172 — lien de connexion de l'espace partenaire. Envoyé seulement à un compte
 * partenaire ; ne lève jamais (la réponse ne doit rien révéler).
 */
export async function sendPartnerLink({ email, url }: { email: string; url: string }) {
  try {
    const found = await findPartnerByEmail(email)
    if (!found) return
    const brand = siteConfig.brand.name
    const { subject, html } = partnerLinkEmail({ url, name: found.name, partnerName: found.partnerName, businessName: brand })
    const res = await sendEmail({ to: email.toLowerCase(), subject, html, fromName: brand })
    if (!res.ok) {
      markLinkFailed(email.toLowerCase())
      if (!res.skipped) console.error("[auth] Lien partenaire non envoyé")
    }
  } catch (e) {
    markLinkFailed(email.toLowerCase())
    console.error("[auth] Lien partenaire non envoyé :", e instanceof Error ? e.message : e)
  }
}

/**
 * Case « Ticket » cochée : le retour demandé est `/formation/ticket`, qui inscrit. L'e-mail propose alors deux
 * boutons : « Ouvrir » (connexion, n'inscrit pas) et « Confirmer » (inscrit). « Confirmer » vise directement la
 * page signée, sans le jeton de connexion à usage unique : il marche même après « Ouvrir ».
 */
function magicLinkUrls(url: string): { url: string; ticketUrl?: string } {
  const open = new URL(url)
  const callback = open.searchParams.get("callbackURL")
  if (!callback?.startsWith("/formation/ticket?")) return { url }
  open.searchParams.set("callbackURL", "/formation")
  return { url: open.toString(), ticketUrl: new URL(callback, open.origin).toString() }
}

/**
 * L175 — lien de connexion par e-mail (centre de formation gratuit).
 * Même règle que le mot de passe oublié : aucune erreur n'est renvoyée (elle n'apparaîtrait que pour
 * certaines adresses). Un compte créé ainsi n'a AUCUNE entreprise : il ne voit aucune donnée de tenant.
 */
export async function sendMagicLinkEmail({ email, url }: { email: string; url: string }) {
  try {
    const brand = siteConfig.brand.name
    const { subject, html } = magicLinkEmail({ ...magicLinkUrls(url), businessName: brand })
    const res = await sendEmail({ to: email, subject, html, fromName: brand })
    if (!res.ok && !res.skipped) console.error("[auth] Lien de connexion non envoyé")
  } catch (e) {
    console.error("[auth] Lien de connexion non envoyé :", e instanceof Error ? e.message : e)
  }
}

/**
 * Le lien envoyé ne suit jamais l'hôte de la requête (un domaine d'entreprise pourrait capter le jeton) :
 * origine de `BETTER_AUTH_URL`, sinon adresse de repli fixe. Chemin et paramètres inchangés.
 */
export function pinMagicLinkOrigin(url: string): string {
  const origin = new URL(process.env.BETTER_AUTH_URL || fallbackOrigin()).origin
  const link = new URL(url, origin)
  return new URL(`${link.pathname}${link.search}`, origin).toString()
}

/** Durée du lien de connexion par e-mail : 15 minutes, usage unique (Better Auth consomme le jeton). */
export const MAGIC_LINK_TTL_SECONDS = 60 * 15

/** Anti-abus des liens de connexion : seuils techniques, comptés en base (partagés entre instances). */
export const MAGIC_LINK_LIMITS = {
  email: { max: 3, minutes: 15 },
  ip: { max: 10, minutes: 60 },
} as const

type Query = (text: string, values: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>
const poolQuery: Query = (text, values) => pool.query(text, values)

/**
 * Autorise (ou non) l'envoi d'un lien. Appliqué dans `sendMagicLink` : couvre à la fois la route publique
 * `/api/auth/sign-in/magic-link` et l'action serveur. Seules des empreintes (SHA-256) sont stockées.
 * En cas d'erreur (table absente…), aucun envoi : mieux vaut un lien manqué qu'un envoi illimité.
 */
export async function allowMagicLink(email: string, ip: string | null, query: Query = poolQuery): Promise<boolean> {
  const keys: Array<{ key: string; max: number; minutes: number }> = []
  if (ip) keys.push({ key: `ip:${ip}`, ...MAGIC_LINK_LIMITS.ip })
  keys.push({ key: `email:${email.trim().toLowerCase()}`, ...MAGIC_LINK_LIMITS.email })
  try {
    await query(`DELETE FROM formation_link_requests WHERE "createdAt" < now() - interval '1 day'`, [])
    // Insérer puis compter reste sûr en parallèle ; une demande refusée est retirée, elle ne prolonge pas le blocage.
    const added: unknown[] = []
    for (const k of keys) {
      const hash = createHash("sha256").update(k.key).digest("hex")
      const row = await query(`INSERT INTO formation_link_requests ("keyHash") VALUES ($1) RETURNING id`, [hash])
      added.push(row.rows[0]?.id)
      const res = await query(
        `SELECT count(*)::int AS n FROM formation_link_requests WHERE "keyHash" = $1 AND "createdAt" > now() - make_interval(mins => $2)`,
        [hash, k.minutes],
      )
      if (Number(res.rows[0]?.n ?? 0) > k.max) {
        await query(`DELETE FROM formation_link_requests WHERE id = ANY($1)`, [added])
        return false
      }
    }
    return true
  } catch (e) {
    console.error("[auth] Limite des liens de connexion indisponible :", e instanceof Error ? e.message : e)
    return false
  }
}

/** Adresse IP de la requête (première de `x-forwarded-for`), pour la limite d'envoi. */
function clientIp(headers?: Headers): string | null {
  return headers?.get("x-forwarded-for")?.split(",")[0]?.trim() || null
}

/**
 * Inscription par mot de passe avec une adresse qui existe déjà SANS mot de passe (compte créé par le lien de la
 * formation) : Better Auth répond un faux succès sans rien envoyer. On envoie alors le lien pour créer le mot de
 * passe. Un compte qui a déjà un mot de passe garde le comportement actuel (aucun e-mail).
 * Même limite que les liens de connexion : « Renvoyer l'email » ne permet pas d'envois illimités.
 */
export async function sendPasswordSetupIfNoPassword(
  existing: { id: string; email: string },
  sendLink: (email: string) => Promise<unknown>,
  query: Query = poolQuery,
  ip: string | null = null,
): Promise<void> {
  try {
    const res = await query(`SELECT 1 FROM account WHERE "userId" = $1 AND "providerId" = 'credential' LIMIT 1`, [existing.id])
    if (res.rows.length === 0 && (await allowMagicLink(existing.email, ip, query))) await sendLink(existing.email)
  } catch (e) {
    console.error("[auth] Lien de création de mot de passe non envoyé :", e instanceof Error ? e.message : e)
  }
}

/** Adresse prouvée par le lien de réinitialisation. Ne lève jamais : Better Auth révoque les sessions ensuite. */
export async function markEmailVerified(userId: string, query: Query = poolQuery): Promise<void> {
  try {
    await query(`UPDATE "user" SET "emailVerified" = true WHERE id = $1`, [userId])
  } catch (e) {
    console.error("[auth] Adresse non marquée vérifiée :", e instanceof Error ? e.message : e)
  }
}

/**
 * L172 — le lien vise l'espace partenaire (`/partenaire`, pas la vitrine `/partenaires`).
 * Un seul plugin de lien de connexion (L175 + L172) : même durée, même limite d'envoi ; l'e-mail dépend du retour demandé.
 */
export function isPartnerSpaceLink(url: string): boolean {
  try {
    const callback = new URL(url).searchParams.get("callbackURL") ?? ""
    const path = callback.startsWith("/") ? callback : new URL(callback).pathname
    return path === "/partenaire" || path.startsWith("/partenaire/") || path.startsWith("/partenaire?")
  } catch {
    return false
  }
}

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
    // L175 — compte créé par le lien de la formation (sans mot de passe) qui s'inscrit sur DetailFlow.
    onExistingUserSignUp: async ({ user: u }, request): Promise<void> => {
      await sendPasswordSetupIfNoPassword(
        u,
        (email) => auth.api.requestPasswordReset({ body: { email, redirectTo: "/admin/reinitialiser" }, headers: request?.headers }),
        poolQuery,
        clientIp(request?.headers),
      )
    },
    // Le lien de réinitialisation reçu par e-mail prouve que l'adresse appartient bien à la personne.
    onPasswordReset: async ({ user: u }): Promise<void> => {
      await markEmailVerified(u.id)
    },
  },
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
      storeToken: "hashed",
      sendMagicLink: async ({ email, url }, ctx) => {
        const h = ctx?.headers ?? ctx?.request?.headers
        const ip = clientIp(h)
        const link = pinMagicLinkOrigin(url)
        // L172 : limite atteinte → l'invitation du super-admin doit être signalée « non envoyée ».
        if (!(await allowMagicLink(email, ip))) return void (isPartnerSpaceLink(link) && markLinkFailed(email.toLowerCase()))
        // L172 : lien demandé depuis l'espace partenaire → e-mail partenaire, envoyé aux seuls comptes partenaires.
        if (isPartnerSpaceLink(link)) await sendPartnerLink({ email, url: link })
        else await sendMagicLinkEmail({ email, url: link })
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
