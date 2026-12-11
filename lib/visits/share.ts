import "server-only"
import { createHmac, timingSafeEqual } from "node:crypto"
import { tenantPublicPathUrl } from "@/lib/tenant-shared"
import { sharedVisitPhotos } from "@/lib/visits/store"
import { SHARE_TTL_DAYS } from "@/lib/visits/rules"

/**
 * L160 — lien signé vers les photos d'UNE visite (HMAC du secret serveur, aucun jeton
 * stocké). Le lien ne suffit pas : chaque lecture revérifie que l'envoi est activé.
 */
export const SHARE_TTL_SECONDS = SHARE_TTL_DAYS * 86_400

const sign = (payload: string, secret: string) => createHmac("sha256", secret).update(`visit-photos:v1:${payload}`).digest("base64url")

export function makeShareToken(companyId: number, bookingId: number, expiresAt: number, secret: string): string {
  const payload = `${companyId}.${bookingId}.${expiresAt}`
  return `${payload}.${sign(payload, secret)}`
}

/** Visite désignée par un jeton authentique et non expiré ; null sinon. */
export function readShareToken(token: unknown, secret: string | undefined, now: Date): { companyId: number; bookingId: number } | null {
  if (!secret?.trim() || typeof token !== "string" || token.length > 200) return null
  const m = /^(\d{1,10})\.(\d{1,10})\.(\d{1,12})\.([A-Za-z0-9_-]+)$/.exec(token)
  if (!m) return null
  const expected = Buffer.from(sign(`${m[1]}.${m[2]}.${m[3]}`, secret))
  const given = Buffer.from(m[4])
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  if (Number(m[3]) * 1000 <= now.getTime()) return null
  return { companyId: Number(m[1]), bookingId: Number(m[2]) }
}

/** Adresse publique HTTPS de la page client ; null sans secret ou sans domaine public. */
export function buildVisitShareUrl(companyId: number, bookingId: number, slug: string, now: Date = new Date()): string | null {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret?.trim() || !slug) return null
  const token = makeShareToken(companyId, bookingId, Math.floor(now.getTime() / 1000) + SHARE_TTL_SECONDS, secret)
  const url = tenantPublicPathUrl(`/photos-visite?t=${token}`, slug, process.env.NEXT_PUBLIC_ROOT_DOMAIN)
  return url.startsWith("https://") ? url : null
}

/**
 * Lien à joindre à un e-mail : seulement si l'envoi est activé pour la visite et qu'elle
 * a des photos. Ne lève jamais (un échec ne bloque pas l'e-mail, qui part sans photos).
 */
export async function visitShareLink(companyId: number, bookingId: number, slug: string | null): Promise<string | null> {
  try {
    const url = slug ? buildVisitShareUrl(companyId, bookingId, slug) : null
    if (!url) return null
    return (await sharedVisitPhotos(companyId, bookingId)).length ? url : null
  } catch {
    console.error("[visit] share_link_error", { companyId, bookingId })
    return null
  }
}
