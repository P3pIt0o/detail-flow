import { describe, expect, it, vi } from "vitest"
import { createProviderClient, ProviderError } from "@/lib/flow/social/meta-client"
import { publishPlatformPost, type PlatformPublisherDeps } from "@/lib/platform-social/publisher"
import type { QueuedPlatformPost } from "@/lib/platform-social/model"

/** L182 — publication plateforme : types, reprise du conteneur, anti-doublon, échecs. Meta simulé. */

const NOW = new Date("2026-12-13T10:00:00Z")

type MetaOpts = { statuses?: string[]; publish?: () => Response }

function meta(opts: MetaOpts = {}) {
  const posted: Array<Record<string, string>> = []
  const statuses = [...(opts.statuses ?? [])]
  let n = 0
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/media_publish")) return opts.publish?.() ?? Response.json({ id: "MEDIA1" })
    if (url.endsWith("/media")) {
      posted.push(Object.fromEntries(new URLSearchParams(String(init?.body))))
      return Response.json({ id: `C${++n}` })
    }
    if (url.includes("fields=status_code")) return Response.json({ status_code: statuses.shift() ?? "FINISHED" })
    if (url.includes("fields=permalink")) return Response.json({ permalink: "https://www.instagram.com/p/abc/" })
    return new Response("{}", { status: 404 })
  })
  const published = () => fetch.mock.calls.filter(([u]) => String(u).endsWith("/media_publish")).length
  return { fetch, posted, published, client: createProviderClient({ appId: "a", appSecret: "s", fetch }) }
}

function setup(opts: MetaOpts & { claim?: boolean; account?: boolean } = {}) {
  const m = meta(opts)
  const deps = {
    client: m.client,
    claim: vi.fn(async () => opts.claim ?? true),
    getAccount: vi.fn(async () =>
      opts.account === false ? null : { providerUserId: "42", tokenCiphertext: "TOKEN", expiresAt: null },
    ),
    saveContainer: vi.fn(async () => {}),
    markPublished: vi.fn(async () => {}),
    savePermalink: vi.fn(async () => {}),
    markRetry: vi.fn(async () => {}),
    markFailed: vi.fn(async () => {}),
    notifyFailure: vi.fn(async () => {}),
    decrypt: (c: string) => c,
    mediaUrl: (p: string) => `https://site.test/m?p=${p}`,
    now: () => NOW,
    sleep: async () => {},
  } satisfies PlatformPublisherDeps
  return { m, deps }
}

const post = (over: Partial<QueuedPlatformPost> = {}): QueuedPlatformPost => ({
  id: 7,
  slot: "detailflow",
  kind: "image",
  caption: "Légende",
  mediaPaths: ["flow-social/platform-a.jpg"],
  taggedUsername: null,
  attempts: 0,
  containerId: null,
  ...over,
})

describe("L182 — types de publication", () => {
  it("image avec identification : publiée, lien enregistré", async () => {
    const { m, deps } = setup()
    expect(await publishPlatformPost(post({ taggedUsername: "atelier" }), deps)).toBe("published")
    expect(m.posted[0]).toMatchObject({ caption: "Légende", image_url: expect.stringContaining("platform-a.jpg") })
    expect(JSON.parse(m.posted[0].user_tags)).toEqual([{ username: "atelier", x: 0.5, y: 0.5 }])
    expect(deps.saveContainer).toHaveBeenCalledWith(7, "C1")
    expect(deps.markPublished).toHaveBeenCalledWith(7, "MEDIA1", NOW)
    expect(deps.savePermalink).toHaveBeenCalledWith(7, "https://www.instagram.com/p/abc/")
    expect(deps.notifyFailure).not.toHaveBeenCalled()
  })

  it("carrousel : un conteneur par image, dans l'ordre, puis le carrousel", async () => {
    const { m, deps } = setup()
    const paths = ["flow-social/platform-2.jpg", "flow-social/platform-1.jpg", "flow-social/platform-3.jpg"]
    expect(await publishPlatformPost(post({ kind: "carousel", mediaPaths: paths }), deps)).toBe("published")
    expect(m.posted.slice(0, 3).map((p) => p.image_url.split("p=")[1])).toEqual(paths)
    expect(m.posted[0].is_carousel_item).toBe("true")
    expect(m.posted[3]).toMatchObject({ media_type: "CAROUSEL", children: "C1,C2,C3", caption: "Légende" })
  })

  it("story image et story vidéo : media_type STORIES, sans légende", async () => {
    for (const [path, key] of [
      ["flow-social/platform-a.jpg", "image_url"],
      ["flow-social/platform-a.mov", "video_url"],
    ]) {
      const { m, deps } = setup()
      expect(await publishPlatformPost(post({ kind: "story", caption: "", mediaPaths: [path] }), deps)).toBe("published")
      expect(m.posted[0].media_type).toBe("STORIES")
      expect(m.posted[0][key]).toContain(path)
      expect(m.posted[0].caption).toBeUndefined()
    }
  })

  it("reel : media_type REELS, attend FINISHED avant de publier", async () => {
    const { m, deps } = setup({ statuses: ["IN_PROGRESS", "IN_PROGRESS", "FINISHED"] })
    const reel = post({ kind: "reel", mediaPaths: ["flow-social/platform-v.mp4"], taggedUsername: "atelier" })
    expect(await publishPlatformPost(reel, deps)).toBe("published")
    expect(m.posted[0]).toMatchObject({ media_type: "REELS", caption: "Légende", share_to_feed: "true" })
    expect(JSON.parse(m.posted[0].user_tags)).toEqual([{ username: "atelier" }])
    expect(m.published()).toBe(1)
  })
})

