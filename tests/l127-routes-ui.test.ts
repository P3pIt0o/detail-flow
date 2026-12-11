import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L127 — routes, actions et service avec la base et l'API simulées :
 * sans clés = aucun effet ; rôle EMPLOYEE refusé ; photo ou visite d'une autre entreprise refusée.
 */
vi.mock("server-only", () => ({}))

const h = vi.hoisted(() => ({
  member: { tenant: { id: 1, timezone: "Europe/Paris", city: "Annecy" }, user: { id: "u1" }, role: "OWNER", isSuperAdmin: false },
  requireCalls: [] as unknown[],
  store: {} as Record<string, ReturnType<typeof vi.fn>>,
  blobGet: vi.fn(),
}))

vi.mock("@/lib/admin", () => ({
  requireCompanyMember: vi.fn(async (roles?: string[]) => {
    h.requireCalls.push(roles)
    if (roles && !h.member.isSuperAdmin && !roles.includes(h.member.role)) throw new Error("NEXT_NOT_FOUND")
    return h.member
  }),
}))

vi.mock("@/lib/flow/social/store", () => h.store)
vi.mock("@vercel/blob", () => ({ get: h.blobGet }))
vi.mock("@vercel/blob/client", () => ({ handleUpload: vi.fn(async () => ({ ok: true })) }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")

function resetStore() {
  for (const k of Object.keys(h.store)) delete h.store[k]
  Object.assign(h.store, {
    getAccount: vi.fn(async (companyId: number) =>
      companyId === 1 ? { id: 1, companyId: 1, providerUserId: "ig", username: "a", tokenCiphertext: "x", expiresAt: null, lastRefreshAt: null, autoPublish: false } : null,
    ),
    getCompletedVisit: vi.fn(async (companyId: number, id: number) => (companyId === 1 && id === 501 ? { id: 501, serviceName: "Formule A" } : null)),
    // L134 : données de la visite (légende de la bibliothèque) et rotation des titres
    getVisitPostDetails: vi.fn(async (companyId: number, id: number) =>
      companyId === 1 && id === 501 ? { id: 501, serviceName: "Formule A", brand: null, model: null, durationMin: null } : null,
    ),
    recentPostCaptions: vi.fn(async () => []),
    insertPost: vi.fn(async () => 77),
    findActivePostWithMedia: vi.fn(async () => null),
    getPost: vi.fn(async () => null),
    claimPost: vi.fn(async () => true),
    cancelPost: vi.fn(async () => true),
    retryPost: vi.fn(async () => true),
    setAutoPublish: vi.fn(async () => true),
    disconnectAccount: vi.fn(async () => {}),
    failStuckPosts: vi.fn(async () => 0),
    findDuePosts: vi.fn(async () => []),
    findAccountsExpiringBefore: vi.fn(async () => []),
    markPublished: vi.fn(),
    markRetry: vi.fn(),
    markFailed: vi.fn(),
    saveAccountToken: vi.fn(),
  })
}

function configure(on: boolean) {
  process.env.BETTER_AUTH_SECRET = "secret-de-test-l127-assez-long"
  process.env.CRON_SECRET = "cron-secret"
  process.env.NEXT_PUBLIC_SITE_URL = "https://site.test"
  if (on) {
    process.env.META_APP_ID = "app"
    process.env.META_APP_SECRET = "app-secret"
  } else {
    delete process.env.META_APP_ID
    delete process.env.META_APP_SECRET
  }
}

beforeEach(() => {
  resetStore()
  h.requireCalls = []
  h.member.role = "OWNER"
  h.member.isSuperAdmin = false
  h.blobGet.mockReset()
  configure(true)
})

const cronReq = () => new Request("https://site.test/api/cron/flow-social", { headers: { authorization: "Bearer cron-secret" } })

describe("L127 — sans clés Meta : aucun effet", () => {
  it("cron : réponse « non configuré », aucune requête base", async () => {
    configure(false)
    const { GET } = await import("@/app/api/cron/flow-social/route")
    const res = await GET(cronReq())
    expect(await res.json()).toEqual({ ok: true, skipped: "not_configured" })
    for (const fn of Object.values(h.store)) expect(fn).not.toHaveBeenCalled()
  })

  it("cron : CRON_SECRET exigé", async () => {
    const { GET } = await import("@/app/api/cron/flow-social/route")
    const res = await GET(new Request("https://site.test/api/cron/flow-social"))
    expect(res.status).toBe(401)
    expect(h.store.findDuePosts).not.toHaveBeenCalled()
  })

  it("image : 404 ; envoi de photo : 503 ; création : refusée", async () => {
    configure(false)
    const media = await import("@/app/api/flow/social/media/route")
    const { NextRequest } = await import("next/server")
    expect((await media.GET(new NextRequest("https://site.test/api/flow/social/media?p=x&e=1&s=y"))).status).toBe(404)
    const up = await import("@/app/api/flow/social/upload/route")
    expect((await up.POST(new NextRequest("https://site.test/api/flow/social/upload", { method: "POST", body: "{}" }))).status).toBe(503)
    const { createSocialPost } = await import("@/lib/flow/social/service")
    const r = await createSocialPost({ companyId: 1, userId: "u1", timezone: null, city: null }, { mediaPaths: ["flow-social/company-1-a.jpg"], format: "portrait", caption: "x", when: "evening", bookingId: null })
    expect(r.ok).toBe(false)
    expect(h.store.insertPost).not.toHaveBeenCalled()
  })
})

describe("L127 — image signée", () => {
  it("signature fausse : 404 sans lire le fichier ; signature valide : servie, jamais en cache partagé", async () => {
    const { GET } = await import("@/app/api/flow/social/media/route")
    const { NextRequest } = await import("next/server")
    const { signedMediaUrl } = await import("@/lib/flow/social/signing")
    expect((await GET(new NextRequest("https://site.test/api/flow/social/media?p=flow-social/company-1-a.jpg&e=99999999999999&s=faux"))).status).toBe(404)
    expect(h.blobGet).not.toHaveBeenCalled()
    h.blobGet.mockResolvedValue({ statusCode: 200, stream: new ReadableStream(), blob: {} })
    const res = await GET(new NextRequest(signedMediaUrl("https://site.test", "flow-social/company-1-a.jpg", new Date())))
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("private, no-store")
    expect(h.blobGet).toHaveBeenCalledWith("flow-social/company-1-a.jpg", { access: "private" })
  })
})

describe("L127 — rôles et entreprises", () => {
  it("chaque action exige OWNER/ADMIN ; EMPLOYEE refusé avant toute écriture", async () => {
    const a = await import("@/app/admin/(dashboard)/flow/instagram/actions")
    h.member.role = "EMPLOYEE"
    for (const run of [
      () => a.createSocialPostAction({ mediaPaths: [], format: "portrait", caption: "", when: "now", bookingId: null }),
      () => a.cancelSocialPostAction(11),
      () => a.retrySocialPostAction(11),
      () => a.setAutoPublishAction(true),
      () => a.disconnectSocialAction(),
    ]) {
      await expect(run()).rejects.toThrow("NEXT_NOT_FOUND")
    }
    expect(h.requireCalls.every((r) => JSON.stringify(r) === JSON.stringify(["OWNER", "ADMIN"]))).toBe(true)
    for (const k of ["insertPost", "cancelPost", "retryPost", "setAutoPublish", "disconnectAccount"]) expect(h.store[k]).not.toHaveBeenCalled()
  })

  it("actions : companyId de la garde, jamais du navigateur", async () => {
    const a = await import("@/app/admin/(dashboard)/flow/instagram/actions")
    await a.cancelSocialPostAction(21)
    expect(h.store.cancelPost).toHaveBeenCalledWith(1, 21)
    await a.disconnectSocialAction()
    expect(h.store.disconnectAccount).toHaveBeenCalledWith(1)
  })

  it("photo d'une autre entreprise : refusée", async () => {
    const { createSocialPost } = await import("@/lib/flow/social/service")
    const ctx = { companyId: 1, userId: "u1", timezone: "Europe/Paris", city: "Annecy" }
    for (const paths of [["flow-social/company-2-a.jpg"], ["photo-gallery/company-1-a.jpg"], [], ["a", "b", "c"]]) {
      const r = await createSocialPost(ctx, { mediaPaths: paths, format: "portrait", caption: "", when: "evening", bookingId: null })
      expect(r.ok).toBe(false)
    }
    expect(h.store.insertPost).not.toHaveBeenCalled()
  })

  it("visite d'une autre entreprise : refusée ; visite de A : légende de la bibliothèque (L134)", async () => {
    const { createSocialPost } = await import("@/lib/flow/social/service")
    const ctx = { companyId: 1, userId: "u1", timezone: "Europe/Paris", city: "Annecy" }
    const base = { mediaPaths: ["flow-social/company-1-a.jpg"], format: "square", caption: "", when: "evening" }
    expect((await createSocialPost(ctx, { ...base, bookingId: 601 })).ok).toBe(false)
    expect(h.store.insertPost).not.toHaveBeenCalled()
    const now = new Date("2026-11-29T08:00:00Z")
    const ok = await createSocialPost(ctx, { ...base, bookingId: 501 }, now)
    expect(ok).toMatchObject({ ok: true, status: "scheduled", scheduledAt: "2026-11-29T17:30:00.000Z" })
    expect(h.store.insertPost).toHaveBeenCalledWith(
      // L134 : toujours en portrait 4:5 ; prestation inconnue de la bibliothèque → catégorie par défaut, ville en hashtag
      expect.objectContaining({ companyId: 1, bookingId: 501, format: "portrait", caption: expect.stringContaining("#detailingannecy") }),
    )
    expect(h.store.getVisitPostDetails).toHaveBeenCalledWith(1, 501)
    expect(h.store.recentPostCaptions).toHaveBeenCalledWith(1, 5)
  })

  it("B sans compte connecté : ne publie pas", async () => {
    const { createSocialPost } = await import("@/lib/flow/social/service")
    const r = await createSocialPost({ companyId: 2, userId: "u2", timezone: null, city: null }, { mediaPaths: ["flow-social/company-2-a.jpg"], format: "portrait", caption: "x", when: "now", bookingId: null })
    expect(r.ok).toBe(false)
    expect(h.store.insertPost).not.toHaveBeenCalled()
  })
})

describe("L127 — écrans et branchements", () => {
  it("menu « Plus » > « Me faire connaître » : entrée Flow en tête", async () => {
    const { buildPlusGroups } = await import("@/lib/admin/nav")
    const g = buildPlusGroups({ intent: null, customSiteKey: null }).find((x) => x.id === "connaitre")!
    expect(g.items[0]).toMatchObject({ href: "/admin/flow", label: "Flow" })
    expect(g.items[0].hint).toBeUndefined()
  })

  it("pages et routes : garde OWNER/ADMIN côté serveur", () => {
    for (const f of [
      "app/admin/(dashboard)/flow/instagram/page.tsx",
      "app/admin/(dashboard)/flow/instagram/nouvelle/page.tsx",
      "app/api/flow/instagram/connect/route.ts",
      "app/api/flow/instagram/callback/route.ts",
      "app/api/flow/social/upload/route.ts",
    ]) {
      expect(read(f), f).toContain('requireCompanyMember(["OWNER", "ADMIN"])')
    }
  })

  it("sans clés : texte « arrive bientôt » et bouton désactivé", () => {
    const card = read("components/flow/social/connect-card.tsx")
    expect(card).toContain("COMING_SOON")
    expect(card).toMatch(/disabled\s/)
  })

  it("bouton de fin de visite sur la fiche du rendez-vous et la facture", () => {
    expect(read("app/admin/(dashboard)/reservations/[id]/page.tsx")).toContain("<PublishVisitCard")
    expect(read("app/admin/(dashboard)/factures/[id]/page.tsx")).toContain("<PublishVisitCard")
    expect(read("components/flow/social/publish-visit-card.tsx")).toContain("getCompletedVisit(companyId, bookingId)")
  })

  it("cron toutes les 30 min, jeton jamais envoyé au navigateur", () => {
    expect(JSON.parse(read("vercel.json")).crons).toContainEqual({ path: "/api/cron/flow-social", schedule: "*/30 * * * *" })
    for (const f of ["components/flow/social/social-dashboard.tsx", "components/flow/social/new-post-wizard.tsx"]) {
      expect(read(f)).not.toMatch(/tokenCiphertext|access_token/)
    }
    expect(read("app/admin/(dashboard)/flow/instagram/page.tsx")).not.toMatch(/tokenCiphertext=|token=\{/)
  })

  it("migration additive et idempotente", () => {
    const sql = read("scripts/flow-social-migration.sql").replace(/--.*$/gm, "")
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "social_accounts"')
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "flow_social_posts"')
    expect(sql).not.toMatch(/\bDROP\b|\bRENAME\b|ALTER COLUMN/i)
  })
})
