import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

/** L182 — accès (super-admin ou secret), idempotence, cron. Base, Blob et e-mail simulés. */

const admin = vi.hoisted(() => ({ ok: false }))
vi.mock("@/lib/admin", () => ({
  requireSuperAdmin: vi.fn(async () => {
    if (!admin.ok) throw new Error("refusé")
    return { id: "sa1", email: "sa@detailflow.test" }
  }),
  requireCompanyMember: vi.fn(async () => ({ tenant: { id: 1 }, user: { id: "sa1" } })),
}))

const store = vi.hoisted(() => ({
  listAccounts: vi.fn(async () => ({ available: true, accounts: [] as unknown[] })),
  getAccount: vi.fn(),
  saveAccount: vi.fn(),
  saveAccountToken: vi.fn(),
  deleteAccount: vi.fn(),
  listPosts: vi.fn(async () => []),
  findByKey: vi.fn(),
  insertPost: vi.fn(),
  claimPost: vi.fn(),
  saveContainer: vi.fn(),
  markPublished: vi.fn(),
  savePermalink: vi.fn(),
  markRetry: vi.fn(),
  markFailed: vi.fn(),
  cancelPost: vi.fn(async () => true),
  retryPost: vi.fn(async () => true),
  findDuePosts: vi.fn(async () => []),
  failStuckPosts: vi.fn(async () => [] as unknown[]),
  findAccountsExpiringBefore: vi.fn(async () => []),
}))
vi.mock("@/lib/platform-social/store", () => store)

const sendEmail = vi.hoisted(() => vi.fn(async () => ({ ok: true })))
vi.mock("@/lib/email/send", () => ({ sendEmail }))
const handleUpload = vi.hoisted(() => vi.fn())
vi.mock("@vercel/blob/client", () => ({ handleUpload, upload: vi.fn() }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/components/super-admin/social-planner", () => ({ SocialPlanner: () => null }))
const saveCompanyAccount = vi.hoisted(() => vi.fn())
vi.mock("@/lib/flow/social/store", () => ({ saveAccount: saveCompanyAccount, isMissingTable: () => false }))

import { POST as postRoute } from "@/app/api/platform-social/posts/route"
import { POST as uploadRoute } from "@/app/api/platform-social/upload/route"
import { GET as connectRoute } from "@/app/api/platform-social/connect/route"
import { GET as callbackRoute } from "@/app/api/flow/instagram/callback/route"
import { GET as cronRoute } from "@/app/api/cron/platform-social/route"
import * as actions from "@/app/super-admin/reseaux/actions"
import Page from "@/app/super-admin/reseaux/page"
import { createOAuthState } from "@/lib/flow/social/signing"
import { requireCompanyMember } from "@/lib/admin"
import { connectAccount } from "@/lib/platform-social/service"

const SECRET = "s".repeat(32)
const body = {
  account: "groomflow",
  type: "image",
  mediaPaths: ["flow-social/platform-a.jpg"],
  caption: "Bonjour",
  date: "2099-01-05",
  time: "09:07",
  idempotencyKey: "apollon-2099-01-05",
}
const call = (auth?: string, data: unknown = body) =>
  postRoute(
    new Request("https://site.test/api/platform-social/posts", {
      method: "POST",
      headers: auth ? { authorization: auth } : {},
      body: JSON.stringify(data),
    }),
  )
const upload = (auth?: string) =>
  uploadRoute(
    new Request("https://site.test/api/platform-social/upload", {
      method: "POST",
      headers: auth ? { authorization: auth } : {},
      body: JSON.stringify({ type: "blob.generate-client-token" }),
    }),
  )

beforeEach(() => {
  vi.clearAllMocks()
  admin.ok = false
  process.env.BETTER_AUTH_SECRET = "secret-de-test-l182-assez-long"
  process.env.PLATFORM_SOCIAL_API_SECRET = SECRET
  process.env.META_APP_ID = "app"
  process.env.META_APP_SECRET = "app-secret"
  process.env.NEXT_PUBLIC_SITE_URL = "https://site.test"
  process.env.SUPER_ADMIN_EMAILS = "sa@detailflow.test"
  process.env.CRON_SECRET = "cron-secret"
  delete process.env.META_LOGIN_CONFIG_ID
  store.getAccount.mockResolvedValue({ providerUserId: "42", username: "groomflow", tokenCiphertext: "x", expiresAt: null })
  store.findByKey.mockResolvedValue(null)
  store.insertPost.mockResolvedValue(11)
  handleUpload.mockResolvedValue({ ok: 1 })
})

describe("L182 — route de programmation", () => {
  it("secret absent ou trop court : 503", async () => {
    delete process.env.PLATFORM_SOCIAL_API_SECRET
    expect((await call(`Bearer ${SECRET}`)).status).toBe(503)
    process.env.PLATFORM_SOCIAL_API_SECRET = "court"
    expect((await call("Bearer court")).status).toBe(503)
    expect(store.insertPost).not.toHaveBeenCalled()
  })

  it.each([undefined, "Bearer faux", `Bearer ${SECRET}x`, SECRET])("secret %s : 401, rien d'écrit", async (auth) => {
    expect((await call(auth)).status).toBe(401)
    expect(store.insertPost).not.toHaveBeenCalled()
  })

  it("bon secret : programmée", async () => {
    const res = await call(`Bearer ${SECRET}`)
    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({ id: 11, duplicate: false, scheduledAt: "2099-01-05T08:07:00.000Z" })
    expect(store.insertPost).toHaveBeenCalledWith(expect.objectContaining({ slot: "groomflow", createdByUserId: "api" }))
  })

  it("même clé deux fois : aucune seconde publication", async () => {
    store.findByKey.mockResolvedValue({ id: 11, status: "published", scheduledAt: new Date("2026-01-01T00:00:00Z") })
    const res = await call(`Bearer ${SECRET}`)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ id: 11, duplicate: true, status: "published" })
    expect(store.insertPost).not.toHaveBeenCalled()
  })

  it("deux appels simultanés : le second retrouve la ligne du premier", async () => {
    store.insertPost.mockResolvedValue(null)
    store.findByKey.mockResolvedValueOnce(null).mockResolvedValue({ id: 11, status: "scheduled", scheduledAt: new Date() })
    expect(await (await call(`Bearer ${SECRET}`)).json()).toMatchObject({ id: 11, duplicate: true })
  })

  it("chemin d'une entreprise : refusé", async () => {
    const res = await call(`Bearer ${SECRET}`, { ...body, mediaPaths: ["flow-social/company-1-a.jpg"] })
    expect(res.status).toBe(400)
    expect(store.insertPost).not.toHaveBeenCalled()
  })

  it("compte non connecté : 409", async () => {
    store.getAccount.mockResolvedValue(null)
    expect((await call(`Bearer ${SECRET}`)).status).toBe(409)
  })
})

