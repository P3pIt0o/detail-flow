import { beforeEach, describe, expect, it } from "vitest"
import { decryptSecret, encryptSecret } from "@/lib/flow/social/crypto"
import { createOAuthState, signedMediaUrl, verifyMediaRequest, verifyOAuthState } from "@/lib/flow/social/signing"
import { isCompanyMediaPath, mediaCompanyId, mediaPrefix } from "@/lib/flow/social/media-path"
import { MEDIA_URL_TTL_MS, STATE_TTL_MS } from "@/lib/flow/social/config"

/** L127 — jetons chiffrés, `state` OAuth signé, adresses d'image signées, chemins des photos. */

const NOW = new Date("2026-11-29T10:00:00Z")

beforeEach(() => {
  process.env.BETTER_AUTH_SECRET = "secret-de-test-l127-assez-long"
})

describe("L127 — jeton chiffré", () => {
  it("aller-retour, jamais en clair, IV différent à chaque fois", () => {
    const a = encryptSecret("IGQ-jeton-ultra-secret")
    const b = encryptSecret("IGQ-jeton-ultra-secret")
    expect(a).not.toContain("IGQ-jeton-ultra-secret")
    expect(a).not.toBe(b)
    expect(decryptSecret(a)).toBe("IGQ-jeton-ultra-secret")
  })

  it("altération détectée : null, jamais d'exception", () => {
    const a = encryptSecret("jeton")
    const parts = a.split(".")
    const ct = Buffer.from(parts[3], "base64url")
    ct[0] ^= 1
    parts[3] = ct.toString("base64url")
    expect(decryptSecret(parts.join("."))).toBeNull()
    expect(decryptSecret("v1.x.y")).toBeNull()
    expect(decryptSecret("")).toBeNull()
    expect(decryptSecret(null)).toBeNull()
  })

  it("autre secret serveur : illisible (reconnexion nécessaire)", () => {
    const a = encryptSecret("jeton")
    expect(decryptSecret(a, { BETTER_AUTH_SECRET: "un-autre-secret" })).toBeNull()
  })
})

describe("L127 — state OAuth signé", () => {
  const base = { companyId: 1, userId: "u1", nonce: "n1", now: NOW }

  it("valide : renvoie entreprise, utilisateur, nonce", () => {
    const s = verifyOAuthState(createOAuthState(base), NOW)
    expect(s).toMatchObject({ companyId: 1, userId: "u1", nonce: "n1" })
  })

  it("falsifié (entreprise changée dans le contenu) : refusé", () => {
    const token = createOAuthState(base)
    const [, sig] = token.split(".")
    const forged = Buffer.from(JSON.stringify({ c: 2, u: "u1", n: "n1", exp: NOW.getTime() + 60000 })).toString("base64url")
    expect(verifyOAuthState(`${forged}.${sig}`, NOW)).toBeNull()
    expect(verifyOAuthState("abc", NOW)).toBeNull()
    expect(verifyOAuthState(null, NOW)).toBeNull()
  })

  it("expiré : refusé", () => {
    const token = createOAuthState(base)
    expect(verifyOAuthState(token, new Date(NOW.getTime() + STATE_TTL_MS + 1))).toBeNull()
  })

  it("signé avec un autre secret : refusé", () => {
    const token = createOAuthState(base, { BETTER_AUTH_SECRET: "autre" })
    expect(verifyOAuthState(token, NOW)).toBeNull()
  })
})

describe("L127 — adresse d'image signée", () => {
  const path = `${mediaPrefix(7)}1700000000-before-abc.jpg`

  it("valide pendant 1 h", () => {
    const url = new URL(signedMediaUrl("https://site.test", path, NOW))
    expect(url.pathname).toBe("/api/flow/social/media")
    const q = { p: url.searchParams.get("p"), e: url.searchParams.get("e"), s: url.searchParams.get("s") }
    expect(verifyMediaRequest(q, NOW)).toBe(true)
    expect(verifyMediaRequest(q, new Date(NOW.getTime() + MEDIA_URL_TTL_MS + 1))).toBe(false)
  })

  it("signature fausse, chemin changé ou expiration prolongée : refusé", () => {
    const url = new URL(signedMediaUrl("https://site.test", path, NOW))
    const p = url.searchParams.get("p")
    const e = url.searchParams.get("e")!
    const s = url.searchParams.get("s")!
    expect(verifyMediaRequest({ p, e, s: s.slice(0, -2) + "xx" }, NOW)).toBe(false)
    expect(verifyMediaRequest({ p: `${mediaPrefix(8)}1700000000-before-abc.jpg`, e, s }, NOW)).toBe(false)
    expect(verifyMediaRequest({ p, e: String(Number(e) + 1000), s }, NOW)).toBe(false)
    expect(verifyMediaRequest({ p, e, s: null }, NOW)).toBe(false)
  })

  it("autre fichier privé (logo, facture) : jamais servi même signé", () => {
    const url = new URL(signedMediaUrl("https://site.test", "invoices/company-7-x.pdf", NOW))
    const q = { p: url.searchParams.get("p"), e: url.searchParams.get("e"), s: url.searchParams.get("s") }
    expect(verifyMediaRequest(q, NOW)).toBe(false)
  })
})

describe("L127 — chemins des photos", () => {
  it("appartenance stricte à l'entreprise", () => {
    expect(isCompanyMediaPath(7, "flow-social/company-7-abc.jpg")).toBe(true)
    expect(isCompanyMediaPath(7, "flow-social/company-77-abc.jpg")).toBe(false)
    expect(isCompanyMediaPath(7, "flow-social/company-8-abc.jpg")).toBe(false)
    expect(isCompanyMediaPath(7, "flow-social/company-7-../x.jpg")).toBe(false)
    expect(isCompanyMediaPath(7, "photo-gallery/company-7-abc.jpg")).toBe(false)
    expect(mediaCompanyId("flow-social/company-12-a.jpg")).toBe(12)
  })
})
