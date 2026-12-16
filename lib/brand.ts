/**
 * Marque et domaines d'envoi (fichier PUR). La prospection de Flow part d'un
 * sous-domaine DÉDIÉ (`FLOW_OUTREACH_DOMAIN`), jamais du domaine des e-mails de
 * réservation : sans lui, aucun e-mail de prospection ne part.
 */

type Env = Record<string, string | undefined>

/** Icônes de la marque DetailFlow (v2, générées par scripts/generate-brand-icons.mjs). Jamais les logos des tenants. */
export const BRAND_ASSETS = {
  icon192: "/brand/icon-192-v2.png",
  icon512: "/brand/icon-512-v2.png",
  iconMaskable512: "/brand/icon-maskable-512-v2.png",
  appleTouch180: "/brand/apple-touch-180-v2.png",
  favicon16: "/brand/favicon-16-v2.png",
  favicon32: "/brand/favicon-32-v2.png",
  favicon48: "/brand/favicon-48-v2.png",
  logo512: "/brand/logo-512-v2.png",
  og: "/brand/og-1200x630-v2.png",
} as const

const HOSTNAME = /^(?=.{4,200}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/

export function outreachDomain(env: Env = process.env): string | null {
  const domain = (env.FLOW_OUTREACH_DOMAIN ?? "").trim().toLowerCase()
  if (!HOSTNAME.test(domain)) return null
  const booking = (env.EMAIL_FROM ?? "").split("@").pop()?.replace(/>\s*$/, "").trim().toLowerCase()
  return booking === domain ? null : domain
}

export function outreachFromAddress(env: Env = process.env): string | null {
  const domain = outreachDomain(env)
  return domain ? `flow@${domain}` : null
}

/** Marque de la plateforme, affichée discrètement dans les parcours des detailers (L108). */
export const PLATFORM_BRAND_NAME = "DetailFlow"

/** L190 : compte Instagram officiel de la plateforme (balisage de l'accueil). */
export const INSTAGRAM_URL = "https://www.instagram.com/detailfl0w/"

/** Pied du lien de réservation et du widget : seule mention de la plateforme, sans lien. */
export const BOOKING_POWERED_BY = `Réservation propulsée par ${PLATFORM_BRAND_NAME}`
