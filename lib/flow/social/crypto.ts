import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto"

/**
 * L127 — chiffrement des jetons et signatures de Flow.
 * Clés dérivées (HKDF-SHA256) de BETTER_AUTH_SECRET, une par usage : aucune nouvelle variable.
 * Changer ce secret rend les jetons illisibles : le pro doit reconnecter son compte.
 */

type Env = Record<string, string | undefined>
export type KeyPurpose = "token" | "state" | "media"

function deriveKey(purpose: KeyPurpose, env: Env): Buffer {
  const secret = env.BETTER_AUTH_SECRET
  if (!secret) throw new Error("BETTER_AUTH_SECRET manquant")
  return Buffer.from(hkdfSync("sha256", secret, "flow-social-v1", `flow-social:${purpose}`, 32))
}

/** AES-256-GCM : « v1.<iv>.<tag>.<chiffré> » en base64url. */
export function encryptSecret(plain: string, env: Env = process.env): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", deriveKey("token", env), iv)
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".")
}

/** Déchiffre ; null si absent, altéré ou clé différente (ne lève jamais). */
export function decryptSecret(blob: string | null | undefined, env: Env = process.env): string | null {
  if (!blob || typeof blob !== "string") return null
  const parts = blob.split(".")
  if (parts.length !== 4 || parts[0] !== "v1") return null
  try {
    const [, iv, tag, ct] = parts
    const decipher = createDecipheriv("aes-256-gcm", deriveKey("token", env), Buffer.from(iv, "base64url"))
    decipher.setAuthTag(Buffer.from(tag, "base64url"))
    return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8")
  } catch {
    return null
  }
}

export function hmac(purpose: KeyPurpose, payload: string, env: Env = process.env): string {
  return createHmac("sha256", deriveKey(purpose, env)).update(payload).digest("base64url")
}

/** Comparaison à temps constant (longueurs différentes = faux). */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export function randomNonce(): string {
  return randomBytes(18).toString("base64url")
}
