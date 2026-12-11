import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: {} }))

import {
  processCustomDomains,
  removeDomain,
  saveDomain,
  verifyNow,
  type DomainDeps,
  type DomainStore,
} from "@/lib/custom-domains/service"
import type { CompanyDomainRow } from "@/lib/custom-domains/store"
import type { VercelDomainsClient } from "@/lib/custom-domains/vercel"

/**
 * L92 — service : preuve TXT avant tout appel Vercel, un seul domaine actif,
 * tenant B ne voit / ne vérifie / ne retire pas le domaine de A, cron (grâce 30 j).
 * Vercel et DNS simulés, aucun réseau.
 */

const A = 1
const B = 2
const DOMAIN = "reservation.garage-a.fr"
const DAY = 24 * 3600 * 1000

function makeStore(rows: CompanyDomainRow[]) {
  const calls: string[] = []
  const store: DomainStore = {
    getCompanyDomain: async (companyId) => rows.find((r) => r.companyId === companyId) ?? null,
    isDomainActiveElsewhere: async (domain, companyId) =>
      rows.some((r) => r.domain === domain && r.status === "ACTIVE" && r.companyId !== companyId),
    upsertPendingDomain: async (companyId, domain, token, now) => {
      calls.push(`upsert:${companyId}`)
      const r = rows.find((x) => x.companyId === companyId)
      const reset = {
        domain,
        status: "PENDING" as const,
        vercelAddedAt: null,
        verifiedAt: null,
        lastCheckedAt: null,
        lastCheckError: null,
        entitlementLostAt: null,
        detachedAt: null,
      }
      if (r) Object.assign(r, reset)
      else rows.push({ id: rows.length + 1, companyId, verificationToken: token, ...reset })
      void now
    },
    recordCheck: async (companyId, error, now) => {
      const r = rows.find((x) => x.companyId === companyId)
      if (r) Object.assign(r, { lastCheckError: error, lastCheckedAt: now })
    },
    markVercelAdded: async (companyId, domain, now) => {
      const r = rows.find((x) => x.companyId === companyId && x.domain === domain && x.status === "PENDING")
      if (r) r.vercelAddedAt = now
    },
    activateDomain: async (companyId, domain, now) => {
      if (rows.some((x) => x.domain === domain && x.status === "ACTIVE" && x.companyId !== companyId)) return "taken"
      const r = rows.find((x) => x.companyId === companyId && x.domain === domain && x.status === "PENDING")
      if (!r) return "missing"
      Object.assign(r, { status: "ACTIVE", verifiedAt: now, lastCheckError: null })
      return "ok"
    },
    detachDomain: async (companyId, now) => {
      calls.push(`detach:${companyId}`)
      const r = rows.find((x) => x.companyId === companyId)
      if (r) Object.assign(r, { status: "DETACHED", detachedAt: now })
    },
    setEntitlementLost: async (companyId, at) => {
      const r = rows.find((x) => x.companyId === companyId && x.status === "ACTIVE")
      if (r) r.entitlementLostAt = at
    },
    listDomainsByStatus: async (status, limit) => rows.filter((r) => r.status === status).slice(0, limit),
  }
  return { store, calls }
}

function makeVercel(state = { verified: true, misconfigured: false }) {
  const calls: string[] = []
  const vercel: VercelDomainsClient = {
    addDomain: vi.fn(async (d: string) => (calls.push(`add:${d}`), { ok: true as const, value: true as const })),
    getDomainState: vi.fn(async (d: string) => (calls.push(`state:${d}`), { ok: true as const, value: state })),
    removeDomain: vi.fn(async (d: string) => (calls.push(`remove:${d}`), { ok: true as const, value: true as const })),
  }
  return { vercel, calls }
}

let now = new Date("2026-12-01T10:00:00Z")
let tokens = 0

