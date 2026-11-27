import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

/**
 * L78 — Routes d'images du blog (`/api/blog-image` GET, `/api/blog-upload` POST) appelées réellement,
 * dépendances simulées : un membre du tenant A ne lit jamais une image brouillon de B, `company-1-` ne
 * donne pas accès à `company-12-`, le téléversement est limité au préfixe de SA session.
 */
const h = vi.hoisted(() => ({
  companies: {} as Record<string, { id: number; status: string; customSiteKey: string | null }>,
  session: null as null | { tenant: { id: number; customSiteKey: string | null } },
  blogAllowed: true,
  published: new Set<string>(),
  blobGets: [] as string[],
  tokenPaths: [] as string[],
}))

vi.mock("drizzle-orm", async (orig) => ({
  ...(await orig<typeof import("drizzle-orm")>()),
  eq: (_c: unknown, v: unknown) => ({ val: v }),
}))
vi.mock("@/lib/db", () => {
  const q: Record<string, unknown> = {}
  let slug = ""
  q.from = () => q
  q.where = (c: { val: string }) => ((slug = c.val), q)
  q.limit = () => Promise.resolve(h.companies[slug] ? [h.companies[slug]] : [])
  return { db: { select: () => q } }
})
vi.mock("@/lib/admin", () => ({ getCompanyMemberContext: async () => h.session }))
vi.mock("@/lib/blog/server", () => ({
  blogEnabledFor: async () => h.blogAllowed,
  isPublishedBlogImage: async (companyId: number, p: string) => h.published.has(`${companyId}:${p}`),
}))
vi.mock("@vercel/blob", () => ({
  get: async (p: string) => {
    h.blobGets.push(p)
    return { statusCode: 200, stream: "img", blob: { contentType: "image/jpeg", etag: '"e"' } }
  },
}))
vi.mock("@vercel/blob/client", () => ({
  handleUpload: async ({
    body,
    onBeforeGenerateToken,
  }: {
    body: { payload: { pathname: string } }
    onBeforeGenerateToken: (p: string) => Promise<unknown>
  }) => {
    await onBeforeGenerateToken(body.payload.pathname)
    h.tokenPaths.push(body.payload.pathname)
    return { type: "blob.generate-client-token", clientToken: "t" }
  },
}))

import { GET } from "@/app/api/blog-image/route"
import { POST } from "@/app/api/blog-upload/route"

const img = (company: string, p: string) =>
  GET(new NextRequest(`https://www.detailflow.fr/api/blog-image?company=${company}&p=${encodeURIComponent(p)}`))
const upload = (pathname: string) =>
  POST(
    new NextRequest("https://app.detailflow.fr/api/blog-upload", {
      method: "POST",
      body: JSON.stringify({ type: "blob.generate-client-token", payload: { pathname } }),
    }),
  )

beforeEach(() => {
  h.companies = {
    "garage-a": { id: 1, status: "ACTIVE", customSiteKey: null },
    "garage-b": { id: 12, status: "ACTIVE", customSiteKey: null },
  }
  h.session = { tenant: { id: 1, customSiteKey: null } }
  h.blogAllowed = true
  h.published = new Set(["12:blog/company-12-publie.jpg"])
  h.blobGets = []
  h.tokenPaths = []
})

describe("L78 — GET /api/blog-image", () => {
  it("membre de A : image brouillon de B → 404, aucune lecture Blob", async () => {
    expect((await img("garage-b", "blog/company-12-brouillon.jpg")).status).toBe(404)
    expect(h.blobGets).toEqual([])
  })

  it("image de B demandée sous le slug de A (ou préfixe company-1- contre company-12-) → 404", async () => {
    expect((await img("garage-a", "blog/company-12-publie.jpg")).status).toBe(404)
    expect((await img("garage-a", "blog/company-12-brouillon.jpg")).status).toBe(404)
    expect(h.blobGets).toEqual([])
  })

  it("brouillon de A : visible par un membre de A, jamais par un visiteur", async () => {
    const own = await img("garage-a", "blog/company-1-brouillon.jpg")
    expect(own.status).toBe(200)
    expect(own.headers.get("cache-control")).toBe("private, no-store")
    h.session = null
    expect((await img("garage-a", "blog/company-1-brouillon.jpg")).status).toBe(404)
  })

  it("image publiée : servie à tous, cache public ; formule sans blog → plus publique", async () => {
    h.session = null
    const res = await img("garage-b", "blog/company-12-publie.jpg")
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toContain("public")
    h.blogAllowed = false
    expect((await img("garage-b", "blog/company-12-publie.jpg")).status).toBe(404)
  })

  it("chemin piégé, entreprise archivée ou paramètre manquant → refus", async () => {
    expect((await img("garage-a", "blog/company-1-../company-12-publie.jpg")).status).toBe(404)
    h.companies["garage-a"].status = "ARCHIVED"
    expect((await img("garage-a", "blog/company-1-brouillon.jpg")).status).toBe(404)
    expect((await GET(new NextRequest("https://www.detailflow.fr/api/blog-image?company=garage-a"))).status).toBe(400)
  })

  it("entreprise suspendue : image publiée → 404, comme le sitemap", async () => {
    h.session = null
    h.companies["garage-b"].status = "SUSPENDED"
    expect((await img("garage-b", "blog/company-12-publie.jpg")).status).toBe(404)
    expect(h.blobGets).toEqual([])
  })
})

describe("L78 — POST /api/blog-upload", () => {
  it("non connecté → 401 ; formule sans blog → 403", async () => {
    h.session = null
    expect((await upload("blog/company-1-x.jpg")).status).toBe(401)
    h.session = { tenant: { id: 1, customSiteKey: null } }
    h.blogAllowed = false
    expect((await upload("blog/company-1-x.jpg")).status).toBe(403)
    expect(h.tokenPaths).toEqual([])
  })

  it("préfixe de SA session seulement : company-12- refusé pour le tenant 1, chemin « .. » refusé", async () => {
    expect((await upload("blog/company-12-x.jpg")).status).toBe(400)
    expect((await upload("blog/company-1-../company-12-x.jpg")).status).toBe(400)
    expect((await upload("autre/company-1-x.jpg")).status).toBe(400)
    expect(h.tokenPaths).toEqual([])
    expect((await upload("blog/company-1-x.jpg")).status).toBe(200)
    expect(h.tokenPaths).toEqual(["blog/company-1-x.jpg"])
  })
})
