import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L93 — garde par défaut : le Collaborateur (EMPLOYEE) est refusé partout sauf là où `ALL_ROLES` est passé.
 * Tout est simulé (aucune base).
 */
const state = vi.hoisted(() => ({
  session: null as null | { user: { id: string; email: string; name: string } },
  queue: [] as unknown[][],
  tenantId: 1,
  teamFeature: true,
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => state.teamFeature }))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async () => state.session } } }))
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`)
  },
  notFound: () => {
    throw new Error("NOT_FOUND")
  },
}))
vi.mock("@/lib/tenant", () => ({
  getCurrentTenant: async () => ({ id: state.tenantId, name: "T", slug: "t" }),
  getTenantFromMembership: async () => null,
}))
vi.mock("@/lib/db", () => {
  const chain: Record<string, unknown> = {}
  for (const m of ["select", "from", "where", "innerJoin", "orderBy"]) chain[m] = () => chain
  chain.limit = async () => state.queue.shift() ?? []
  return { db: chain }
})

import { requireCompanyMember, requireAdmin, getCompanyMemberContext, ALL_ROLES } from "@/lib/admin"

/** File : 1) drapeau super-admin, 2) appartenance. */
function as(role: string | null, superAdmin = false) {
  state.session = { user: { id: "u1", email: "u1@x.fr", name: "U" } }
  state.queue = [[{ superAdmin }], role ? [{ role }] : []]
}

beforeEach(() => {
  state.tenantId = 1
  state.session = null
  state.queue = []
  state.teamFeature = true
})

describe("L93 — refus par défaut du Collaborateur", () => {
  it("L94 — formule sans team_members (rétrogradation) : le Collaborateur n'a plus aucun accès, le gérant si", async () => {
    state.teamFeature = false
    as("EMPLOYEE")
    await expect(requireCompanyMember(ALL_ROLES)).rejects.toThrow("NOT_FOUND")
    as("EMPLOYEE")
    expect(await getCompanyMemberContext(ALL_ROLES)).toBeNull()
    as("OWNER")
    expect((await requireCompanyMember()).role).toBe("OWNER")
  })

  it("requireCompanyMember() sans rôles refuse EMPLOYEE (404)", async () => {
    as("EMPLOYEE")
    await expect(requireCompanyMember()).rejects.toThrow("NOT_FOUND")
  })

  it("requireAdmin() sans rôles refuse EMPLOYEE", async () => {
    as("EMPLOYEE")
    await expect(requireAdmin()).rejects.toThrow("NOT_FOUND")
  })

  it.each(["OWNER", "ADMIN"])("requireCompanyMember() accepte %s", async (role) => {
    as(role)
    expect((await requireCompanyMember()).role).toBe(role)
  })

  it("le super-admin passe toujours", async () => {
    as(null, true)
    expect((await requireCompanyMember()).isSuperAdmin).toBe(true)
  })

  it("avec ALL_ROLES, EMPLOYEE est accepté", async () => {
    as("EMPLOYEE")
    expect((await requireCompanyMember(ALL_ROLES)).role).toBe("EMPLOYEE")
  })

  it("un rôle inconnu est refusé même avec ALL_ROLES", async () => {
    as("STAGIAIRE")
    await expect(requireCompanyMember(ALL_ROLES)).rejects.toThrow("NOT_FOUND")
  })

  it("tenant B : un collaborateur du tenant A (aucune appartenance à B) est refusé, même avec ALL_ROLES", async () => {
    state.tenantId = 2
    as(null)
    await expect(requireCompanyMember(ALL_ROLES)).rejects.toThrow("NOT_FOUND")
  })

  it("retrait : l'appartenance est relue à chaque requête, l'accès est coupé au prochain appel", async () => {
    as("EMPLOYEE")
    expect((await requireCompanyMember(ALL_ROLES)).role).toBe("EMPLOYEE")
    as(null) // ligne supprimée
    await expect(requireCompanyMember(ALL_ROLES)).rejects.toThrow("NOT_FOUND")
  })

  it("getCompanyMemberContext() (routes API) : null pour EMPLOYEE par défaut, contexte avec ALL_ROLES", async () => {
    as("EMPLOYEE")
    expect(await getCompanyMemberContext()).toBeNull()
    as("EMPLOYEE")
    expect((await getCompanyMemberContext(ALL_ROLES))?.role).toBe("EMPLOYEE")
  })

  it("sans session : redirection vers la connexion", async () => {
    await expect(requireCompanyMember(ALL_ROLES)).rejects.toThrow("REDIRECT:/admin/login")
  })
})
