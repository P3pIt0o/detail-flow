import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  FB_GRAPH_API_BASE,
  getLoginMode,
  getMetaConfig,
  META_GRAPH_VERSION,
  MAX_PICK_ACCOUNTS,
  PICK_TTL_MS,
} from "@/lib/flow/social/config"
import { createProviderClient } from "@/lib/flow/social/meta-client"
import { completeOAuth, type OAuthDeps } from "@/lib/flow/social/oauth"
import { finalizePick, openPick, sealPick } from "@/lib/flow/social/pick"
import { createOAuthState } from "@/lib/flow/social/signing"
import { decryptSecret, encryptSecret } from "@/lib/flow/social/crypto"
import {
  publishPost,
  refreshAccountToken,
  type ConnectedAccount,
  type PublisherDeps,
} from "@/lib/flow/social/publisher"
import { CONNECT_ERRORS, connectErrorMessage } from "@/lib/flow/social/messages"

/** L133 — connexion « unifiée » Meta (Facebook Login for Business + config_id). API Meta simulée. */

const SECRET = "secret-de-test-l133-assez-long"
process.env.BETTER_AUTH_SECRET = SECRET
const NOW = new Date("2026-11-29T10:00:00Z")
const REDIRECT = "https://site.test/api/flow/instagram/callback"
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")

beforeEach(() => {
  process.env.BETTER_AUTH_SECRET = SECRET
})

type Call = { url: string; method: string; body: URLSearchParams | null }

function fakeMeta(script: (c: Call) => { status?: number; body: unknown } | null, unified = true) {
  const calls: Call[] = []
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call = {
      url,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? new URLSearchParams(init.body) : null,
    }
    calls.push(call)
    const r = script(call) ?? { status: 404, body: { error: { code: 100 } } }
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 })
  })
  const client = createProviderClient({
    appId: "app",
    appSecret: "app-secret",
    loginConfigId: unified ? "cfg-123" : null,
    fetch,
  })
  return { calls, fetch, client }
}

describe("L133 — configuration", () => {
  const base = { META_APP_ID: "app", META_APP_SECRET: "s", NEXT_PUBLIC_SITE_URL: "https://site.test" }
  it("META_LOGIN_CONFIG_ID défini → mode unifié", () => {
    const cfg = getMetaConfig({ ...base, META_LOGIN_CONFIG_ID: " cfg-1 " })
    expect(cfg).toMatchObject({ loginConfigId: "cfg-1" })
    expect(getLoginMode(cfg)).toBe("unified")
  })
  it.each([["absent", undefined], ["vide", ""], ["espaces", "   "]])("%s → connexion Instagram (L127)", (_l, v) => {
    const cfg = getMetaConfig({ ...base, META_LOGIN_CONFIG_ID: v })
    expect(cfg).toEqual({ appId: "app", appSecret: "s", siteUrl: "https://site.test" })
    expect(getLoginMode(cfg)).toBe("instagram")
  })
  it("version d'API dans une constante unique", () => {
    expect(META_GRAPH_VERSION).toBe("v21.0")
    expect(FB_GRAPH_API_BASE).toBe("https://graph.facebook.com/v21.0")
  })
  it(".env.example documente la variable (serveur uniquement)", () => {
    const env = read(".env.example")
    expect(env).toMatch(/^META_LOGIN_CONFIG_ID=""$/m)
    expect(env).not.toMatch(/NEXT_PUBLIC_META_LOGIN_CONFIG_ID/)
  })
})

