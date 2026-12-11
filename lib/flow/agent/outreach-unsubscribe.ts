/** L137 — lien de désinscription de la prospection : empreinte de l'adresse + signature. */
import { createHmac, timingSafeEqual } from "node:crypto"
import { resolvePublicBaseUrl } from "@/lib/notifications/runtime"

type Env = Record<string, string | undefined>

const sign = (hash: string, secret: string) => createHmac("sha256", secret).update(`flow-outreach-opt-out:${hash}`).digest("base64url").slice(0, 32)

export function verifyOutreachToken(hash: string | null, token: string | null, env: Env = process.env): hash is string {
  const secret = env.BETTER_AUTH_SECRET?.trim() ? env.BETTER_AUTH_SECRET : null
  if (!secret || !hash || !token || !/^[0-9a-f]{64}$/.test(hash)) return false
  const a = Buffer.from(sign(hash, secret))
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** `null` (secret ou origine HTTPS absents) : aucun e-mail ne part. */
export function outreachUnsubscribeUrl(hash: string, env: Env = process.env): string | null {
  const secret = env.BETTER_AUTH_SECRET?.trim() ? env.BETTER_AUTH_SECRET : null
  const base = resolvePublicBaseUrl(env)
  return secret && base ? `${base}/api/flow/outreach/unsubscribe?${new URLSearchParams({ h: hash, t: sign(hash, secret) })}` : null
}
