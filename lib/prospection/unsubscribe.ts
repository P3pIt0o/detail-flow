import { createHmac, timingSafeEqual } from "node:crypto"
import { resolvePublicBaseUrl } from "@/lib/notifications/runtime"

/**
 * L121 — désinscription des relances de prospection (modèle L130).
 *
 * Le lien porte `c` (entreprise), `k` (e-mail normalisé) et `t` (jeton HMAC lié
 * aux deux, signé avec le secret serveur). Rien n'est stocké : la route
 * revérifie la signature. Préfixe propre à la prospection : un jeton Flow ou
 * d'avis ne vaut pas ici (et inversement). Jamais de log du jeton ni de l'e-mail.
 */

type Env = Record<string, string | undefined>

export function normalizeProspectEmail(v: string | null | undefined): string {
  return (v ?? "").trim().toLowerCase()
}

function payload(companyId: number, email: string): string {
  return `prospect-opt-out:${companyId}:${email}`
}

export function makeProspectOptOutToken(companyId: number, email: string, secret: string): string {
  return createHmac("sha256", secret).update(payload(companyId, email)).digest("base64url").slice(0, 32)
}

export function verifyProspectOptOutToken(companyId: number, email: string, token: string | null | undefined, secret: string): boolean {
  if (typeof token !== "string" || !token || !secret) return false
  const a = Buffer.from(makeProspectOptOutToken(companyId, email, secret))
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** URL de désinscription, ou `null` (secret ou origine HTTPS absents : pas d'envoi). */
export function buildProspectUnsubscribeUrl(companyId: number, email: string, env: Env = process.env): string | null {
  const secret = env.BETTER_AUTH_SECRET
  const base = resolvePublicBaseUrl(env)
  const key = normalizeProspectEmail(email)
  if (!secret || !secret.trim() || !base || !key || !Number.isInteger(companyId) || companyId <= 0) return null
  const params = new URLSearchParams({ c: String(companyId), k: key, t: makeProspectOptOutToken(companyId, key, secret) })
  return `${base}/api/prospects/unsubscribe?${params.toString()}`
}
