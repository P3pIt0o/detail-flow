import { readFileSync } from "node:fs"
import { join } from "node:path"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L127 — corrections de la revue (boucle 1) :
 * 1. « Réessayer » jamais proposé ni accepté pour une issue inconnue (check_instagram) ;
 * 2. « Publier maintenant » à durée bornée (report plutôt que coupure) et sans invitation à recréer ;
 * 3. cron avec budget de temps et lot limité ;
 * 4. `?tenant=` conservé au départ et au retour de la connexion.
 */
vi.mock("server-only", () => ({}))

const h = vi.hoisted(() => ({
  member: { tenant: { id: 1, timezone: "Europe/Paris", city: "Annecy" }, user: { id: "u1" }, role: "OWNER", isSuperAdmin: false },
  requireCalls: 0,
  store: {} as Record<string, ReturnType<typeof vi.fn>>,
  publish: null as null | ((post: unknown, deps: { deadline?: number }) => Promise<string>),
}))

vi.mock("@/lib/admin", () => ({
  requireCompanyMember: vi.fn(async () => {
    h.requireCalls++
    return h.member
  }),
}))
vi.mock("@/lib/flow/social/store", () => h.store)
vi.mock("@/lib/flow/agent/settings-store", () => ({ pausedCompanyIds: vi.fn(async () => new Set<number>()) }))
vi.mock("@/lib/flow/social/publisher", async (orig) => {
  const actual = await orig<typeof import("@/lib/flow/social/publisher")>()
  return {
    ...actual,
    publishPost: vi.fn((post: never, deps: never) => (h.publish ? h.publish(post, deps) : actual.publishPost(post, deps))),
  }
})

import { createProviderClient } from "@/lib/flow/social/meta-client"
import { canRetry, failureMessage } from "@/lib/flow/social/messages"
import {
  publishPost,
  PUBLISH_BUDGET_MS,
  type ConnectedAccount,
  type PublisherDeps,
} from "@/lib/flow/social/publisher"
import { cleanTenantParam, createOAuthState, verifyOAuthState } from "@/lib/flow/social/signing"
import { CRON_BATCH, CRON_CALL_BUDGET_MS, CRON_START_BUDGET_MS, createSocialPost, runSocialCron } from "@/lib/flow/social/service"

const NOW = new Date("2026-11-29T17:30:00Z")
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")

beforeEach(() => {
  h.requireCalls = 0
  h.publish = null
  process.env.BETTER_AUTH_SECRET = "secret-de-test-l127-assez-long"
  process.env.NEXT_PUBLIC_SITE_URL = "https://site.test"
  process.env.META_APP_ID = "app"
  process.env.META_APP_SECRET = "app-secret"
  for (const k of Object.keys(h.store)) delete h.store[k]
  Object.assign(h.store, {
    getAccount: vi.fn(async (companyId: number) =>
      companyId === 1 ? { id: 1, companyId: 1, providerUserId: "ig", username: "a", tokenCiphertext: "x", expiresAt: null, lastRefreshAt: null, autoPublish: false } : null,
    ),
    insertPost: vi.fn(async () => 77),
    findActivePostWithMedia: vi.fn(async () => null),
    getPost: vi.fn(async () => null),
    failStuckPosts: vi.fn(async () => 0),
    findDuePosts: vi.fn(async () => []),
    findAccountsExpiringBefore: vi.fn(async () => []),
    saveAccount: vi.fn(async () => {}),
    claimPost: vi.fn(async () => true),
    markPublished: vi.fn(),
    markRetry: vi.fn(),
    markFailed: vi.fn(),
    saveAccountToken: vi.fn(),
  })
})

/* ---------------- 1. issue inconnue : pas de « Réessayer » ---------------- */

