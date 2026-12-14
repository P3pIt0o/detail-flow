import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({
  member: { tenant: { id: 1, customSiteKey: "cleanyzer" as string | null }, role: "OWNER" },
  rows: [] as { companyId: number; cle: string; priceCents: number | null; priceKind: string; note: string }[],
  broken: false,
}))

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/tenant", () => ({ getCurrentTenant: vi.fn(async () => h.member.tenant) }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: vi.fn(async (roles?: string[]) => {
    if (roles && !roles.includes(h.member.role)) throw new Error("NOT_FOUND")
    return h.member
  }),
}))
// `eq` réduit à la valeur comparée : le faux `where` filtre ainsi par entreprise.
vi.mock("drizzle-orm", async (orig) => ({ ...(await orig<typeof import("drizzle-orm")>()), eq: (_c: unknown, v: unknown) => v }))
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: async (companyId: number) => {
          if (h.broken) throw new Error('relation "custom_site_prices" does not exist')
          return h.rows.filter((r) => r.companyId === companyId)
        },
      }),
    }),
    insert: () => ({
      values: (v: (typeof h.rows)[number]) => ({
        onConflictDoUpdate: async () => {
          if (h.broken) throw new Error("table absente")
          h.rows = [...h.rows.filter((r) => r.companyId !== v.companyId || r.cle !== v.cle), v]
        },
      }),
    }),
  },
}))

import { saveSitePrice } from "@/app/admin/(dashboard)/prix-site/actions"
import { getPublicSitePrices, getSitePrices, priceLinesFor } from "@/lib/custom-sites/prices.server"
import { getCurrentTenant } from "@/lib/tenant"
import { buildPlusGroups } from "@/lib/admin/nav"
import { defaultPrices } from "@/lib/custom-sites/prices"

const lines = priceLinesFor("cleanyzer")!
const cle = lines.find((l) => !l.noQuote)!.key
const save = (over: Partial<Parameters<typeof saveSitePrice>[0]> = {}) =>
  saveSitePrice({ cle, priceKind: "exact", amount: "66", note: "", ...over })

beforeEach(() => {
  h.member = { tenant: { id: 1, customSiteKey: "cleanyzer" }, role: "OWNER" }
  h.rows = []
  h.broken = false
})

describe("L184 — enregistrement des prix", () => {
  it("chaque site a des clés uniques préfixées par son nom", () => {
    for (const site of ["cleanyzer", "spirit-acs", "rozan"]) {
      const keys = priceLinesFor(site)!.map((l) => l.key)
      expect(keys.length).toBeGreaterThan(0)
      expect(new Set(keys).size).toBe(keys.length)
      expect(keys.every((k) => k.startsWith(`${site}:`))).toBe(true)
    }
  })

  it("enregistre en centimes pour l'entreprise connectée seulement ; B ne voit ni ne modifie A", async () => {
    expect(await save()).toEqual({ ok: true })
    expect(h.rows).toMatchObject([{ companyId: 1, cle, priceCents: 6600 }])
    expect((await getSitePrices("cleanyzer", 1))[cle].priceCents).toBe(6600)
    expect(await getSitePrices("cleanyzer", 2)).toEqual(defaultPrices(lines))

    h.member.tenant = { id: 2, customSiteKey: "cleanyzer" }
    await save({ amount: "1" })
    expect(h.rows.find((r) => r.companyId === 1)?.priceCents).toBe(6600)
  })

  it("refuse la clé d'un autre site et une entreprise sans site sur mesure", async () => {
    expect((await save({ cle: priceLinesFor("rozan")![0].key })).ok).toBe(false)
    h.member.tenant = { id: 3, customSiteKey: null }
    expect((await save()).ok).toBe(false)
    expect(h.rows).toEqual([])
  })

  it("refuse un montant invalide et le rôle EMPLOYEE", async () => {
    for (const amount of ["-1", "100000,01", "1,234", "abc", ""]) {
      expect((await save({ amount })).ok).toBe(false)
    }
    h.member.role = "EMPLOYEE"
    await expect(save()).rejects.toThrow("NOT_FOUND")
    expect(h.rows).toEqual([])
  })

  it("table absente : valeurs du code et message lisible", async () => {
    h.broken = true
    expect(await getSitePrices("cleanyzer", 1)).toEqual(defaultPrices(lines))
    expect((await save()).ok).toBe(false)
  })

  it("tenant illisible : valeurs du code, les signaux internes de Next remontent", async () => {
    vi.mocked(getCurrentTenant).mockRejectedValueOnce(new Error("base indisponible"))
    expect(await getPublicSitePrices("cleanyzer")).toEqual(defaultPrices(lines))
    vi.mocked(getCurrentTenant).mockRejectedValueOnce(Object.assign(new Error("dynamique"), { digest: "DYNAMIC_SERVER_USAGE" }))
    await expect(getPublicSitePrices("cleanyzer")).rejects.toThrow("dynamique")
  })

  it("entrée « Prix de mon site » : sites sur mesure, propriétaire ou administrateur", () => {
    const hrefs = (customSiteKey: string | null, canExport = true) =>
      buildPlusGroups({ intent: null, customSiteKey, canExport }).flatMap((g) => g.items.map((i) => i.href))
    expect(hrefs("cleanyzer")).toContain("/admin/prix-site")
    expect(hrefs("spirit-acs")).toContain("/admin/prix-site")
    expect(hrefs(null)).not.toContain("/admin/prix-site")
    expect(hrefs("cleanyzer", false)).not.toContain("/admin/prix-site")
  })
})