describe("L182 — envoi des médias", () => {
  it("admin d'entreprise sans secret : refusé, aucun jeton", async () => {
    await expect(upload()).rejects.toThrow("refusé")
    expect((await upload("Bearer faux")).status).toBe(401)
    expect(handleUpload).not.toHaveBeenCalled()
  })

  it.each([
    ["super-admin", undefined],
    ["secret", `Bearer ${SECRET}`],
  ])("%s : préfixe plateforme seulement, limites par type", async (label, auth) => {
    admin.ok = label === "super-admin"
    expect((await upload(auth)).status).toBe(200)
    const gen = handleUpload.mock.calls[0][0].onBeforeGenerateToken
    await expect(gen("flow-social/company-1-a.jpg")).rejects.toThrow()
    expect(await gen("flow-social/platform-a.jpg")).toMatchObject({ allowedContentTypes: ["image/jpeg"], maximumSizeInBytes: 8 * 1024 * 1024 })
    expect(await gen("flow-social/platform-a.mp4")).toMatchObject({ allowedContentTypes: ["video/mp4"], maximumSizeInBytes: 100 * 1024 * 1024 })
  })
})

describe("L182 — écrans réservés au super-admin", () => {
  it("page : refus avant toute lecture", async () => {
    await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow("refusé")
    expect(store.listAccounts).not.toHaveBeenCalled()
    expect(store.listPosts).not.toHaveBeenCalled()
  })

  it("actions : refus, aucune écriture", async () => {
    await expect(actions.scheduleAction(body)).rejects.toThrow("refusé")
    await expect(actions.cancelAction(1)).rejects.toThrow("refusé")
    await expect(actions.retryAction(1)).rejects.toThrow("refusé")
    await expect(actions.disconnectAction("detailflow")).rejects.toThrow("refusé")
    await expect(actions.chooseAccountAction("detailflow", "42")).rejects.toThrow("refusé")
    for (const f of [store.insertPost, store.cancelPost, store.retryPost, store.deleteAccount, store.saveAccount]) {
      expect(f).not.toHaveBeenCalled()
    }
  })

  it("connexion : refus, puis départ avec state et cookie pour le super-admin", async () => {
    const req = new Request("https://site.test/api/platform-social/connect?slot=groomflow")
    await expect(connectRoute(req)).rejects.toThrow("refusé")
    admin.ok = true
    const res = await connectRoute(req)
    expect(res.headers.get("location")).toContain("instagram.com/oauth/authorize")
    expect(res.headers.get("set-cookie")).toContain("platform_social_oauth=")
  })

  it("retour Meta plateforme : refus sans super-admin, aucune lecture d'entreprise", async () => {
    const state = createOAuthState({ companyId: 0, userId: "sa1", nonce: "n", now: new Date(), platform: "groomflow" })
    const req = new NextRequest(`https://site.test/api/flow/instagram/callback?code=C&state=${state}`, {
      headers: { cookie: "platform_social_oauth=n" },
    })
    await expect(callbackRoute(req)).rejects.toThrow("refusé")
    expect(requireCompanyMember).not.toHaveBeenCalled()
    expect(store.saveAccount).not.toHaveBeenCalled()
  })

  it("retour Meta : un state d'entreprise n'ouvre jamais le chemin plateforme", async () => {
    admin.ok = true
    const state = createOAuthState({ companyId: 2, userId: "sa1", nonce: "n", now: new Date() })
    const res = await callbackRoute(new NextRequest(`https://site.test/api/flow/instagram/callback?code=C&state=${state}`))
    expect(res.headers.get("location")).toContain("/admin/flow/instagram")
    expect(store.saveAccount).not.toHaveBeenCalled()
  })

  it("retour Meta plateforme sans cookie anti-CSRF : refusé, rien d'enregistré", async () => {
    admin.ok = true
    const state = createOAuthState({ companyId: 0, userId: "sa1", nonce: "n", now: new Date(), platform: "groomflow" })
    const res = await callbackRoute(new NextRequest(`https://site.test/api/flow/instagram/callback?code=C&state=${state}`))
    expect(res.headers.get("location")).toContain("/super-admin/reseaux?erreur=state")
    expect(store.saveAccount).not.toHaveBeenCalled()
    expect(saveCompanyAccount).not.toHaveBeenCalled()
  })
})

