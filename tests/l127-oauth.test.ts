import { beforeEach, describe, expect, it, vi } from "vitest"
import { completeOAuth, type OAuthDeps } from "@/lib/flow/social/oauth"
import { createOAuthState } from "@/lib/flow/social/signing"
import { createProviderClient } from "@/lib/flow/social/meta-client"
import { decryptSecret, encryptSecret } from "@/lib/flow/social/crypto"

/** L127 — retour de connexion : state falsifié, expiré, d'une autre entreprise ; jeton chiffré. */

process.env.BETTER_AUTH_SECRET = "secret-de-test-l127-assez-long"
const NOW = new Date("2026-11-29T10:00:00Z")
const REDIRECT = "https://site.test/api/flow/instagram/callback"

function metaOk() {
  const fetch = vi.fn(async (url: string) => {
    if (url.includes("api.instagram.com/oauth/access_token")) return Response.json({ access_token: "SHORT", user_id: 42 })
    if (url.includes("ig_exchange_token")) return Response.json({ access_token: "LONG-TOKEN", expires_in: 5184000 })
    if (url.includes("/me?")) return Response.json({ user_id: "42", username: "atelier_a" })
    return new Response("{}", { status: 404 })
  })
  return { fetch, client: createProviderClient({ appId: "app", appSecret: "app-secret", fetch }) }
}

function setup() {
  const meta = metaOk()
  const saveAccount = vi.fn(async () => {})
  const deps: OAuthDeps = { client: meta.client, encrypt: (p) => encryptSecret(p), saveAccount }
  return { meta, saveAccount, deps }
}

const member = { companyId: 1, userId: "u1" }
const state = (over: Partial<{ companyId: number; userId: string; nonce: string; now: Date }> = {}) =>
  createOAuthState({ companyId: 1, userId: "u1", nonce: "nonce-1", now: NOW, ...over })
const input = (over: Record<string, unknown> = {}) => ({
  code: "CODE",
  state: state(),
  error: null,
  cookieNonce: "nonce-1",
  member,
  redirectUri: REDIRECT,
  now: NOW,
  ...over,
})

beforeEach(() => {
  process.env.BETTER_AUTH_SECRET = "secret-de-test-l127-assez-long"
})

describe("L127 — connexion OAuth", () => {
  it("succès : jeton long échangé, stocké CHIFFRÉ pour l'entreprise du membre", async () => {
    const { deps, saveAccount } = setup()
    expect(await completeOAuth(input(), deps)).toEqual({ ok: true, username: "atelier_a" })
    expect(saveAccount).toHaveBeenCalledTimes(1)
    const saved = (saveAccount.mock.calls[0] as unknown as [Record<string, unknown>])[0]
    expect(saved).toMatchObject({ companyId: 1, providerUserId: "42", username: "atelier_a", connectedByUserId: "u1" })
    expect(String(saved.tokenCiphertext)).not.toContain("LONG-TOKEN")
    expect(decryptSecret(String(saved.tokenCiphertext))).toBe("LONG-TOKEN")
    expect((saved.expiresAt as Date).getTime()).toBe(NOW.getTime() + 5184000 * 1000)
  })

  it.each([
    ["state falsifié", { state: state().slice(0, -3) + "abc" }],
    ["state expiré", { now: new Date(NOW.getTime() + 11 * 60 * 1000) }],
    ["state absent", { state: null }],
    ["cookie anti-CSRF absent", { cookieNonce: null }],
    ["cookie anti-CSRF différent", { cookieNonce: "autre" }],
  ])("%s : refusé, aucun appel, rien d'enregistré", async (_l, over) => {
    const { deps, saveAccount, meta } = setup()
    expect(await completeOAuth(input(over), deps)).toEqual({ ok: false, reason: "state" })
    expect(meta.fetch).not.toHaveBeenCalled()
    expect(saveAccount).not.toHaveBeenCalled()
  })

  it("state d'une autre entreprise (B rejoue le lien de A) : refusé", async () => {
    const { deps, saveAccount, meta } = setup()
    const res = await completeOAuth(input({ member: { companyId: 2, userId: "u1" } }), deps)
    expect(res).toEqual({ ok: false, reason: "company" })
    expect(meta.fetch).not.toHaveBeenCalled()
    expect(saveAccount).not.toHaveBeenCalled()
  })

  it("state d'un autre utilisateur : refusé", async () => {
    const { deps, saveAccount } = setup()
    expect(await completeOAuth(input({ state: state({ userId: "u2" }) }), deps)).toEqual({ ok: false, reason: "company" })
    expect(saveAccount).not.toHaveBeenCalled()
  })

  it("le pro refuse chez Instagram : message clair, rien d'enregistré", async () => {
    const { deps, saveAccount } = setup()
    expect(await completeOAuth(input({ code: null, error: "access_denied" }), deps)).toEqual({ ok: false, reason: "denied" })
    expect(saveAccount).not.toHaveBeenCalled()
  })

  it("Instagram en erreur (compte non professionnel…) : « provider », rien d'enregistré", async () => {
    const saveAccount = vi.fn(async () => {})
    const client = createProviderClient({
      appId: "app",
      appSecret: "app-secret",
      fetch: async () => new Response(JSON.stringify({ error: { code: 400 } }), { status: 400 }),
    })
    expect(await completeOAuth(input(), { client, encrypt: (p) => p, saveAccount })).toEqual({ ok: false, reason: "provider" })
    expect(saveAccount).not.toHaveBeenCalled()
  })

  it("adresse d'autorisation : droits demandés, state transmis, pas de secret", () => {
    const { client } = metaOk()
    const url = new URL(client.authorizeUrl({ redirectUri: REDIRECT, state: "S" }))
    expect(url.searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_content_publish")
    expect(url.searchParams.get("state")).toBe("S")
    expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT)
    expect(url.toString()).not.toContain("app-secret")
  })
})