describe("L133 — adresse de connexion", () => {
  it("unifiée : dialogue Facebook avec config_id, sans scope ni secret", () => {
    const { client } = fakeMeta(() => null)
    const u = new URL(client.authorizeUrl({ redirectUri: REDIRECT, state: "ST" }))
    expect(`${u.origin}${u.pathname}`).toBe("https://www.facebook.com/v21.0/dialog/oauth")
    expect(u.searchParams.get("client_id")).toBe("app")
    expect(u.searchParams.get("config_id")).toBe("cfg-123")
    expect(u.searchParams.get("redirect_uri")).toBe(REDIRECT)
    expect(u.searchParams.get("response_type")).toBe("code")
    expect(u.searchParams.get("state")).toBe("ST")
    expect(u.searchParams.has("scope")).toBe(false)
    expect(u.toString()).not.toContain("app-secret")
  })
  it("sans config_id : adresse Instagram de L127 identique", () => {
    const { client } = fakeMeta(() => null, false)
    const u = new URL(client.authorizeUrl({ redirectUri: REDIRECT, state: "ST" }))
    expect(`${u.origin}${u.pathname}`).toBe("https://www.instagram.com/oauth/authorize")
    expect(u.searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_content_publish")
    expect(u.searchParams.has("config_id")).toBe(false)
  })
})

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

function unifiedSetup(accounts: unknown[], tokenBody: Record<string, unknown> = { access_token: "SYS-TOKEN" }) {
  const meta = fakeMeta((c) => {
    if (c.url.startsWith("https://graph.facebook.com/v21.0/oauth/access_token")) return { body: tokenBody }
    if (c.url.startsWith("https://graph.facebook.com/v21.0/me/assigned_instagram_accounts")) return { body: { data: accounts } }
    return null
  })
  const saveAccount = vi.fn(async () => {})
  const deps: OAuthDeps = { client: meta.client, encrypt: (p) => encryptSecret(p), saveAccount }
  return { meta, saveAccount, deps }
}

describe("L133 — échange du code (unifié)", () => {
  it("un compte : relié directement, jeton chiffré, expiration vide", async () => {
    const { meta, saveAccount, deps } = unifiedSetup([{ id: "17841", username: "atelier_a" }])
    expect(await completeOAuth(input(), deps)).toEqual({ ok: true, username: "atelier_a" })
    const tokenCall = meta.calls[0]
    const tu = new URL(tokenCall.url)
    expect(tu.searchParams.get("redirect_uri")).toBe(REDIRECT)
    expect(tu.searchParams.get("code")).toBe("CODE")
    expect(tu.searchParams.get("client_id")).toBe("app")
    expect(meta.calls[1].url).toContain("fields=id%2Cusername")
    expect(meta.calls.some((c) => c.url.includes("instagram.com"))).toBe(false)
    const saved = (saveAccount.mock.calls[0] as unknown as [Record<string, unknown>])[0]
    expect(saved).toMatchObject({ companyId: 1, providerUserId: "17841", username: "atelier_a", connectedByUserId: "u1", expiresAt: null })
    expect(String(saved.tokenCiphertext)).not.toContain("SYS-TOKEN")
    expect(decryptSecret(String(saved.tokenCiphertext))).toBe("SYS-TOKEN")
  })

  it("expires_in renvoyé : expiration gardée", async () => {
    const { saveAccount, deps } = unifiedSetup([{ id: "1", username: "a" }], { access_token: "T", expires_in: 3600 })
    await completeOAuth(input(), deps)
    const saved = (saveAccount.mock.calls[0] as unknown as [Record<string, unknown>])[0]
    expect((saved.expiresAt as Date).getTime()).toBe(NOW.getTime() + 3600 * 1000)
  })

  it("plusieurs comptes : résultat « choisir », rien d'enregistré", async () => {
    const { saveAccount, deps } = unifiedSetup([
      { id: "1", username: "a" },
      { id: "2", username: "b" },
    ])
    const r = await completeOAuth(input(), deps)
    expect(r).toMatchObject({ ok: true, choose: { accounts: [{ id: "1", username: "a" }, { id: "2", username: "b" }], accessToken: "SYS-TOKEN", expiresAt: null } })
    expect(saveAccount).not.toHaveBeenCalled()
  })

  it("plus de 10 comptes : liste bornée", async () => {
    const many = Array.from({ length: 15 }, (_, i) => ({ id: String(i), username: `u${i}` }))
    const { deps } = unifiedSetup(many)
    const r = await completeOAuth(input(), deps)
    expect("choose" in r && r.choose.accounts.length).toBe(MAX_PICK_ACCOUNTS)
  })

  it("aucun compte : no_account, message clair", async () => {
    const { saveAccount, deps } = unifiedSetup([])
    expect(await completeOAuth(input(), deps)).toEqual({ ok: false, reason: "no_account" })
    expect(saveAccount).not.toHaveBeenCalled()
    expect(CONNECT_ERRORS.no_account).toMatch(/Aucun compte Instagram professionnel/)
    expect(CONNECT_ERRORS.pick).toMatch(/expiré/)
  })

  it("erreur Meta : provider", async () => {
    const meta = fakeMeta(() => ({ status: 400, body: { error: { code: 100 } } }))
    const saveAccount = vi.fn(async () => {})
    const r = await completeOAuth(input(), { client: meta.client, encrypt: (p) => encryptSecret(p), saveAccount })
    expect(r).toEqual({ ok: false, reason: "provider" })
    expect(saveAccount).not.toHaveBeenCalled()
  })

  it.each([
    ["state falsifié", { state: state().slice(0, -3) + "abc" }, "state"],
    ["state expiré", { now: new Date(NOW.getTime() + 11 * 60 * 1000) }, "state"],
    ["cookie différent", { cookieNonce: "autre" }, "state"],
    ["autre entreprise (B rejoue le lien de A)", { member: { companyId: 2, userId: "u1" } }, "company"],
  ])("%s : refusé, aucun appel Meta", async (_l, over, reason) => {
    const { meta, saveAccount, deps } = unifiedSetup([{ id: "1", username: "a" }])
    expect(await completeOAuth(input(over), deps)).toEqual({ ok: false, reason })
    expect(meta.fetch).not.toHaveBeenCalled()
    expect(saveAccount).not.toHaveBeenCalled()
  })
})

describe("L133 — choix du compte en attente (cookie chiffré)", () => {
  const accounts = [
    { id: "1", username: "a" },
    { id: "2", username: "b" },
  ]
  const seal = (over: Partial<Parameters<typeof sealPick>[0]> = {}) =>
    sealPick({ companyId: 1, userId: "u1", accessToken: "SYS-TOKEN", expiresAt: null, accounts, now: NOW, ...over })

  function finalize(cookie: string | null, m = member, id = "2", now = NOW) {
    const saveAccount = vi.fn(async () => {})
    const p = finalizePick(
      { cookie, member: m, providerUserId: id, now },
      { encrypt: (x) => encryptSecret(x), saveAccount },
    )
    return { p, saveAccount }
  }

  it("chiffré : le jeton n'apparaît pas en clair ; lisible avec la bonne clé", () => {
    const c = seal()
    expect(c).not.toContain("SYS-TOKEN")
    expect(Buffer.from(c.split(".").pop() ?? "", "base64url").toString("utf8")).not.toContain("SYS-TOKEN")
    expect(openPick(c, NOW)).toMatchObject({ companyId: 1, userId: "u1", accounts })
  })

  it("liste bornée à 10 au scellement", () => {
    const many = Array.from({ length: 15 }, (_, i) => ({ id: String(i), username: `u${i}` }))
    expect(openPick(seal({ accounts: many }), NOW)?.accounts).toHaveLength(MAX_PICK_ACCOUNTS)
  })

  it("choix valide : enregistré pour l'entreprise du membre, jeton chiffré", async () => {
    const { p, saveAccount } = finalize(seal())
    expect(await p).toEqual({ ok: true, username: "b" })
    const saved = (saveAccount.mock.calls[0] as unknown as [Record<string, unknown>])[0]
    expect(saved).toMatchObject({ companyId: 1, providerUserId: "2", username: "b", connectedByUserId: "u1", expiresAt: null })
    expect(decryptSecret(String(saved.tokenCiphertext))).toBe("SYS-TOKEN")
  })

  it.each([
    ["absent", () => null, member, "2", NOW],
    ["expiré", () => seal(), member, "2", new Date(NOW.getTime() + PICK_TTL_MS + 1000)],
    ["altéré", () => seal().slice(0, -4) + "AAAA", member, "2", NOW],
    ["jeton stocké mis à la place", () => encryptSecret("SYS-TOKEN"), member, "2", NOW],
    ["autre entreprise (tenant B ne relie pas le choix de A)", () => seal(), { companyId: 2, userId: "u1" }, "2", NOW],
    ["autre utilisateur", () => seal(), { companyId: 1, userId: "u2" }, "2", NOW],
    ["id hors liste", () => seal(), member, "999", NOW],
  ])("%s : refusé, rien d'enregistré", async (_l, mk, m, id, now) => {
    const { p, saveAccount } = finalize(mk(), m, id, now)
    expect(await p).toEqual({ ok: false, reason: "pick" })
    expect(saveAccount).not.toHaveBeenCalled()
  })
})

describe("L133 — publication en connexion unifiée", () => {
  function happy() {
    let n = 0
    return fakeMeta((c) => {
      if (c.url.includes("/media_publish")) return { body: { id: "m1" } }
      if (c.url.endsWith("/media")) return { body: { id: `c${++n}` } }
      if (c.url.includes("fields=status_code")) return { body: { status_code: "FINISHED" } }
      return null
    })
  }
  const account: ConnectedAccount = {
    id: 1,
    companyId: 1,
    providerUserId: "ig-1",
    tokenCiphertext: "chiffre",
    expiresAt: null,
    lastRefreshAt: null,
  }
  function deps(client: ReturnType<typeof createProviderClient>, over: Partial<PublisherDeps> = {}) {
    const d: PublisherDeps = {
      client,
      claim: vi.fn(async () => true),
      getAccount: vi.fn(async () => account),
      markPublished: vi.fn(async () => {}),
      markRetry: vi.fn(async () => {}),
      markFailed: vi.fn(async () => {}),
      decrypt: () => "SYS-TOKEN",
      mediaUrl: (p) => `https://site.test/m?p=${p}`,
      now: () => NOW,
      sleep: async () => {},
      ...over,
    }
    return d
  }
  const post = (paths: string[]) => ({ id: 9, companyId: 1, caption: "Légende", mediaPaths: paths, attempts: 0 })

  it("image : conteneur, statut et media_publish sur graph.facebook.com/v21.0/<ig-id>", async () => {
    const { calls, client } = happy()
    expect(await publishPost(post(["flow-social/1/a.jpg"]), deps(client))).toBe("published")
    expect(calls.map((c) => new URL(c.url).origin)).toEqual(calls.map(() => "https://graph.facebook.com"))
    expect(calls[0].url).toBe("https://graph.facebook.com/v21.0/ig-1/media")
    expect(calls.at(-1)?.url).toBe("https://graph.facebook.com/v21.0/ig-1/media_publish")
    expect(calls.some((c) => c.url.startsWith("https://graph.facebook.com/v21.0/c1?"))).toBe(true)
  })

  it("carrousel : enfants puis carrousel sur l'hôte unifié", async () => {
    const { calls, client } = happy()
    expect(await publishPost(post(["flow-social/1/a.jpg", "flow-social/1/b.jpg"]), deps(client))).toBe("published")
    const carousel = calls.find((c) => c.body?.get("media_type") === "CAROUSEL")
    expect(carousel?.url).toBe("https://graph.facebook.com/v21.0/ig-1/media")
    expect(calls.every((c) => c.url.startsWith("https://graph.facebook.com/v21.0/"))).toBe(true)
  })

  it("anti-doublon conservé : réservation refusée → aucun envoi", async () => {
    const { calls, client } = happy()
    expect(await publishPost(post(["flow-social/1/a.jpg"]), deps(client, { claim: vi.fn(async () => false) }))).toBe("skipped")
    expect(calls).toHaveLength(0)
  })

  it("anti-doublon conservé : issue inconnue → jamais renvoyée (check_instagram)", async () => {
    const meta = fakeMeta((c) => {
      if (c.url.includes("/media_publish")) return { status: 502, body: {} }
      if (c.url.endsWith("/media")) return { body: { id: "c1" } }
      if (c.url.includes("fields=status_code")) return { body: { status_code: "FINISHED" } }
      return null
    })
    const d = deps(meta.client)
    expect(await publishPost(post(["flow-social/1/a.jpg"]), d)).toBe("failed")
    expect(d.markFailed).toHaveBeenCalledWith(1, 9, 1, "check_instagram")
    expect(d.markRetry).not.toHaveBeenCalled()
  })

  it("jeton daté expiré : reconnect, aucun appel", async () => {
    const { calls, client } = happy()
    const d = deps(client, { getAccount: vi.fn(async () => ({ ...account, expiresAt: new Date(NOW.getTime() - 1) })) })
    expect(await publishPost(post(["flow-social/1/a.jpg"]), d)).toBe("failed")
    expect(d.markFailed).toHaveBeenCalledWith(1, 9, 1, "reconnect")
    expect(calls).toHaveLength(0)
  })
})

describe("L133 — renouvellement", () => {
  it("unifié : aucun appel de renouvellement Instagram", async () => {
    const { calls, client } = fakeMeta(() => ({ body: { access_token: "NEW", expires_in: 100 } }))
    await expect(client.refresh("T")).rejects.toThrow()
    const acc: ConnectedAccount = {
      id: 1,
      companyId: 1,
      providerUserId: "ig",
      tokenCiphertext: "c",
      expiresAt: new Date(NOW.getTime() + 86400000),
      lastRefreshAt: new Date(NOW.getTime() - 3 * 86400000),
    }
    const saveToken = vi.fn(async () => {})
    expect(await refreshAccountToken(acc, NOW, { client, decrypt: () => "T", encrypt: (x) => x, saveToken })).toBe("failed")
    expect(calls).toHaveLength(0)
    expect(saveToken).not.toHaveBeenCalled()
  })

  it("cron : boucle de renouvellement sautée en mode unifié", () => {
    expect(read("lib/flow/social/service.ts")).toMatch(/getLoginMode\(cfg\) !== "unified"/)
  })
})

describe("L133 — corrections de revue", () => {
  it("message d'échec de reconnexion : codes connus traduits, inconnus ignorés", () => {
    expect(connectErrorMessage("no_account")).toBe(CONNECT_ERRORS.no_account)
    expect(connectErrorMessage("pick")).toBe(CONNECT_ERRORS.pick)
    expect(connectErrorMessage("provider")).toBe(CONNECT_ERRORS.provider)
    expect(connectErrorMessage("toString")).toBeNull()
    expect(connectErrorMessage("inconnu")).toBeNull()
    expect(connectErrorMessage(null)).toBeNull()
  })

  it("compte déjà relié : l'échec de reconnexion reste affiché au-dessus du suivi", () => {
    const page = read("app/admin/(dashboard)/flow/instagram/page.tsx")
    const dashboardPart = page.slice(page.indexOf("const connectError"))
    expect(dashboardPart).toMatch(/connectErrorMessage\(pickError \?\? \(typeof erreur === "string" \? erreur : null\)\)/)
    expect(dashboardPart.indexOf('role="alert"')).toBeGreaterThan(-1)
    expect(dashboardPart.indexOf('role="alert"')).toBeLessThan(dashboardPart.indexOf("<SocialDashboard"))
  })

  it("compte relié avec l'autre mode : erreur d'accès Meta sur l'hôte unifié → reconnect", async () => {
    for (const [status, code] of [
      [400, 190],
      [400, 10],
      [401, 100],
    ] as const) {
      const meta = fakeMeta((c) => (c.url.endsWith("/media") ? { status, body: { error: { code } } } : null))
      const markFailed = vi.fn(async () => {})
      const d: PublisherDeps = {
        client: meta.client,
        claim: vi.fn(async () => true),
        getAccount: vi.fn(async () => ({ id: 1, companyId: 1, providerUserId: "ig-1", tokenCiphertext: "c", expiresAt: null, lastRefreshAt: null })),
        markPublished: vi.fn(async () => {}),
        markRetry: vi.fn(async () => {}),
        markFailed,
        decrypt: () => "ANCIEN-JETON-L127",
        mediaUrl: (p) => `https://site.test/m?p=${p}`,
        now: () => NOW,
        sleep: async () => {},
      }
      expect(await publishPost({ id: 9, companyId: 1, caption: "L", mediaPaths: ["flow-social/1/a.jpg"], attempts: 0 }, d)).toBe("failed")
      expect(meta.calls[0].url).toBe("https://graph.facebook.com/v21.0/ig-1/media")
      expect(markFailed).toHaveBeenCalledWith(1, 9, 1, "reconnect")
    }
  })

  it("cookie de choix : 10 comptes aux noms les plus longs restent sous la limite des navigateurs", () => {
    const long = Array.from({ length: MAX_PICK_ACCOUNTS }, (_, i) => ({
      id: String(i).padStart(64, "9"),
      username: `u${i}`.padEnd(64, "x"),
    }))
    const c = sealPick({ companyId: 1, userId: "u".repeat(36), accessToken: "T".repeat(500), expiresAt: NOW, accounts: long, now: NOW })
    expect(`flow_social_pick=${c}`.length).toBeLessThan(4000)
    expect(openPick(c, NOW)?.accounts).toHaveLength(MAX_PICK_ACCOUNTS)
  })
})

describe("L133 — routes et action (sources)", () => {
  it("garde OWNER/ADMIN, companyId jamais lu depuis l'URL ou le formulaire", () => {
    for (const f of [
      "app/api/flow/instagram/connect/route.ts",
      "app/api/flow/instagram/callback/route.ts",
      "app/admin/(dashboard)/flow/instagram/page.tsx",
      "app/admin/(dashboard)/flow/instagram/actions.ts",
    ]) {
      const src = read(f)
      expect(src, f).toContain("requireCompanyMember(")
      expect(src, f).not.toMatch(/searchParams\.get\("company/)
      expect(src, f).not.toMatch(/formData\.get\(/)
    }
    const actions = read("app/admin/(dashboard)/flow/instagram/actions.ts")
    expect(actions).toMatch(/export async function chooseInstagramAccountAction\(providerUserId: string\)/)
    expect(actions).toMatch(/member: \{ companyId: ctx\.tenant\.id, userId: ctx\.user\.id \}/)
  })

  it("cookie de choix : httpOnly, chemin restreint ; jamais de jeton envoyé au navigateur", () => {
    const cb = read("app/api/flow/instagram/callback/route.ts")
    expect(cb).toContain("PICK_COOKIE")
    expect(cb).toMatch(/httpOnly: true/)
    expect(cb).toContain('path: "/admin/flow/instagram"')
    expect(read("components/flow/social/account-picker.tsx")).not.toMatch(/token|Token/)
  })
})