describe("L182 — un compte Instagram par emplacement", () => {
  const input = (providerUserId: string) => ({
    providerUserId,
    username: "x",
    tokenCiphertext: "c",
    expiresAt: null,
    connectedByUserId: "sa1",
    now: new Date(),
  })
  beforeEach(() => {
    store.listAccounts.mockResolvedValue({ available: true, accounts: [{ slot: "detailflow", providerUserId: "1" }] })
  })

  it.each([
    ["compte déjà pris par l'autre emplacement", "groomflow" as const, "1"],
    ["emplacement relié à un autre compte", "detailflow" as const, "2"],
  ])("%s : refusé, rien d'enregistré", async (_l, slot, id) => {
    expect(await connectAccount(slot, input(id))).toBe(false)
    expect(store.saveAccount).not.toHaveBeenCalled()
  })

  it.each([
    ["reconnexion du même compte", "detailflow" as const, "1"],
    ["second compte distinct", "groomflow" as const, "2"],
  ])("%s : enregistré", async (_l, slot, id) => {
    expect(await connectAccount(slot, input(id))).toBe(true)
    expect(store.saveAccount).toHaveBeenCalledWith(slot, expect.objectContaining({ providerUserId: id }))
  })
})

describe("L182 — cron", () => {
  const run = (auth?: string) =>
    cronRoute(new Request("https://site.test/api/cron/platform-social", { headers: auth ? { authorization: auth } : {} }))

  it("sans CRON_SECRET valide : 401, aucune lecture", async () => {
    expect((await run("Bearer faux")).status).toBe(401)
    expect(store.findDuePosts).not.toHaveBeenCalled()
  })

  it("publication bloquée « en cours » : e-mail au super-admin", async () => {
    store.failStuckPosts.mockResolvedValue([{ id: 3, slot: "detailflow", kind: "reel" }])
    const res = await run("Bearer cron-secret")
    expect(await res.json()).toMatchObject({ ok: true, stuck: 1 })
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: ["sa@detailflow.test"] }))
  })
})
