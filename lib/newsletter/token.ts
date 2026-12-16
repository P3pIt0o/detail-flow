import { createHmac, timingSafeEqual } from "node:crypto"

/**
 * L109 — Jeton de désinscription propre à la newsletter.
 *
 * Clé dérivée de BETTER_AUTH_SECRET avec une étiquette dédiée (séparation de
 * domaine) : un jeton newsletter ne vaut rien ailleurs et réciproquement.
 * Sans secret → aucun jeton (et donc aucun envoi : voir send.ts).
 * Format : base64url(e-mail) "." base64url(HMAC-SHA256). Pas d'expiration :
 * un lien de désinscription doit fonctionner indéfiniment.
 */

const LABEL = "detailflow:newsletter-unsubscribe:v1"

function key(secret: string | undefined = process.env.BETTER_AUTH_SECRET): Buffer | null {
  if (!secret || secret.length < 16) return null
  return createHmac("sha256", secret).update(LABEL).digest()
}

function sign(email: string, k: Buffer): Buffer {
  return createHmac("sha256", k).update(email).digest()
}

/* L168 — lien « Oui, remplis-les pour moi » : étiquette distincte (un jeton de
 * désinscription n'y vaut rien, et réciproquement), valable 30 jours. */
const FILL_LABEL = "detailflow:relance-fill-request:v1"
export const FILL_TOKEN_DAYS = 30

function fillSignature(payload: string, secret: string | undefined = process.env.BETTER_AUTH_SECRET): Buffer | null {
  if (!secret || secret.length < 16) return null
  return createHmac("sha256", createHmac("sha256", secret).update(FILL_LABEL).digest()).update(payload).digest()
}

export function createFillToken(companyId: number, now: Date = new Date()): string | null {
  const payload = `${companyId}.${now.getTime() + FILL_TOKEN_DAYS * 86_400_000}`
  const signature = fillSignature(payload)
  return signature ? `${payload}.${signature.toString("base64url")}` : null
}

/** Entreprise portée par un jeton valide et non expiré, sinon null. */
export function verifyFillToken(token: string | null | undefined, now: Date = new Date()): number | null {
  if (typeof token !== "string" || token.length > 200) return null
  const match = /^([1-9]\d{0,9})\.(\d{1,16})\.([A-Za-z0-9_-]+)$/.exec(token)
  if (!match) return null
  const expected = fillSignature(`${match[1]}.${match[2]}`)
  const received = Buffer.from(match[3], "base64url")
  if (!expected || received.length !== expected.length || !timingSafeEqual(received, expected)) return null
  return Number(match[2]) > now.getTime() ? Number(match[1]) : null
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function hasUnsubscribeSecret(secret?: string): boolean {
  return key(secret ?? process.env.BETTER_AUTH_SECRET) !== null
}

export function createUnsubscribeToken(email: string, secret?: string): string | null {
  const k = key(secret ?? process.env.BETTER_AUTH_SECRET)
  if (!k) return null
  const e = normalizeEmail(email)
  return `${Buffer.from(e, "utf8").toString("base64url")}.${sign(e, k).toString("base64url")}`
}

/** E-mail porté par un jeton valide, sinon null (falsifié, tronqué, sans secret). */
export function verifyUnsubscribeToken(token: string | null | undefined, secret?: string): string | null {
  const k = key(secret ?? process.env.BETTER_AUTH_SECRET)
  if (!k || typeof token !== "string" || token.length > 600) return null
  const parts = token.split(".")
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null
  let email: string
  try {
    email = Buffer.from(parts[0], "base64url").toString("utf8")
  } catch {
    return null
  }
  if (!email || email !== normalizeEmail(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null
  const expected = sign(email, k)
  const received = Buffer.from(parts[1], "base64url")
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null
  return email
}