describe("L127 corrections — issue inconnue jamais renvoyée", () => {
  it("canRetry : faux pour check_instagram, vrai pour un échec sûr", () => {
    expect(canRetry("failed", "check_instagram")).toBe(false)
    expect(canRetry("failed", "unavailable")).toBe(true)
    expect(canRetry("failed", null)).toBe(true)
    expect(canRetry("scheduled", null)).toBe(false)
  })

  it("le message n'invite plus à réessayer, le suivi masque le bouton", () => {
    expect(failureMessage("check_instagram")).not.toMatch(/réessayer/i)
    expect(failureMessage("check_instagram")).toMatch(/Vérifiez sur Instagram/)
    expect(read("components/flow/social/social-dashboard.tsx")).toMatch(/p\.status === "failed" && p\.canRetry/)
    expect(read("app/admin/(dashboard)/flow/instagram/page.tsx")).toMatch(/canRetry: canRetry\(status, r\.lastErrorCode\)/)
  })
})

/* ---------------- 2. publication à durée bornée ---------------- */

const account: ConnectedAccount = {
  id: 1, companyId: 1, providerUserId: "ig-1", tokenCiphertext: "chiffre", expiresAt: null, lastRefreshAt: null,
}

function fakeMeta() {
  const urls: string[] = []
  let n = 0
  const fetch = vi.fn(async (url: string) => {
    urls.push(url)
    if (url.includes("/media_publish")) return new Response(JSON.stringify({ id: "m1" }))
    if (url.endsWith("/media")) return new Response(JSON.stringify({ id: `c${++n}` }))
    return new Response(JSON.stringify({ status_code: "IN_PROGRESS" }))
  })
  return { urls, client: createProviderClient({ appId: "app", appSecret: "s", fetch }) }
}

function deps(client: PublisherDeps["client"], clock: { t: number }, deadline?: number) {
  const log: string[] = []
  const d: PublisherDeps = {
    client,
    claim: vi.fn(async () => true),
    getAccount: vi.fn(async () => account),
    markPublished: vi.fn(async () => void log.push("published")),
    markRetry: vi.fn(async (_c, _p, a, _n, code) => void log.push(`retry:${a}:${code}`)),
    markFailed: vi.fn(async (_c, _p, a, code) => void log.push(`failed:${a}:${code}`)),
    decrypt: () => "TOKEN",
    mediaUrl: (p) => `https://site.test/m?p=${p}`,
    now: () => new Date(clock.t),
    sleep: async (ms) => void (clock.t += ms),
    deadline,
  }
  return { d, log }
}

describe("L127 corrections — publication à durée bornée", () => {
  it("limite atteinte avant l'appel de publication : rien n'est publié, nouvel essai (pas de ligne bloquée)", async () => {
    const m = fakeMeta()
    const clock = { t: NOW.getTime() }
    const { d, log } = deps(m.client, clock, NOW.getTime() + 5_000)
    expect(await publishPost({ id: 1, companyId: 1, caption: "L", mediaPaths: ["flow-social/company-1-a.jpg"], attempts: 0 }, d)).toBe("retry")
    expect(m.urls.some((u) => u.includes("/media_publish"))).toBe(false)
    expect(log).toEqual(["retry:1:time_budget"])
  })

  it("limite déjà passée : aucun appel au réseau social", async () => {
    const m = fakeMeta()
    const clock = { t: NOW.getTime() }
    const { d } = deps(m.client, clock, NOW.getTime())
    expect(await publishPost({ id: 1, companyId: 1, caption: "L", mediaPaths: ["flow-social/company-1-a.jpg"], attempts: 0 }, d)).toBe("retry")
    expect(m.urls).toHaveLength(0)
  })

  it("« Publier maintenant » passe une limite de 30 s ; pages des actions avec maxDuration 60", async () => {
    let seen: number | undefined
    h.publish = async (_p, d) => ((seen = d.deadline), "published")
    const before = Date.now()
    const r = await createSocialPost(
      { companyId: 1, userId: "u1", timezone: "Europe/Paris", city: null },
      { mediaPaths: ["flow-social/company-1-a.jpg"], format: "square", caption: "L", when: "now", bookingId: null },
      NOW,
    )
    expect(r).toMatchObject({ ok: true, status: "published" })
    expect(seen).toBeGreaterThanOrEqual(before + PUBLISH_BUDGET_MS)
    expect(seen).toBeLessThanOrEqual(Date.now() + PUBLISH_BUDGET_MS)
    expect(read("app/admin/(dashboard)/flow/instagram/nouvelle/page.tsx")).toMatch(/export const maxDuration = 60/)
    expect(read("app/admin/(dashboard)/flow/instagram/page.tsx")).toMatch(/export const maxDuration = 60/)
  })

  it("erreur inattendue après l'enregistrement : identifiant rendu, « vérifiez », pas d'invitation à recréer", async () => {
    h.publish = async () => {
      throw new Error("db down")
    }
    vi.spyOn(console, "error").mockImplementation(() => {})
    const r = await createSocialPost(
      { companyId: 1, userId: "u1", timezone: "Europe/Paris", city: null },
      { mediaPaths: ["flow-social/company-1-a.jpg"], format: "square", caption: "L", when: "now", bookingId: null },
      NOW,
    )
    expect(r).toMatchObject({ ok: true, postId: 77, status: "failed", errorCode: "check_instagram" })
  })
})