function deps(over: Partial<DomainDeps> & { rows?: CompanyDomainRow[]; txt?: Record<string, string[]> } = {}) {
  const rows = over.rows ?? []
  const { store, calls: storeCalls } = makeStore(rows)
  const { vercel, calls: vercelCalls } = makeVercel()
  const txt = over.txt ?? {}
  const d: DomainDeps = {
    store,
    vercel,
    lookupTxt: async (name) => txt[name] ?? [],
    hasRight: async () => true,
    now: () => now,
    newToken: () => `df-token-${++tokens}`,
    rootDomain: "detailflow.fr",
    ...over,
  }
  return { d, rows, storeCalls, vercelCalls }
}

function row(over: Partial<CompanyDomainRow>): CompanyDomainRow {
  return {
    id: 1,
    companyId: A,
    domain: DOMAIN,
    status: "PENDING",
    verificationToken: "df-a",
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
  vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true")
  now = new Date("2026-12-01T10:00:00Z")
})
afterEach(() => vi.unstubAllEnvs())

describe("L92 — saisie", () => {
  it("enregistre en attente, sans aucun appel Vercel", async () => {
    const { d, rows, vercelCalls } = deps()
    expect(await saveDomain(A, "https://Reservation.Garage-A.fr/", d)).toEqual({ ok: true })
    expect(rows[0]).toMatchObject({ companyId: A, domain: DOMAIN, status: "PENDING" })
    expect(vercelCalls).toEqual([])
  })

  it("interrupteur coupé ou droit absent : refus, rien n'est écrit", async () => {
    vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "false")
    const off = deps()
    expect((await saveDomain(A, DOMAIN, off.d)).ok).toBe(false)
    vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true")
    const noRight = deps({ hasRight: async () => false })
    expect((await saveDomain(A, DOMAIN, noRight.d)).ok).toBe(false)
    expect(off.rows).toEqual([])
    expect(noRight.rows).toEqual([])
  })

  it("domaine refusé (principal, detailflow.fr) : rien n'est écrit", async () => {
    const { d, rows } = deps()
    expect((await saveDomain(A, "garage-a.fr", d)).ok).toBe(false)
    expect((await saveDomain(A, "x.detailflow.fr", d)).ok).toBe(false)
    expect(rows).toEqual([])
  })

  it("B ne peut pas saisir le domaine ACTIF de A", async () => {
    const { d, rows } = deps({ rows: [row({ status: "ACTIVE" })] })
    expect(await saveDomain(B, DOMAIN, d)).toEqual({ ok: false, error: expect.stringMatching(/déjà utilisée/) })
    expect(rows).toHaveLength(1)
  })

  it("la saisie préalable de B (en attente) ne bloque pas A", async () => {
    const { d, rows } = deps({ rows: [row({ companyId: B, verificationToken: "df-b" })] })
    expect(await saveDomain(A, DOMAIN, d)).toEqual({ ok: true })
    expect(rows.filter((r) => r.domain === DOMAIN)).toHaveLength(2)
  })

  it("un seul domaine : changement refusé tant que l'actuel est actif", async () => {
    const { d } = deps({ rows: [row({ status: "ACTIVE" })] })
    expect((await saveDomain(A, "rdv.garage-a.fr", d)).ok).toBe(false)
  })

  it("le code de vérification de l'entreprise est conservé lors d'un changement", async () => {
    const { d, rows } = deps({ rows: [row({ status: "DETACHED" })] })
    await saveDomain(A, "rdv.garage-a.fr", d)
    expect(rows[0]).toMatchObject({ domain: "rdv.garage-a.fr", status: "PENDING", verificationToken: "df-a" })
  })
})

