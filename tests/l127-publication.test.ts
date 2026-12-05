import { beforeEach, describe, expect, it, vi } from "vitest"
import { classifyError, createProviderClient, ProviderError } from "@/lib/flow/social/meta-client"
import {
  needsRefresh,
  publishPost,
  refreshAccountToken,
  type ConnectedAccount,
  type PublisherDeps,
  type QueuedPost,
} from "@/lib/flow/social/publisher"
import { MAX_ATTEMPTS, RETRY_DELAY_MS } from "@/lib/flow/social/config"

/** L127 — API Meta simulée : publication image et carrousel, erreurs, anti-doublon, renouvellement. */

const NOW = new Date("2026-11-29T17:30:00Z")
type Call = { url: string; body: URLSearchParams | null; method: string }

function fakeMeta(script: (c: Call) => { status?: number; body: unknown } | "network") {
  const calls: Call[] = []
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call = {
      url,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? new URLSearchParams(init.body) : null,
    }
    calls.push(call)
    const r = script(call)
    if (r === "network") throw new TypeError("fetch failed")
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 })
  })
  return { calls, client: createProviderClient({ appId: "app", appSecret: "app-secret", fetch }) }
}

/** Réponses normales : conteneurs c1, c2…, statut FINISHED, publication m1. */
function happy(overrides: (c: Call) => { status?: number; body: unknown } | "network" | null = () => null) {
  let n = 0
  return (c: Call) => {
    const o = overrides(c)
    if (o) return o
    if (c.url.includes("/media_publish")) return { body: { id: "m1" } }
    if (c.url.endsWith("/media")) return { body: { id: `c${++n}` } }
    if (c.url.includes("fields=status_code")) return { body: { status_code: "FINISHED" } }
    return { status: 404, body: { error: { code: 100 } } }
  }
}

const account: ConnectedAccount = {
  id: 1,
  companyId: 1,
  providerUserId: "ig-1",
  tokenCiphertext: "chiffre",
  expiresAt: new Date(NOW.getTime() + 30 * 86400000),
  lastRefreshAt: null,
}

function deps(client: ReturnType<typeof createProviderClient>, over: Partial<PublisherDeps> = {}) {
  const log: string[] = []
  const d: PublisherDeps = {
    client,
    claim: vi.fn(async () => true),
    getAccount: vi.fn(async () => account),
    markPublished: vi.fn(async (_c, _p, id) => void log.push(`published:${id}`)),
    markRetry: vi.fn(async (_c, _p, a, next) => void log.push(`retry:${a}:${next.toISOString()}`)),
    markFailed: vi.fn(async (_c, _p, a, code) => void log.push(`failed:${a}:${code}`)),
    decrypt: (c) => (c === "chiffre" ? "TOKEN" : null),
    mediaUrl: (p) => `https://site.test/api/flow/social/media?p=${p}`,
    now: () => NOW,
    sleep: async () => {},
    ...over,
  }
  return { d, log }
}

const post = (paths: string[], attempts = 0): QueuedPost => ({
  id: 10,
  companyId: 1,
  caption: "Légende",
  mediaPaths: paths,
  attempts,
})

beforeEach(() => vi.restoreAllMocks())

