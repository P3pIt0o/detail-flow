/**
 * L127 — Flow : publication des avant/après sur un réseau social (Instagram API with Instagram Login).
 * Fichier PUR (aucun import serveur) : constantes et lecture de configuration.
 * Aucune valeur secrète en dur : tout vient des variables d'environnement.
 */

export const SOCIAL_PROVIDER = "instagram" as const

/** Version de l'API Meta : constante UNIQUE (connexion Instagram et connexion unifiée). */
export const META_GRAPH_VERSION = "v21.0"

export const OAUTH_AUTHORIZE_URL = "https://www.instagram.com/oauth/authorize"
export const OAUTH_TOKEN_URL = "https://api.instagram.com/oauth/access_token"
export const GRAPH_ROOT = "https://graph.instagram.com"
export const GRAPH_API_BASE = `${GRAPH_ROOT}/${META_GRAPH_VERSION}`
export const OAUTH_SCOPES = ["instagram_business_basic", "instagram_business_content_publish"] as const

/**
 * L133 — connexion « unifiée » (Facebook Login for Business + identifiant de configuration), imposée
 * par Meta aux nouvelles applications. Active seulement si META_LOGIN_CONFIG_ID est défini.
 */
export const FB_DIALOG_URL = `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`
export const FB_GRAPH_API_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`
export const FB_TOKEN_URL = `${FB_GRAPH_API_BASE}/oauth/access_token`
/** Choix du compte en attente (plusieurs comptes reliés) : cookie chiffré, 10 min, 10 comptes max. */
export const PICK_COOKIE = "flow_social_pick"
export const PICK_COOKIE_PATH = "/admin/flow/instagram"
export const PICK_TTL_MS = 10 * 60 * 1000
export const MAX_PICK_ACCOUNTS = 10

/** Créneau du soir (heure locale de l'entreprise). */
export const EVENING_SLOT = { hour: 18, minute: 30 } as const

/** Erreur passagère : 3 essais au total, 30 min d'écart. */
export const MAX_ATTEMPTS = 3
export const RETRY_DELAY_MS = 30 * 60 * 1000
/** Publication restée « en cours » plus longtemps : jamais renvoyée seule (risque de doublon). */
export const STUCK_AFTER_MS = 15 * 60 * 1000
/** Renouvellement du jeton quand il expire dans moins de 7 jours (et qu'il a plus de 24 h). */
export const REFRESH_BEFORE_MS = 7 * 24 * 60 * 60 * 1000
export const MIN_TOKEN_AGE_FOR_REFRESH_MS = 24 * 60 * 60 * 1000
/** Adresse signée par laquelle le réseau lit les images. */
export const MEDIA_URL_TTL_MS = 60 * 60 * 1000
/** Durée de validité du `state` OAuth. */
export const STATE_TTL_MS = 10 * 60 * 1000
export const MAX_CAPTION_LENGTH = 2200
export const MAX_PHOTOS = 2
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024
/** Cookie anti-CSRF du retour OAuth (httpOnly, durée de vie courte). */
export const OAUTH_COOKIE = "flow_social_oauth"

export type SocialFormat = "square" | "portrait"
export const SOCIAL_FORMATS: Record<SocialFormat, { width: number; height: number }> = {
  square: { width: 1080, height: 1080 },
  portrait: { width: 1080, height: 1350 },
}

type Env = Record<string, string | undefined>

export type LoginMode = "instagram" | "unified"
export type MetaConfig = {
  appId: string
  appSecret: string
  siteUrl: string
  /** L133 : présent seulement si META_LOGIN_CONFIG_ID est défini (connexion unifiée). */
  loginConfigId?: string
}

/** L133 : "unified" si un identifiant de configuration est défini, sinon connexion Instagram de L127. */
export function getLoginMode(cfg: { loginConfigId?: string | null } | null | undefined): LoginMode {
  return cfg?.loginConfigId ? "unified" : "instagram"
}

/** Adresse publique du site, sans « / » final (null si absente ou invalide). */
export function getSiteUrl(env: Env = process.env): string | null {
  const raw = env.NEXT_PUBLIC_SITE_URL?.trim()
  if (!raw) return null
  try {
    const u = new URL(raw)
    if (u.protocol !== "https:" && u.protocol !== "http:") return null
    return u.origin
  } catch {
    return null
  }
}

/** Configuration complète, ou null : sans elle, rien n'est appelé (bouton désactivé, routes et cron sans effet). */
export function getMetaConfig(env: Env = process.env): MetaConfig | null {
  const appId = env.META_APP_ID?.trim()
  const appSecret = env.META_APP_SECRET?.trim()
  const siteUrl = getSiteUrl(env)
  if (!appId || !appSecret || !siteUrl) return null
  const loginConfigId = env.META_LOGIN_CONFIG_ID?.trim()
  // Sans identifiant : forme de L127 strictement inchangée.
  return loginConfigId ? { appId, appSecret, siteUrl, loginConfigId } : { appId, appSecret, siteUrl }
}

export function isSocialPublishingConfigured(env: Env = process.env): boolean {
  return getMetaConfig(env) !== null
}

export function callbackUrl(siteUrl: string): string {
  return `${siteUrl}/api/flow/instagram/callback`
}