/* ---------------- boucle 2 : doublon, reconnexion, indice de glissement ---------------- */

describe("L127 corrections (boucle 2)", () => {
  const ctx = { companyId: 1, userId: "u1", timezone: "Europe/Paris", city: null }
  const input = { mediaPaths: ["flow-social/company-1-a.jpg"], format: "square", caption: "L", when: "evening", bookingId: null }

  it("mêmes photos déjà en attente : refus, aucune 2e publication", async () => {
    h.store.findActivePostWithMedia.mockResolvedValue(77)
    const r = await createSocialPost(ctx, input, NOW)
    expect(r).toMatchObject({ ok: false })
    expect(h.store.findActivePostWithMedia).toHaveBeenCalledWith(1, ["flow-social/company-1-a.jpg"])
    expect(h.store.insertPost).not.toHaveBeenCalled()
  })

  it("photos nouvelles : publication créée", async () => {
    expect(await createSocialPost(ctx, input, NOW)).toMatchObject({ ok: true, postId: 77, status: "scheduled" })
  })

  it("échec de connexion : « Reconnecter » proposé (et pas pour les autres échecs)", async () => {
    const { needsReconnect } = await import("@/lib/flow/social/messages")
    expect(needsReconnect("failed", "reconnect")).toBe(true)
    expect(needsReconnect("failed", "not_connected")).toBe(true)
    expect(needsReconnect("failed", "rejected")).toBe(false)
    expect(needsReconnect("scheduled", "reconnect")).toBe(false)
    const dash = read("components/flow/social/social-dashboard.tsx")
    expect(dash).toMatch(/p\.needsReconnect &&/)
    expect(dash).toMatch(/href=\{reconnectHref\}/)
    expect(read("app/admin/(dashboard)/flow/instagram/page.tsx")).toMatch(/reconnectHref=\{connectHref\(cfg\.siteUrl, tenant \?\? null\)\}/)
  })

  it("aperçu : bandeau « glisse pour voir l'après » (texte du pack, L134) sur la 1re image du format Glisser", () => {
    expect(read("components/flow/social/new-post-wizard.tsx")).toMatch(/\{texts\.swipeHint\}/)
  })
})

/* ---------------- 3. cron : budget de temps ---------------- */

describe("L127 corrections — cron avec budget", () => {
  it("lot limité, aucun nouvel envoi après 20 s, limite d'appel à 35 s", async () => {
    const due = [1, 2, 3, 4].map((id) => ({ id, companyId: 1, caption: "L", mediaPaths: ["flow-social/company-1-a.jpg"], attempts: 0 }))
    h.store.findDuePosts.mockResolvedValue(due)
    let t = 1_000_000
    const deadlines: Array<number | undefined> = []
    h.publish = async (_p, d) => {
      deadlines.push(d.deadline)
      t += 15_000
      return "published"
    }
    const r = await runSocialCron(NOW, () => t)
    expect(h.store.findDuePosts).toHaveBeenCalledWith(NOW, CRON_BATCH, []) // L137 : aucune entreprise en pause
    expect(CRON_BATCH).toBeLessThanOrEqual(4)
    expect(r.published).toBe(2) // départs à 0 s et 15 s ; à 30 s (> 20 s) on s'arrête
    expect(deadlines).toEqual([NOW.getTime() + CRON_CALL_BUDGET_MS, NOW.getTime() + CRON_CALL_BUDGET_MS])
    expect(CRON_START_BUDGET_MS).toBeLessThan(CRON_CALL_BUDGET_MS)
    expect(read("app/api/cron/flow-social/route.ts")).toMatch(/export const maxDuration = 60/)
  })
})

