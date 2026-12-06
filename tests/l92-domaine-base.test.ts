import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * L92 — le VRAI `store.ts` et la VRAIE résolution `lib/tenant.ts` face à une fausse
 * base à deux entreprises qui évalue les conditions : retirer un filtre `companyId`
 * ou `status` fait échouer ces tests.
 */
vi.mock("server-only", () => ({}))

type Row = Record<string, unknown>
type Cond = (row: Row) => boolean

const h = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  fail: null as unknown,
  headers: new Map<string, string>(),
  session: null as null | { user: { id: string } },
}))

vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }))
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (k: string) => h.headers.get(k.toLowerCase()) ?? null }),
}))
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND") } }))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async () => h.session } } }))

vi.mock("@/lib/db/schema", () => {
  const table = (name: string, cols: string[]) => ({ __t: name, ...Object.fromEntries(cols.map((c) => [c, c])) })
  return {
    companyDomains: table("domains", [
      "id", "companyId", "domain", "status", "verificationToken", "vercelAddedAt", "verifiedAt", "lastCheckedAt",
      "lastCheckError", "entitlementLostAt", "detachedAt", "createdAt", "updatedAt",
    ]),
    companies: table("companies", ["id", "slug", "status", "name", "createdAt"]),
    companyMembers: table("members", ["userId", "companyId", "role"]),
    user: table("user", ["id", "superAdmin"]),
  }
})

vi.mock("drizzle-orm", () => ({
  eq: (c: string, v: unknown): Cond => (r) => r[c] === v,
  ne: (c: string, v: unknown): Cond => (r) => r[c] != null && r[c] !== v,
  and: (...cs: Cond[]): Cond => (r) => cs.every((c) => c(r)),
  asc: (c: string) => c,
  sql: () => "sql",
}))

vi.mock("@/lib/db", () => {
  type T = { __t: string }
  const rowsOf = (t: T) => {
    if (h.fail) throw h.fail
    return (h.tables[t.__t] ??= [])
  }
  const project = (fields: Record<string, string> | undefined, r: Row) =>
    fields ? Object.fromEntries(Object.entries(fields).map(([k, c]) => [k, r[c]])) : { ...r }
  const thenable = <V,>(run: () => V) => ({
    then: (res: (v: V) => unknown, rej: (e: unknown) => unknown) => {
      try {
        return Promise.resolve(run()).then(res, rej)
      } catch (e) {
        return Promise.reject(e).then(res, rej)
      }
    },
  })
  const db = {
    select: (fields?: Record<string, string>) => ({
      from: (t: T) => {
        let cond: Cond = () => true
        let lim = Infinity
        const q = {
          where: (c: Cond) => ((cond = c), q),
          innerJoin: () => q,
          orderBy: () => q,
          limit: (n: number) => ((lim = n), q),
          ...thenable(() => rowsOf(t).filter(cond).slice(0, lim).map((r) => project(fields, r))),
        }
        return q
      },
    }),
    insert: (t: T) => ({
      values: (v: Row) => ({
        onConflictDoUpdate: async ({ set }: { set: Row }) => {
          const existing = rowsOf(t).find((r) => r.companyId === v.companyId)
          if (existing) Object.assign(existing, set)
          else rowsOf(t).push({ id: rowsOf(t).length + 100, ...v })
        },
      }),
    }),
    update: (t: T) => ({
      set: (v: Row) => ({
        where: (c: Cond) => {
          const apply = () => {
            const hit = rowsOf(t).filter(c)
            for (const r of hit) {
              if (v.status === "ACTIVE" && rowsOf(t).some((o) => o !== r && o.domain === r.domain && o.status === "ACTIVE")) {
                throw Object.assign(new Error("duplicate"), { code: "23505" })
              }
              Object.assign(r, v)
            }
            return hit
          }
          return {
            returning: async (fields: Record<string, string>) => apply().map((r) => project(fields, r)),
            ...thenable(() => void apply()),
          }
        },
      }),
    }),
  }
  return { db }
})

import * as store from "@/lib/custom-domains/store"
import { getCurrentTenant, resolvePublicRequestTenant, resolveRequestTenant } from "@/lib/tenant"

const A = 1
const B = 2
const DA = "reservation.garage-a.fr"
const now = new Date("2026-12-01T10:00:00Z")
const DAY = 24 * 3600 * 1000

function domainRow(over: Row): Row {
  return {
    id: over.companyId,
    domain: DA,
    status: "PENDING",
    verificationToken: "df-x",
    vercelAddedAt: null,
    verifiedAt: null,
    lastCheckedAt: null,
    lastCheckError: null,
    entitlementLostAt: null,
    detachedAt: null,
    ...over,
  }
}

beforeEach(() => {
  h.fail = null
  h.session = null
  h.headers = new Map()
  h.tables = {
    companies: [
      { id: A, slug: "garage-a", status: "ACTIVE", name: "Garage A", createdAt: now },
      { id: B, slug: "garage-b", status: "ACTIVE", name: "Garage B", createdAt: now },
    ],
    members: [{ userId: "user-b", companyId: B, role: "OWNER" }],
    user: [{ id: "user-b", superAdmin: false }],
    domains: [
      domainRow({ companyId: A, status: "ACTIVE", verificationToken: "df-a" }),
      domainRow({ companyId: B, domain: "rdv.garage-b.fr", verificationToken: "df-b" }),
    ],
  }
  vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true")
  vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.fr")
})
afterEach(() => vi.unstubAllEnvs())

