import { createHmac, timingSafeEqual } from "node:crypto"
import { resolvePublicBaseUrl } from "@/lib/notifications/runtime"

/**
 * L110 — désinscription en un clic du conseil du jour par e-mail.
 *
 * Le lien porte `c` (entreprise), `u` (utilisateur) et `t` (jeton HMAC lié aux
 * deux, signé avec le secret serveur). Rien n'est stocké : la route revérifie
 * la signature. Préfixe propre au coach : un jeton d'un autre système (avis,
 * Flow) ne vaut pas ici. Le secret et le jeton ne sont jamais journalisés.
 */

type Env = Record<string, string | undefined>

function payload(companyId: number, userId: string): string {
  return `coach-opt-out:${companyId}:${userId}`
}

export function makeCoachOptOutToken(companyId: number, userId: string, secret: string): string {
  return createHmac("sha256", secret).update(payload(companyId, userId)).digest("base64url").slice(0, 32)
}

export function verifyCoachOptOutToken(companyId: number, userId: string, token: string | null | undefined, secret: string): boolean {
  if (typeof token !== "string" || !token || !secret) return false
  const a = Buffer.from(makeCoachOptOutToken(companyId, userId, secret))
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** URL de désinscription, ou `null` (secret ou origine HTTPS absents : pas d'e-mail). */
export function buildCoachUnsubscribeUrl(companyId: number, userId: string, env: Env = process.env): string | null {
  const secret = env.BETTER_AUTH_SECRET
  const base = resolvePublicBaseUrl(env)
  if (!secret || !secret.trim() || !base || !userId || !Number.isInteger(companyId) || companyId <= 0) return null
  const params = new URLSearchParams({ c: String(companyId), u: userId, t: makeCoachOptOutToken(companyId, userId, secret) })
  return `${base}/api/coach/unsubscribe?${params.toString()}`
}

/** Lien signé valide → entreprise et utilisateur ; sinon null. */
export function parseCoachUnsubscribeLink(url: URL, secret: string | undefined): { companyId: number; userId: string } | null {
  const companyId = Number(url.searchParams.get("c"))
  const userId = (url.searchParams.get("u") ?? "").trim()
  const token = url.searchParams.get("t")
  if (!secret || !Number.isInteger(companyId) || companyId <= 0 || !userId || userId.length > 200 || !token) return null
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(token)) return null
  if (!verifyCoachOptOutToken(companyId, userId, token, secret)) return null
  return { companyId, userId }
}
