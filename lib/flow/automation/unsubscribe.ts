import { createHmac, timingSafeEqual } from "node:crypto"
import { resolvePublicBaseUrl } from "@/lib/notifications/runtime"

/**
 * Désinscription des relances et offres Flow (L130).
 *
 * Le lien porte `c` (entreprise), `k` (clé du contact : e-mail normalisé ou
 * « tel:<mobile> ») et `t` (jeton HMAC lié aux deux, signé avec le secret
 * serveur). Rien n'est stocké : la route revérifie la signature. Préfixe
 * distinct des demandes d'avis : un jeton d'un système ne vaut pas pour l'autre.
 * Le secret et le jeton ne sont jamais journalisés.
 */

type Env = Record<string, string | undefined>

function payload(companyId: number, contact: string): string {
  return `flow-opt-out:${companyId}:${contact}`
}

export function makeFlowOptOutToken(companyId: number, contact: string, secret: string): string {
  return createHmac("sha256", secret).update(payload(companyId, contact)).digest("base64url").slice(0, 32)
}

export function verifyFlowOptOutToken(companyId: number, contact: string, token: string | null | undefined, secret: string): boolean {
  if (typeof token !== "string" || !token || !secret) return false
  const a = Buffer.from(makeFlowOptOutToken(companyId, contact, secret))
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** URL de désinscription, ou `null` (secret ou origine HTTPS absents : pas d'envoi). */
export function buildFlowUnsubscribeUrl(companyId: number, contact: string, env: Env = process.env): string | null {
  const secret = env.BETTER_AUTH_SECRET
  const base = resolvePublicBaseUrl(env)
  if (!secret || !secret.trim() || !base || !contact || !Number.isInteger(companyId) || companyId <= 0) return null
  const params = new URLSearchParams({ c: String(companyId), k: contact, t: makeFlowOptOutToken(companyId, contact, secret) })
  return `${base}/api/flow/unsubscribe?${params.toString()}`
}
