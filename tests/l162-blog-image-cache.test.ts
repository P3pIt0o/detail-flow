import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

/** L162 — Cache des images du blog : 60 s si publiée (200 et 304), jamais de cache sinon ; isolation tenants. */
const h = vi.hoisted(() => ({
  companies: {} as Record<string, { id: number; status: string; customSiteKey: string | null }>,
  session: null as null | { tenant: { id: number; customSiteKey: string | null } },
  published: new Set<string>(),
  blobGets: [] as string[],
  statusCode: 200,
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
  blogEnabledFor: async () => true,
  isPublishedBlogImage: async (companyId: number, p: string) => h.published.has(`${companyId}:${p}`),
}))
vi.mock("@vercel/blob", () => ({
  get: async (p: string) => {
    h.blobGets.push(p)
    return { statusCode: h.statusCode, stream: "img", blob: { contentType: "image/jpeg", etag: '"e"' } }
  },
}))

import { GET } from "@/app/api/blog-image/route"

const img = (company: string, p: string) =>
  GET(
    new NextRequest(`https://www.detailflow.fr/api/blog-image?company=${company}&p=${encodeURIComponent(p)}`, {
      headers: { "if-none-match": '"e"' },
    }),
  )

const PUB = "blog/company-12-publie.jpg"
const DRAFT_A = "blog/company-1-brouillon.jpg"

beforeEach(() => {
  h.companies = {
    "garage-a": { id: 1, status: "ACTIVE", customSiteKey: null },
    "garage-b": { id: 12, status: "ACTIVE", customSiteKey: null },
  }
  h.session = null
  h.published = new Set([`12:${PUB}`])
  h.blobGets = []
  h.statusCode = 200
})

describe("L162 — cache /api/blog-image", () => {
  it("C1 publiée : 60 s en 200 et en 304", async () => {
    for (const code of [200, 304]) {
      h.statusCode = code
      const r = await img("garage-b", PUB)
      expect(r.status).toBe(code)
      expect(r.headers.get("Cache-Control")).toBe("public, max-age=60, must-revalidate")
    }
  })

  it("C2 dépubliée : visiteur 404, membre en private no-store (200 et 304)", async () => {
    h.published = new Set()
    expect((await img("garage-b", PUB)).status).toBe(404)
    h.session = { tenant: { id: 12, customSiteKey: null } }
    for (const code of [200, 304]) {
      h.statusCode = code
      const r = await img("garage-b", PUB)
      expect(r.status).toBe(code)
      expect(r.headers.get("Cache-Control")).toBe("private, no-store")
    }
  })

  it("C3 tenants : B ne voit pas le brouillon de A ; image de A avec l'entreprise B → 404, sans lecture Blob", async () => {
    h.session = { tenant: { id: 12, customSiteKey: null } }
    expect((await img("garage-a", DRAFT_A)).status).toBe(404)
    expect((await img("garage-b", DRAFT_A)).status).toBe(404)
    expect(h.blobGets).toEqual([])
  })
})
