import "server-only"
import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign } from "node:crypto"
import { isAllowedPushEndpoint } from "@/lib/push/types"

/**
 * L123 — envoi Web Push sans dépendance : chiffrement aes128gcm (RFC 8291) et
 * identification du serveur par jeton VAPID (RFC 8292), avec `node:crypto`.
 * Vérifié par le vecteur de test de la RFC 8291 (tests/l123-web-push.test.ts).
 */

export type VapidConfig = { publicKey: string; privateKey: string; subject: string }
export type PushTarget = { endpoint: string; p256dh: string; auth: string }

const RECORD_SIZE = 4096
const TTL_SECONDS = 24 * 3600
// Court : l'envoi est attendu dans le webhook Stripe (revue L123), qui doit répondre vite.
const TIMEOUT_MS = 4000

function hmac(key: Buffer, data: Buffer): Buffer {
  return createHmac("sha256", key).update(data).digest()
}

/** Clés VAPID depuis l'environnement ; null si absentes ou mal formées (rien n'est envoyé). */
export function getVapidConfig(env: Record<string, string | undefined> = process.env): VapidConfig | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim()
  const privateKey = env.VAPID_PRIVATE_KEY?.trim()
  const subject = env.VAPID_SUBJECT?.trim()
  if (!publicKey || !privateKey || !subject) return null
  if (!/^(mailto:|https:\/\/)/.test(subject)) return null
  const pub = Buffer.from(publicKey, "base64url")
  const priv = Buffer.from(privateKey, "base64url")
  if (pub.length !== 65 || pub[0] !== 0x04 || priv.length !== 32) return null
  return { publicKey, privateKey, subject }
}

/** Clé publique seule (non secrète), transmise au navigateur pour s'abonner. */
export function getVapidPublicKey(): string | null {
  return getVapidConfig()?.publicKey ?? null
}

/** Chiffre un message pour un navigateur (un seul enregistrement aes128gcm). */
export function encryptPayload(
  plaintext: Buffer,
  uaPublic: Buffer,
  authSecret: Buffer,
  opts: { salt?: Buffer; asPrivateKey?: Buffer } = {},
): Buffer {
  const salt = opts.salt ?? randomBytes(16)
  const ecdh = createECDH("prime256v1")
  if (opts.asPrivateKey) ecdh.setPrivateKey(opts.asPrivateKey)
  else ecdh.generateKeys()
  const asPublic = ecdh.getPublicKey()
  const ecdhSecret = ecdh.computeSecret(uaPublic)

  const prkKey = hmac(authSecret, ecdhSecret)
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])])
  const ikm = hmac(prkKey, keyInfo)
  const prk = hmac(salt, ikm)
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16)
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12)

  const cipher = createCipheriv("aes-128-gcm", cek, nonce)
  const ciphertext = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final()])
  const tag = cipher.getAuthTag()

  const header = Buffer.alloc(21)
  salt.copy(header, 0)
  header.writeUInt32BE(RECORD_SIZE, 16)
  header[20] = asPublic.length
  return Buffer.concat([header, asPublic, ciphertext, tag])
}

/** En-tête `Authorization: vapid t=<jeton>, k=<clé publique>`. */
export function buildVapidAuthorization(endpoint: string, vapid: VapidConfig, nowSec = Math.floor(Date.now() / 1000)): string {
  const pub = Buffer.from(vapid.publicKey, "base64url")
  const key = createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: vapid.privateKey,
      x: pub.subarray(1, 33).toString("base64url"),
      y: pub.subarray(33, 65).toString("base64url"),
    },
    format: "jwk",
  })
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url")
  const unsigned = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({
    aud: new URL(endpoint).origin,
    exp: nowSec + 12 * 3600,
    sub: vapid.subject,
  })}`
  const signature = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")
  return `vapid t=${unsigned}.${signature}, k=${vapid.publicKey}`
}

/**
 * Envoie un message à un appareil. Ne lève jamais : statut HTTP du service
 * d'envoi, ou 0 (adresse refusée, erreur réseau, délai dépassé).
 */
export async function sendWebPush(
  target: PushTarget,
  payload: unknown,
  vapid: VapidConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<{ status: number }> {
  if (!isAllowedPushEndpoint(target.endpoint)) return { status: 0 }
  try {
    const body = encryptPayload(
      Buffer.from(JSON.stringify(payload)),
      Buffer.from(target.p256dh, "base64url"),
      Buffer.from(target.auth, "base64url"),
    )
    const res = await fetchImpl(target.endpoint, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        Authorization: buildVapidAuthorization(target.endpoint, vapid),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(TTL_SECONDS),
        Urgency: "high",
      },
      body: new Uint8Array(body),
    })
    return { status: res.status }
  } catch {
    return { status: 0 }
  }
}