describe("L127 — publication", () => {
  it("image simple : un conteneur avec légende puis publication", async () => {
    const m = fakeMeta(happy())
    const { d, log } = deps(m.client)
    expect(await publishPost(post(["flow-social/company-1-a.jpg"]), d)).toBe("published")
    const create = m.calls.find((c) => c.url.endsWith("/ig-1/media"))!
    expect(create.body?.get("image_url")).toContain("flow-social/company-1-a.jpg")
    expect(create.body?.get("caption")).toBe("Légende")
    expect(m.calls.filter((c) => c.url.includes("/media_publish"))).toHaveLength(1)
    expect(log).toEqual(["published:m1"])
  })

  it("carrousel : avant puis après, puis conteneur CAROUSEL avec légende", async () => {
    const m = fakeMeta(happy())
    const { d } = deps(m.client)
    expect(await publishPost(post(["flow-social/company-1-avant.jpg", "flow-social/company-1-apres.jpg"]), d)).toBe("published")
    const creates = m.calls.filter((c) => c.url.endsWith("/ig-1/media"))
    expect(creates).toHaveLength(3)
    expect(creates[0].body?.get("is_carousel_item")).toBe("true")
    expect(creates[0].body?.get("image_url")).toContain("avant")
    expect(creates[1].body?.get("image_url")).toContain("apres")
    expect(creates[2].body?.get("media_type")).toBe("CAROUSEL")
    expect(creates[2].body?.get("children")).toBe("c1,c2")
    expect(creates[2].body?.get("caption")).toBe("Légende")
  })

  it("pas de double publication : réservation refusée = aucun appel", async () => {
    const m = fakeMeta(happy())
    const { d } = deps(m.client, { claim: vi.fn(async () => false) })
    expect(await publishPost(post(["flow-social/company-1-a.jpg"]), d)).toBe("skipped")
    expect(m.calls).toHaveLength(0)
  })

  it("erreur passagère : nouvel essai dans 30 min, puis échec au 3e", async () => {
    const m = fakeMeta(happy((c) => (c.url.endsWith("/media") ? { status: 500, body: { error: { code: 2 } } } : null)))
    const first = deps(m.client)
    expect(await publishPost(post(["flow-social/company-1-a.jpg"], 0), first.d)).toBe("retry")
    expect(first.log).toEqual([`retry:1:${new Date(NOW.getTime() + RETRY_DELAY_MS).toISOString()}`])
    const last = deps(m.client)
    expect(await publishPost(post(["flow-social/company-1-a.jpg"], MAX_ATTEMPTS - 1), last.d)).toBe("failed")
    expect(last.log).toEqual([`failed:${MAX_ATTEMPTS}:unavailable`])
  })

  it("jeton refusé (190) : échec « reconnectez », sans nouvel essai", async () => {
    const m = fakeMeta(happy((c) => (c.url.endsWith("/media") ? { status: 400, body: { error: { code: 190, message: "secret" } } } : null)))
    const { d, log } = deps(m.client)
    expect(await publishPost(post(["flow-social/company-1-a.jpg"]), d)).toBe("failed")
    expect(log).toEqual(["failed:1:reconnect"])
  })

  it("image refusée : échec « rejected »", async () => {
    const m = fakeMeta(happy((c) => (c.url.includes("status_code") ? { body: { status_code: "ERROR" } } : null)))
    const { d, log } = deps(m.client)
    expect(await publishPost(post(["flow-social/company-1-a.jpg"]), d)).toBe("failed")
    expect(log).toEqual(["failed:1:rejected"])
    expect(m.calls.some((c) => c.url.includes("media_publish"))).toBe(false)
  })

  it("coupure pendant la publication : « vérifiez sur Instagram », jamais renvoyée", async () => {
    const m = fakeMeta(happy((c) => (c.url.includes("media_publish") ? "network" : null)))
    const { d, log } = deps(m.client)
    expect(await publishPost(post(["flow-social/company-1-a.jpg"]), d)).toBe("failed")
    expect(log).toEqual(["failed:1:check_instagram"])
    expect(d.markRetry).not.toHaveBeenCalled()
  })

  it("erreur serveur sur la publication : issue inconnue, pas de nouvel essai", async () => {
    const m = fakeMeta(happy((c) => (c.url.includes("media_publish") ? { status: 502, body: {} } : null)))
    const { d, log } = deps(m.client)
    expect(await publishPost(post(["flow-social/company-1-a.jpg"]), d)).toBe("failed")
    expect(log).toEqual(["failed:1:check_instagram"])
  })

  it("compte absent, jeton illisible ou expiré : aucun appel", async () => {
    const m = fakeMeta(happy())
    for (const over of [
      { getAccount: vi.fn(async () => null) },
      { decrypt: () => null },
      { getAccount: vi.fn(async () => ({ ...account, expiresAt: new Date(NOW.getTime() - 1) })) },
    ]) {
      const { d } = deps(m.client, over)
      expect(await publishPost(post(["flow-social/company-1-a.jpg"]), d)).toBe("failed")
    }
    expect(m.calls).toHaveLength(0)
  })

  it("compte d'une autre entreprise renvoyé par erreur : refusé", async () => {
    const m = fakeMeta(happy())
    const { d, log } = deps(m.client, { getAccount: vi.fn(async () => ({ ...account, companyId: 2 })) })
    expect(await publishPost(post(["flow-social/company-1-a.jpg"]), d)).toBe("failed")
    expect(log).toEqual(["failed:1:not_connected"])
    expect(m.calls).toHaveLength(0)
  })

  it("le jeton n'apparaît dans aucune erreur", () => {
    const e = classifyError(400, { error: { code: 190, message: "Invalid token TOKEN" } })
    expect(e).toBeInstanceOf(ProviderError)
    expect(e.kind).toBe("auth")
    expect(e.message).not.toContain("TOKEN")
    expect(classifyError(429, null).kind).toBe("transient")
    expect(classifyError(400, { error: { code: 4 } }).kind).toBe("transient")
    expect(classifyError(400, { error: { code: 9004 } }).kind).toBe("rejected")
  })
})

describe("L127 — renouvellement du jeton", () => {
  const soon = { ...account, expiresAt: new Date(NOW.getTime() + 3 * 86400000), lastRefreshAt: new Date(NOW.getTime() - 50 * 86400000) }

  it("règle : < 7 jours restants et jeton de plus de 24 h", () => {
    expect(needsRefresh(soon, NOW)).toBe(true)
    expect(needsRefresh(account, NOW)).toBe(false)
    expect(needsRefresh({ ...soon, lastRefreshAt: new Date(NOW.getTime() - 3600000) }, NOW)).toBe(false)
    expect(needsRefresh({ ...soon, expiresAt: new Date(NOW.getTime() - 1) }, NOW)).toBe(false)
  })

  it("renouvelle et enregistre le nouveau jeton chiffré", async () => {
    const m = fakeMeta((c) =>
      c.url.includes("refresh_access_token") ? { body: { access_token: "NEW", expires_in: 5184000 } } : { status: 400, body: {} },
    )
    const saveToken = vi.fn(async () => {})
    const r = await refreshAccountToken(soon, NOW, {
      client: m.client,
      decrypt: () => "OLD",
      encrypt: (p) => `enc(${p})`,
      saveToken,
    })
    expect(r).toBe("refreshed")
    expect(saveToken).toHaveBeenCalledWith(1, 1, "enc(NEW)", new Date(NOW.getTime() + 5184000 * 1000), NOW)
  })

  it("échec du renouvellement : rien n'est modifié", async () => {
    const m = fakeMeta(() => ({ status: 400, body: { error: { code: 190 } } }))
    const saveToken = vi.fn(async () => {})
    expect(await refreshAccountToken(soon, NOW, { client: m.client, decrypt: () => "OLD", encrypt: (p) => p, saveToken })).toBe(
      "failed",
    )
    expect(saveToken).not.toHaveBeenCalled()
  })
})
