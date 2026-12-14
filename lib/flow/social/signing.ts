import { MEDIA_URL_TTL_MS, STATE_TTL_MS } from "./config"
import { hmac, safeEqual } from "./crypto"
import { isPlatformMediaPath, mediaCompanyId } from "./media-path"
import { isSlot, type PlatformSlot } from "@/lib/platform-social/model"

/**
 * L127 — `state` OAuth signé (entreprise, utilisateur, nonce du cookie, expiration)
 * et adresses d'image signées et temporaires (lues par le réseau social).
 */

type Env = Record<string, string | undefined>

/** `tenant` : paramètre `?tenant=` du départ (assistance super-admin, plusieurs entreprises), rendu au retour. */
export type OAuthState = {
  companyId: number
  userId: string
  nonce: string
  exp: number
  tenant: string | null
  /** L182 — connexion d'un compte de la plateforme : alors `companyId` vaut 0 (aucune entreprise). */
  platform?: PlatformSlot
}

const TENANT_RE = /^[a-z0-9][a-z0-9-]{0,62}$/i

/** Valeur `?tenant=` acceptée dans le `state` (forme simple), sinon null. */
export function cleanTenantParam(value: unknown): string | null {
  return typeof value === "string" && TENANT_RE.test(value) ? value : null
}

export function createOAuthState(
  input: { companyId: number; userId: string; nonce: string; now: Date; tenant?: string | null; platform?: PlatformSlot },
  env: Env = process.env,
): string {
  const tenant = cleanTenantParam(input.tenant)
  const payload = Buffer.from(
    JSON.stringify({
      c: input.companyId,
      u: input.userId,
      n: input.nonce,
      exp: input.now.getTime() + STATE_TTL_MS,
      ...(tenant ? { t: tenant } : {}),
      ...(input.platform ? { p: input.platform } : {}),
    }),
  ).toString("base64url")
  return `${payload}.${hmac("state", payload, env)}`
}

/** null si absent, malformé, falsifié ou expiré (ne lève jamais). */
export function verifyOAuthState(token: string | null | undefined, now: Date, env: Env = process.env): OAuthState | null {
  if (!token || typeof token !== "string" || token.length > 1024) return null
  const dot = token.indexOf(".")
  if (dot <= 0) return null
  const payload = token.slice(0, dot)
  const sig = token.slice(dot + 1)
  let expected: string
  try {
    expected = hmac("state", payload, env)
  } catch {
    return null
  }
  if (!safeEqual(sig, expected)) return null
  try {
    const d = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>
    if (typeof d.c !== "number" || !Number.isInteger(d.c) || typeof d.u !== "string" || typeof d.n !== "string" || typeof d.exp !== "number") {
      return null
    }
    if (now.getTime() > d.exp) return null
    // Emplacement plateforme ⇔ aucune entreprise : jamais les deux.
    const platform = isSlot(d.p) ? d.p : null
    if ((d.c === 0) !== (platform !== null) || (d.p !== undefined && !platform)) return null
    return { companyId: d.c, userId: d.u, nonce: d.n, exp: d.exp, tenant: cleanTenantParam(d.t), ...(platform ? { platform } : {}) }
  } catch {
    return null
  }
}

function mediaPayload(pathname: string, exp: number): string {
  return `${pathname}|${exp}`
}

/** Adresse publique signée d'une photo (valable 1 h). */
export function signedMediaUrl(siteUrl: string, pathname: string, now: Date, env: Env = process.env): string {
  const exp = now.getTime() + MEDIA_URL_TTL_MS
  const s = hmac("media", mediaPayload(pathname, exp), env)
  const q = new URLSearchParams({ p: pathname, e: String(exp), s })
  return `${siteUrl}/api/flow/social/media?${q.toString()}`
}

/** Signature, expiration et forme du chemin ; false sinon. */
export function verifyMediaRequest(
  input: { p: string | null; e: string | null; s: string | null },
  now: Date,
  env: Env = process.env,
): boolean {
  const { p, e, s } = input
  if (!p || !e || !s || !/^\d{1,15}$/.test(e)) return false
  if (mediaCompanyId(p) === null && !isPlatformMediaPath(p)) return false
  const exp = Number(e)
  if (now.getTime() > exp) return false
  try {
    return safeEqual(s, hmac("media", mediaPayload(p, exp), env))
  } catch {
    return false
  }
}