describe("L92 — preuve de propriété et activation", () => {
  it("sans le bon TXT : aucun appel Vercel, aucune activation", async () => {
    const { d, rows, vercelCalls } = deps({
      rows: [row({})],
      txt: { [`_detailflow.${DOMAIN}`]: ["df-b", "autre"] },
    })
    expect(await verifyNow(A, d)).toEqual({ ok: true, result: "txt_missing" })
    expect(vercelCalls).toEqual([])
    expect(rows[0]).toMatchObject({ status: "PENDING", lastCheckError: "txt_missing" })
  })

  it("TXT correct + DNS correct : ajout Vercel puis actif", async () => {
    const { d, rows, vercelCalls } = deps({ rows: [row({})], txt: { [`_detailflow.${DOMAIN}`]: ["df-a"] } })
    expect(await verifyNow(A, d)).toEqual({ ok: true, result: "active" })
    expect(vercelCalls).toEqual([`add:${DOMAIN}`, `state:${DOMAIN}`])
    expect(rows[0]).toMatchObject({ status: "ACTIVE", verifiedAt: now })
  })

  it("DNS mal configuré : reste en attente (et pas de second ajout Vercel ensuite)", async () => {
    const base = deps({ rows: [row({})], txt: { [`_detailflow.${DOMAIN}`]: ["df-a"] } })
    const { vercel, calls } = makeVercel({ verified: true, misconfigured: true })
    const d = { ...base.d, vercel }
    expect(await verifyNow(A, d)).toEqual({ ok: true, result: "dns_not_ready" })
    expect(base.rows[0]).toMatchObject({ status: "PENDING", lastCheckError: "dns_not_ready" })
    expect(base.rows[0].vercelAddedAt).toEqual(now)
    await verifyNow(A, d)
    expect(calls.filter((c) => c.startsWith("add:"))).toHaveLength(1)
  })

  it("B avec le TXT de A ne vérifie pas (code propre à l'entreprise)", async () => {
    const { d, rows, vercelCalls } = deps({
      rows: [row({ companyId: B, verificationToken: "df-b" })],
      txt: { [`_detailflow.${DOMAIN}`]: ["df-a"] },
    })
    expect(await verifyNow(B, d)).toEqual({ ok: true, result: "txt_missing" })
    expect(vercelCalls).toEqual([])
    expect(rows[0].status).toBe("PENDING")
  })

  it("B ne peut pas activer le domaine déjà actif de A, même avec un TXT valide", async () => {
    const { d, rows, vercelCalls } = deps({
      rows: [row({ status: "ACTIVE" }), row({ id: 2, companyId: B, verificationToken: "df-b" })],
      txt: { [`_detailflow.${DOMAIN}`]: ["df-a", "df-b"] },
    })
    expect(await verifyNow(B, d)).toEqual({ ok: true, result: "taken" })
    expect(vercelCalls).toEqual([])
    expect(rows[1].status).toBe("PENDING")
    expect(rows[0].status).toBe("ACTIVE")
  })

  it("B ne voit pas et ne vérifie pas le domaine de A (rien à vérifier pour B)", async () => {
    const { d, rows } = deps({ rows: [row({})], txt: { [`_detailflow.${DOMAIN}`]: ["df-a"] } })
    expect(await verifyNow(B, d)).toEqual({ ok: false, error: "Aucun domaine à vérifier." })
    expect(rows[0].status).toBe("PENDING")
  })

  it("droit absent : pas de vérification", async () => {
    const { d, vercelCalls } = deps({ rows: [row({})], hasRight: async () => false })
    expect((await verifyNow(A, d)).ok).toBe(false)
    expect(vercelCalls).toEqual([])
  })
})

