import { describe, expect, it, vi } from "vitest"

/** L157 (relecture sécurité) : `/api/gallery-image` ne sert que les photos du tenant demandé. */
const companiesRows = [
  { id: 1, slug: "tenant-a", status: "ACTIVE" },
  { id: 2, slug: "tenant-b", status: "ACTIVE" },
]
const photos = [{ id: 1, companyId: 1, beforeImageUrl: "a-before", afterImageUrl: "a-after" }]
const get = vi.hoisted(() => vi.fn(async () => null))

type Cond = (row: Record<string, unknown>) => boolean
vi.mock("@vercel/blob", () => ({ get }))
vi.mock("@/lib/db/schema", () => ({
  companies: { __t: "companies", id: "id", slug: "slug", status: "status" },
  beforeAfterGallery: { __t: "gallery", id: "id", companyId: "companyId", beforeImageUrl: "beforeImageUrl", afterImageUrl: "afterImageUrl" },
}))
vi.mock("drizzle-orm", () => ({
  eq: (col: string, v: unknown): Cond => (row) => row[col] === v,
  and: (...c: Cond[]): Cond => (row) => c.every((f) => f(row)),
  or: (...c: Cond[]): Cond => (row) => c.some((f) => f(row)),
}))
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({
      from: (table: { __t: string }) => ({
        where: (cond: Cond) => ({
          limit: async () => ((table.__t === "companies" ? companiesRows : photos) as Array<Record<string, unknown>>).filter(cond),
        }),
      }),
    }),
  },
}))

import { GET } from "@/app/api/gallery-image/route"

const call = (company: string, p: string) =>
  GET({ nextUrl: new URL(`http://x/api/gallery-image?company=${company}&p=${p}`), headers: new Headers() } as never)

describe("L157 isolation des images de réalisations", () => {
  it("le tenant B ne peut pas servir la photo du tenant A", async () => {
    expect((await call("tenant-b", "a-before")).status).toBe(404)
    expect(get).not.toHaveBeenCalled()
    await call("tenant-a", "a-before")
    expect(get).toHaveBeenCalledTimes(1)
  })
})
