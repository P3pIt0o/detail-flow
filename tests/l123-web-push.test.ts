import { createECDH, createHmac, createDecipheriv, createPublicKey, verify } from "node:crypto"
import { describe, expect, it, vi } from "vitest"
import {
  buildVapidAuthorization,
  encryptPayload,
  getVapidConfig,
  sendWebPush,
} from "@/lib/push/web-push"

/** L123 — envoi des notifications écrit avec node:crypto (RFC 8291 / RFC 8292). */

const b = (s: string) => Buffer.from(s, "base64url")

// RFC 8291, annexe A.
const V = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  uaPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
}

/** Déchiffrement indépendant côté « navigateur » (contre-vérification). */
function decrypt(body: Buffer, uaPrivate: Buffer, uaPublic: Buffer, auth: Buffer): string {
  const salt = body.subarray(0, 16)
  const idlen = body[20]
  const asPublic = body.subarray(21, 21 + idlen)
  const ct = body.subarray(21 + idlen)
  const ecdh = createECDH("prime256v1")
  ecdh.setPrivateKey(uaPrivate)
  const secret = ecdh.computeSecret(asPublic)
  const hmac = (k: Buffer, d: Buffer) => createHmac("sha256", k).update(d).digest()
  const prkKey = hmac(auth, secret)
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])]))
  const prk = hmac(salt, ikm)
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16)
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12)
  const d = createDecipheriv("aes-128-gcm", cek, nonce)
  d.setAuthTag(ct.subarray(ct.length - 16))
  const out = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()])
  expect(out[out.length - 1]).toBe(2)
  return out.subarray(0, out.length - 1).toString("utf8")
}

describe("chiffrement aes128gcm (RFC 8291)", () => {
  it("reproduit le vecteur de test de la RFC 8291", () => {
    const out = encryptPayload(Buffer.from(V.plaintext), b(V.uaPublic), b(V.auth), {
      salt: b(V.salt),
      asPrivateKey: b(V.asPrivate),
    })
    expect(out.toString("base64url")).toBe(V.body)
  })

  it("se déchiffre avec la clé du navigateur (sel et clé éphémère aléatoires)", () => {
    const out = encryptPayload(Buffer.from("Nouvelle réservation"), b(V.uaPublic), b(V.auth))
    expect(out.subarray(0, 16).equals(b(V.salt))).toBe(false)
    expect(decrypt(out, b(V.uaPrivate), b(V.uaPublic), b(V.auth))).toBe("Nouvelle réservation")
  })
})

function makeVapid() {
  const ecdh = createECDH("prime256v1")
  ecdh.generateKeys()
  return {
    publicKey: ecdh.getPublicKey().toString("base64url"),
    privateKey: ecdh.getPrivateKey().toString("base64url"),
    subject: "mailto:contact@detailflow.fr",
  }
}

describe("jeton VAPID (RFC 8292)", () => {
  it("est vérifiable avec la clé publique, audience = origine du service", () => {
    const vapid = makeVapid()
    const header = buildVapidAuthorization("https://fcm.googleapis.com/fcm/send/abc", vapid, 1_000_000)
    const m = /^vapid t=([^,]+), k=(.+)$/.exec(header)
    expect(m).not.toBeNull()
    const [h, p, s] = m![1].split(".")
    expect(m![2]).toBe(vapid.publicKey)
    expect(JSON.parse(b(h).toString())).toEqual({ typ: "JWT", alg: "ES256" })
    const claims = JSON.parse(b(p).toString())
    expect(claims.aud).toBe("https://fcm.googleapis.com")
    expect(claims.sub).toBe(vapid.subject)
    expect(claims.exp).toBe(1_000_000 + 12 * 3600)
    const pub = b(vapid.publicKey)
    const key = createPublicKey({
      key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") },
      format: "jwk",
    })
    expect(verify("sha256", Buffer.from(`${h}.${p}`), { key, dsaEncoding: "ieee-p1363" }, b(s))).toBe(true)
  })
})

describe("configuration VAPID", () => {
  it("absente ou invalide → null (rien n'est envoyé)", () => {
    expect(getVapidConfig({})).toBeNull()
    expect(getVapidConfig({ VAPID_PUBLIC_KEY: "x", VAPID_PRIVATE_KEY: "y", VAPID_SUBJECT: "mailto:a@b.fr" })).toBeNull()
    const v = makeVapid()
    expect(getVapidConfig({ VAPID_PUBLIC_KEY: v.publicKey, VAPID_PRIVATE_KEY: v.privateKey, VAPID_SUBJECT: "ftp://x" })).toBeNull()
    expect(
      getVapidConfig({ VAPID_PUBLIC_KEY: v.publicKey, VAPID_PRIVATE_KEY: v.privateKey, VAPID_SUBJECT: "mailto:a@b.fr" }),
    ).toEqual({ publicKey: v.publicKey, privateKey: v.privateKey, subject: "mailto:a@b.fr" })
  })
})

describe("sendWebPush", () => {
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: V.uaPublic, auth: V.auth }

  it("POST chiffré, sans suivre de redirection, statut renvoyé", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 201 }))
    const res = await sendWebPush(sub, { title: "t" }, makeVapid(), fetchImpl as unknown as typeof fetch)
    expect(res).toEqual({ status: 201 })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(sub.endpoint)
    expect(init.method).toBe("POST")
    expect(init.redirect).toBe("manual")
    const headers = init.headers as Record<string, string>
    expect(headers["Content-Encoding"]).toBe("aes128gcm")
    expect(headers.TTL).toBeDefined()
    expect(headers.Authorization).toMatch(/^vapid t=/)
    const body = Buffer.from(init.body as Uint8Array)
    expect(JSON.parse(decrypt(body, b(V.uaPrivate), b(V.uaPublic), b(V.auth)))).toEqual({ title: "t" })
  })

  it("refuse une adresse hors liste sans appel réseau", async () => {
    const fetchImpl = vi.fn()
    const res = await sendWebPush(
      { ...sub, endpoint: "https://169.254.169.254/latest" },
      { title: "t" },
      makeVapid(),
      fetchImpl as unknown as typeof fetch,
    )
    expect(res.status).toBe(0)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("erreur réseau → statut 0, jamais d'exception", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNRESET")
    })
    await expect(sendWebPush(sub, { title: "t" }, makeVapid(), fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      status: 0,
    })
  })
})