/* ---------------- 4. tenant conservé ---------------- */

describe("L127 corrections — `?tenant=` conservé", () => {
  it("state : tenant signé, valeur bizarre ignorée", () => {
    const s = createOAuthState({ companyId: 1, userId: "u1", nonce: "n", now: NOW, tenant: "acme-wash" })
    expect(verifyOAuthState(s, NOW)?.tenant).toBe("acme-wash")
    const s2 = createOAuthState({ companyId: 1, userId: "u1", nonce: "n", now: NOW, tenant: "x/../evil?a=1" })
    expect(verifyOAuthState(s2, NOW)?.tenant).toBeNull()
    expect(cleanTenantParam("https://evil.test")).toBeNull()
    // signature : modifier le tenant invalide le state
    const [payload, sig] = s.split(".")
    const forged = Buffer.from(Buffer.from(payload, "base64url").toString().replace("acme-wash", "other")).toString("base64url")
    expect(verifyOAuthState(`${forged}.${sig}`, NOW)).toBeNull()
  })

  it("départ : le tenant de l'adresse part dans le state", async () => {
    const { GET } = await import("@/app/api/flow/instagram/connect/route")
    const res = await GET(new Request("https://site.test/api/flow/instagram/connect?tenant=acme-wash"))
    const state = new URL(res.headers.get("location")!).searchParams.get("state")
    expect(verifyOAuthState(state, new Date())?.tenant).toBe("acme-wash")
  })

  it("retour sans ?tenant : relancé avec le tenant du state, avant toute action", async () => {
    const { GET } = await import("@/app/api/flow/instagram/callback/route")
    const state = createOAuthState({ companyId: 1, userId: "u1", nonce: "n", now: new Date(), tenant: "acme-wash" })
    const res = await GET(new NextRequest(`https://site.test/api/flow/instagram/callback?code=abc&state=${state}`))
    const loc = new URL(res.headers.get("location")!)
    expect(loc.pathname).toBe("/api/flow/instagram/callback")
    expect(loc.searchParams.get("tenant")).toBe("acme-wash")
    expect(loc.searchParams.get("code")).toBe("abc")
    expect(h.requireCalls).toBe(0)
    expect(h.store.saveAccount).not.toHaveBeenCalled()
  })

  it("retour avec ?tenant : la page de suivi garde le tenant (et l'entreprise reste contrôlée)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    const { GET } = await import("@/app/api/flow/instagram/callback/route")
    const state = createOAuthState({ companyId: 1, userId: "u1", nonce: "n", now: new Date(), tenant: "acme-wash" })
    const res = await GET(new NextRequest(`https://site.test/api/flow/instagram/callback?code=abc&state=${state}&tenant=acme-wash`))
    const loc = new URL(res.headers.get("location")!)
    expect(h.requireCalls).toBe(1)
    expect(loc.pathname).toBe("/admin/flow/instagram")
    expect(loc.searchParams.get("tenant")).toBe("acme-wash")
    expect(loc.searchParams.get("erreur")).toBeTruthy() // pas de cookie anti-CSRF : refusé
    expect(h.store.saveAccount).not.toHaveBeenCalled()
  })

  it("bouton de connexion : tenant ajouté à l'adresse de départ", () => {
    const src = read("app/admin/(dashboard)/flow/instagram/page.tsx")
    expect(src).toMatch(/connectHref\(cfg\.siteUrl, tenant \?\? null\)/)
    expect(src).toMatch(/\/api\/flow\/instagram\/connect\$\{t \? `\?tenant=/)
  })
})
