import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L111 — si l'application est déployée avant la migration boutique, l'espace
 * pro reste utilisable : pas d'entrée « Boutique », erreur journalisée, aucune
 * exception dans le menu. Le super-admin reçoit un message clair.
 */
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/admin", () => ({ requireSuperAdmin: async () => ({ id: "super" }) }))

const state = { error: null as unknown }
vi.mock("@/lib/db", () => {
  const chain: Record<string, unknown> = {}
  for (const k of ["from", "innerJoin", "where", "values", "set"]) chain[k] = () => chain
  chain.limit = () => (state.error ? Promise.reject(state.error) : Promise.resolve([]))
  chain.returning = () => (state.error ? Promise.reject(state.error) : Promise.resolve([{ id: 1 }]))
  return { db: { select: () => chain, insert: () => chain, update: () => chain } }
})

const missing = Object.assign(new Error("wrapped"), { cause: { code: "42P01" } })

describe("L111 — tables boutique absentes", () => {
  beforeEach(() => {
    state.error = null
  })

  it("le menu ne lève jamais : false + journal (table absente ou base indisponible)", async () => {
    const { hasVisibleOffers } = await import("@/lib/shop/store")
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    state.error = missing
    await expect(hasVisibleOffers("2026-12-01")).resolves.toBe(false)
    expect(String(log.mock.calls[0][0])).toContain("migration L111")
    state.error = new Error("connexion perdue")
    await expect(hasVisibleOffers("2026-12-01")).resolves.toBe(false)
    expect(log).toHaveBeenCalledTimes(2)
    log.mockRestore()
  })

  it("super-admin : message clair au lieu d'une erreur 500", async () => {
    const { savePartnerAction } = await import("@/app/super-admin/boutique/actions")
    state.error = missing
    const f = new FormData()
    f.set("name", "Partenaire")
    const r = await savePartnerAction(null, f)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain("migration boutique-partenaires")
    state.error = new Error("autre")
    await expect(savePartnerAction(null, f)).rejects.toThrow("autre")
  })

  it("câblage : le menu et « Plus » lisent l'offre côté serveur ; l'écran répond 404 sans offre", () => {
    const layout = readFileSync("app/admin/(dashboard)/layout.tsx", "utf8")
    const plus = readFileSync("app/admin/(dashboard)/plus/page.tsx", "utf8")
    for (const src of [layout, plus]) expect(src).toContain("shop: await hasVisibleOffers(shopToday())")
    const page = readFileSync("app/admin/(dashboard)/boutique/page.tsx", "utf8")
    expect(page).toContain("if (offers.length === 0) notFound()")
    expect(page).toContain("requireCompanyMember()")
    const sa = readFileSync("app/super-admin/boutique/page.tsx", "utf8")
    expect(sa).toContain("await requireSuperAdmin()")
    const actions = readFileSync("app/super-admin/boutique/actions.ts", "utf8")
    const exported = actions.match(/export async function \w+\([^)]*\)[^{]*\{\n\s+await requireSuperAdmin\(\)/g) ?? []
    // L172 : + « Donner un accès » et « Retirer l'accès » ; main : + récupération des photos.
    expect(exported.length).toBe(7)
    expect(actions.match(/export async function/g)?.length).toBe(7)
  })
})