describe("L92 — retrait", () => {
  it("B ne retire pas le domaine de A", async () => {
    const { d, rows, vercelCalls } = deps({ rows: [row({ status: "ACTIVE" })] })
    expect(await removeDomain(B, d)).toEqual({ ok: true })
    expect(rows[0].status).toBe("ACTIVE")
    expect(vercelCalls).toEqual([])
  })

  it("A retire : Vercel puis détaché, ligne conservée", async () => {
    const { d, rows, vercelCalls } = deps({ rows: [row({ status: "ACTIVE" })] })
    expect(await removeDomain(A, d)).toEqual({ ok: true })
    expect(vercelCalls).toEqual([`remove:${DOMAIN}`])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: "DETACHED", detachedAt: now })
  })

  it("retrait d'une saisie en attente de A : n'enlève jamais de Vercel le domaine actif de B", async () => {
    const { d, rows, vercelCalls } = deps({
      rows: [row({ vercelAddedAt: now }), row({ id: 2, companyId: B, status: "ACTIVE", verificationToken: "df-b" })],
    })
    expect(await removeDomain(A, d)).toEqual({ ok: true })
    expect(vercelCalls).toEqual([])
    expect(rows[1].status).toBe("ACTIVE")
  })

  it("échec Vercel : rien n'est détaché, message sans détail", async () => {
    const base = deps({ rows: [row({ status: "ACTIVE" })] })
    const d = {
      ...base.d,
      vercel: { ...base.d.vercel, removeDomain: async () => ({ ok: false as const, error: "vercel_error" as const, status: 500 }) },
    }
    const res = await removeDomain(A, d)
    expect(res.ok).toBe(false)
    expect(base.rows[0].status).toBe("ACTIVE")
  })
})

describe("L92 — cron", () => {
  it("interrupteur coupé : aucune requête", async () => {
    vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "false")
    const { d } = deps()
    const spy = vi.spyOn(d.store, "listDomainsByStatus")
    expect(await processCustomDomains(d)).toEqual({ ran: false, reason: "disabled" })
    expect(spy).not.toHaveBeenCalled()
  })

  it("table absente : migration_pending", async () => {
    const { d } = deps()
    d.store.listDomainsByStatus = async () => {
      throw Object.assign(new Error("relation does not exist"), { code: "42P01" })
    }
    expect(await processCustomDomains(d)).toEqual({ ran: false, reason: "migration_pending" })
  })

  it("perte du droit : début du délai, puis annulation si le droit revient", async () => {
    const rights: Record<number, boolean> = { [A]: false }
    const { d, rows } = deps({ rows: [row({ status: "ACTIVE" })], hasRight: async (id) => rights[id] ?? false })
    const r1 = await processCustomDomains(d)
    expect(r1).toMatchObject({ ran: true, graceStarted: 1 })
    expect(rows[0].entitlementLostAt).toEqual(now)
    rights[A] = true
    now = new Date(now.getTime() + 5 * DAY)
    const r2 = await processCustomDomains(d)
    expect(r2).toMatchObject({ graceCancelled: 1 })
    expect(rows[0].entitlementLostAt).toBeNull()
    expect(rows[0].status).toBe("ACTIVE")
  })

  it("encore actif à 29 jours ; détaché après 30 jours, retiré de Vercel, ligne conservée", async () => {
    const lost = new Date(now)
    const { d, rows, vercelCalls } = deps({
      rows: [row({ status: "ACTIVE", entitlementLostAt: lost })],
      hasRight: async () => false,
    })
    now = new Date(lost.getTime() + 29 * DAY)
    expect(await processCustomDomains(d)).toMatchObject({ detached: 0 })
    expect(rows[0].status).toBe("ACTIVE")
    now = new Date(lost.getTime() + 30 * DAY)
    expect(await processCustomDomains(d)).toMatchObject({ detached: 1 })
    expect(vercelCalls).toEqual([`remove:${DOMAIN}`])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: "DETACHED", companyId: A, domain: DOMAIN })
  })

  it("vérifie les domaines en attente (droit présent seulement)", async () => {
    const rights: Record<number, boolean> = { [A]: true, [B]: false }
    const { d, rows } = deps({
      rows: [row({}), row({ id: 2, companyId: B, domain: "rdv.garage-b.fr", verificationToken: "df-b" })],
      txt: { [`_detailflow.${DOMAIN}`]: ["df-a"], "_detailflow.rdv.garage-b.fr": ["df-b"] },
      hasRight: async (id) => rights[id],
    })
    expect(await processCustomDomains(d)).toMatchObject({ checked: 1, activated: 1 })
    expect(rows[0].status).toBe("ACTIVE")
    expect(rows[1].status).toBe("PENDING")
  })
})