const domains = () => h.tables.domains

describe("L92 — store : isolation par entreprise", () => {
  it("B ne lit que sa ligne", async () => {
    expect((await store.getCompanyDomain(B))?.domain).toBe("rdv.garage-b.fr")
    expect((await store.getCompanyDomain(A))?.verificationToken).toBe("df-a")
    expect(await store.getCompanyDomain(3)).toBeNull()
  })

  it("B ne détache pas le domaine de A", async () => {
    await store.detachDomain(B, now)
    expect(domains()[0].status).toBe("ACTIVE")
    expect(domains()[1].status).toBe("DETACHED")
  })

  it("recordCheck / markVercelAdded / setEntitlementLost ne touchent que l'entreprise visée", async () => {
    await store.recordCheck(B, "txt_missing", now)
    await store.markVercelAdded(B, "rdv.garage-b.fr", now)
    await store.setEntitlementLost(B, now, now) // B n'est pas ACTIVE : aucun effet
    expect(domains()[0]).toMatchObject({ lastCheckError: null, vercelAddedAt: null, entitlementLostAt: null })
    expect(domains()[1]).toMatchObject({ lastCheckError: "txt_missing", vercelAddedAt: now, entitlementLostAt: null })
  })

  it("B ne peut pas activer le domaine actif de A (ni par sa ligne, ni par celle de A)", async () => {
    domains()[1].domain = DA
    expect(await store.isDomainActiveElsewhere(DA, B)).toBe(true)
    expect(await store.isDomainActiveElsewhere(DA, A)).toBe(false)
    expect(await store.activateDomain(B, DA, now)).toBe("taken")
    expect(domains()[1].status).toBe("PENDING")
  })

  it("upsert : la saisie de B garde son code et ne touche pas A", async () => {
    await store.upsertPendingDomain(B, "autre.garage-b.fr", "df-nouveau", now)
    expect(domains()[1]).toMatchObject({ domain: "autre.garage-b.fr", status: "PENDING", verificationToken: "df-b" })
    expect(domains()[0]).toMatchObject({ domain: DA, status: "ACTIVE" })
  })
})

describe("L92 — résolution d'un domaine", () => {
  it("actif → bon tenant", async () => {
    expect((await store.findActiveTenantByDomain(DA, now))?.id).toBe(A)
  })

  it.each([
    ["en attente", () => void (domains()[0].status = "PENDING")],
    ["détaché", () => void (domains()[0].status = "DETACHED")],
    ["archivé", () => void (h.tables.companies[0].status = "ARCHIVED")],
    ["droit perdu depuis 30 jours", () => void (domains()[0].entitlementLostAt = new Date(now.getTime() - 30 * DAY))],
  ])("%s → null", async (_label, mutate) => {
    mutate()
    expect(await store.findActiveTenantByDomain(DA, now)).toBeNull()
  })

  it("droit perdu depuis 29 jours → encore servi", async () => {
    domains()[0].entitlementLostAt = new Date(now.getTime() - 29 * DAY)
    expect((await store.findActiveTenantByDomain(DA, now))?.id).toBe(A)
  })

  it("inconnu → null", async () => {
    expect(await store.findActiveTenantByDomain("inconnu.garage-z.fr", now)).toBeNull()
  })
})

describe("L92 — getCurrentTenant sur un domaine personnalisé", () => {
  const onHost = (host: string, extra: Record<string, string> = {}) => {
    h.headers = new Map(Object.entries({ host, "x-tenant-kind": "custom-domain", "x-tenant-slug": "", ...extra }))
  }

  it("domaine actif de A → A", async () => {
    onHost(DA)
    expect((await getCurrentTenant())?.id).toBe(A)
  })

  it("le slug et ?tenant= sont ignorés : seul l'hôte vérifié compte", async () => {
    onHost(DA, { "x-tenant-slug": "garage-b" })
    expect((await getCurrentTenant())?.id).toBe(A)
  })

  it("domaine inconnu ou en attente : null, sans repli sur l'entreprise de l'utilisateur connecté", async () => {
    h.session = { user: { id: "user-b" } }
    onHost("rdv.garage-b.fr") // B est en attente
    expect(await getCurrentTenant()).toBeNull()
    expect(await resolveRequestTenant()).toBeNull()
    expect(await resolvePublicRequestTenant()).toBeNull()
    onHost("inconnu.garage-z.fr")
    expect(await resolvePublicRequestTenant()).toBeNull()
  })

  it("table absente → null (pas d'erreur)", async () => {
    h.fail = Object.assign(new Error("relation does not exist"), { code: "42P01" })
    onHost(DA)
    expect(await getCurrentTenant()).toBeNull()
  })

  it("en-tête custom-domain usurpé sur detailflow.fr → null", async () => {
    onHost("www.detailflow.fr")
    expect(await getCurrentTenant()).toBeNull()
  })

  it("interrupteur coupé : en-tête ignoré, comportement historique (slug)", async () => {
    vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "false")
    onHost(DA, { "x-tenant-slug": "garage-b" })
    expect((await getCurrentTenant())?.id).toBe(B)
  })

  it("hors domaine personnalisé : résolution par slug inchangée", async () => {
    h.headers = new Map(Object.entries({ host: "garage-b.detailflow.fr", "x-tenant-kind": "tenant", "x-tenant-slug": "garage-b" }))
    expect((await getCurrentTenant())?.id).toBe(B)
  })
})