describe("L182 — vidéo lente, erreurs, anti-doublon", () => {
  const reel = (over: Partial<QueuedPlatformPost> = {}) =>
    post({ kind: "reel", mediaPaths: ["flow-social/platform-v.mp4"], ...over })
  const busy = Array<string>(50).fill("IN_PROGRESS")

  it("vidéo non prête : reportée, puis reprise avec le MÊME conteneur", async () => {
    const first = setup({ statuses: busy })
    expect(await publishPlatformPost(reel(), first.deps)).toBe("retry")
    expect(first.deps.saveContainer).toHaveBeenCalledWith(7, "C1")
    expect(first.m.published()).toBe(0)
    const second = setup()
    expect(await publishPlatformPost(reel({ attempts: 1, containerId: "C1" }), second.deps)).toBe("published")
    expect(second.m.posted).toEqual([])
  })

  it("6e essai sans vidéo prête : « délai dépassé » et e-mail", async () => {
    const { deps } = setup({ statuses: busy })
    expect(await publishPlatformPost(reel({ attempts: 5, containerId: "C1" }), deps)).toBe("failed")
    expect(deps.markFailed).toHaveBeenCalledWith(7, 6, "timeout")
    expect(deps.notifyFailure).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), "timeout")
  })

  it("conteneur en erreur : refusé, conteneur oublié, e-mail", async () => {
    const { m, deps } = setup({ statuses: ["ERROR"] })
    expect(await publishPlatformPost(reel(), deps)).toBe("failed")
    expect(deps.markFailed).toHaveBeenCalledWith(7, 1, "rejected")
    expect(deps.saveContainer).toHaveBeenLastCalledWith(7, null)
    expect(deps.notifyFailure).toHaveBeenCalledTimes(1)
    expect(m.published()).toBe(0)
  })

  it("conteneur repris mais expiré : un nouveau est créé", async () => {
    const { m, deps } = setup({ statuses: ["EXPIRED"] })
    expect(await publishPlatformPost(reel({ containerId: "VIEUX" }), deps)).toBe("published")
    expect(m.posted).toHaveLength(1)
  })

  it("conteneur déjà PUBLISHED : jamais renvoyé", async () => {
    const { m, deps } = setup({ statuses: ["PUBLISHED"] })
    expect(await publishPlatformPost(reel({ containerId: "C1" }), deps)).toBe("failed")
    expect(deps.markFailed).toHaveBeenCalledWith(7, 1, "check_instagram")
    expect(m.published()).toBe(0)
  })

  it("coupure pendant media_publish : issue inconnue", async () => {
    const { deps } = setup({ publish: () => new Response("{}", { status: 502 }) })
    expect(await publishPlatformPost(post(), deps)).toBe("failed")
    expect(deps.markFailed).toHaveBeenCalledWith(7, 1, "check_instagram")
    expect(deps.markRetry).not.toHaveBeenCalled()
  })

  it("écriture base impossible après publication : l'erreur remonte, aucun nouvel essai programmé", async () => {
    const { deps } = setup()
    deps.markPublished.mockRejectedValueOnce(new Error("db"))
    await expect(publishPlatformPost(post(), deps)).rejects.toThrow("db")
    expect(deps.markRetry).not.toHaveBeenCalled()
  })

  it("réservation perdue : aucun appel", async () => {
    const { m, deps } = setup({ claim: false })
    expect(await publishPlatformPost(post(), deps)).toBe("skipped")
    expect(m.fetch).not.toHaveBeenCalled()
  })

  it("compte absent : échec et e-mail", async () => {
    const { m, deps } = setup({ account: false })
    expect(await publishPlatformPost(post(), deps)).toBe("failed")
    expect(deps.markFailed).toHaveBeenCalledWith(7, 1, "not_connected")
    expect(m.fetch).not.toHaveBeenCalled()
  })

  it("erreur passagère : 3 essais puis échec", async () => {
    const down = () => {
      const s = setup()
      s.deps.client = { ...s.m.client, createMedia: vi.fn(async () => Promise.reject(new ProviderError("transient", "2"))) }
      return s.deps
    }
    expect(await publishPlatformPost(post(), down())).toBe("retry")
    const last = down()
    expect(await publishPlatformPost(post({ attempts: 2 }), last)).toBe("failed")
    expect(last.markFailed).toHaveBeenCalledWith(7, 3, "unavailable")
  })
})
