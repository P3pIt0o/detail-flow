import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: {} }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock("@/app/admin/(dashboard)/parametres/domaine/actions", () => ({
  removeCustomDomainAction: async () => ({ ok: true }),
  saveCustomDomainAction: async () => ({ ok: true }),
  verifyCustomDomainAction: async () => ({ ok: true }),
}))

import {
  CRON_TIME_BUDGET_MS,
  processCustomDomains,
  withTimeout,
  type DomainDeps,
  type DomainStore,
} from "@/lib/custom-domains/service"
import { dnsRecordsFor, normalizeDomainInput, relativeRecordName } from "@/lib/custom-domains/shared"
import type { CompanyDomainRow } from "@/lib/custom-domains/store"
import { DomainSettings, type DomainView } from "@/components/admin/settings/domain-settings"
import { LIFETIME_LICENSE_PLAN } from "@/lib/billing/lifetime"
import { PLAN_MATRIX } from "@/lib/licensing/registry"

describe("L92 — Lifetime suit BUSINESS", () => {
  it("le plan de licence Lifetime inclut le domaine personnalisé", () => {
    expect(LIFETIME_LICENSE_PLAN).toBe("BUSINESS")
    expect(PLAN_MATRIX[LIFETIME_LICENSE_PLAN].features.custom_domain).toBe(true)
  })
})

/** L92 — corrections de la boucle 1 (revues métier, sécurité, vérificateur @4567d06d). */

function row(over: Partial<CompanyDomainRow>): CompanyDomainRow {
  return {
    id: 1,
    companyId: 1,
    domain: "reservation.garage.fr",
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

function fakeDeps(rows: CompanyDomainRow[], clock: { t: number }, over: Partial<DomainDeps> = {}) {
  const checks: number[] = []
  const store: DomainStore = {
    getCompanyDomain: async (id) => rows.find((r) => r.companyId === id) ?? null,
    isDomainActiveElsewhere: async () => false,
    upsertPendingDomain: async () => {},
    recordCheck: async (id, error, now) => {
      checks.push(id)
      const r = rows.find((x) => x.companyId === id)
      if (r) Object.assign(r, { lastCheckError: error, lastCheckedAt: now })
    },
    markVercelAdded: async () => {},
    activateDomain: async () => "ok",
    detachDomain: async () => {},
    setEntitlementLost: async () => {},
    listDomainsByStatus: async (status, limit) => rows.filter((r) => r.status === status).slice(0, limit),
  }
  const d: DomainDeps = {
    store,
    vercel: {
      addDomain: async () => ({ ok: true as const, value: true as const }),
      getDomainState: async () => ({ ok: true as const, value: { verified: false, misconfigured: true } }),
      removeDomain: async () => ({ ok: true as const, value: true as const }),
    },
    lookupTxt: async () => [],
    hasRight: async () => true,
    now: () => new Date(clock.t),
    newToken: () => "df-new",
    rootDomain: "detailflow.fr",
    ...over,
  }
  return { d, checks }
}

beforeEach(() => vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true"))
afterEach(() => vi.unstubAllEnvs())

describe("L92 M1 — le cron des domaines ne retarde jamais les notifications", () => {
  it("la route appelle processDueNotifications AVANT processCustomDomains", () => {
    const src = readFileSync("app/api/cron/notifications/route.ts", "utf8")
    const notif = src.indexOf("await processDueNotifications(")
    const domains = src.indexOf("await processCustomDomains(")
    expect(notif).toBeGreaterThan(0)
    expect(domains).toBeGreaterThan(notif)
  })

  it("la passe s'arrête une fois le budget de temps dépassé", async () => {
    const clock = { t: Date.parse("2026-12-01T10:00:00Z") }
    const rows = Array.from({ length: 10 }, (_, i) =>
      row({ id: i + 1, companyId: i + 1, domain: `r.garage${i}.fr` }),
    )
    let lookups = 0
    const { d } = fakeDeps(rows, clock, {
      // Chaque lecture DNS « coûte » 8 s : au-delà de 20 s la boucle s'arrête.
      lookupTxt: async () => {
        lookups++
        clock.t += 8_000
        return []
      },
    })
    const out = await processCustomDomains(d)
    expect(CRON_TIME_BUDGET_MS).toBe(20_000)
    expect(lookups).toBe(3)
    expect(out).toMatchObject({ ran: true, checked: 3 })
  })

  it("withTimeout renvoie la valeur de repli quand la promesse traîne", async () => {
    vi.useFakeTimers()
    try {
      const never = new Promise<string[][]>(() => {})
      const p = withTimeout(never, 5_000, [] as string[][])
      vi.advanceTimersByTime(5_000)
      expect(await p).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("L92 — files du cron jamais bloquées", () => {
  it("un domaine en attente sans droit est noté comme vu (repart en fin de file)", async () => {
    const clock = { t: Date.parse("2026-12-01T10:00:00Z") }
    const rows = [row({ companyId: 7, lastCheckError: "txt_missing" })]
    const { d, checks } = fakeDeps(rows, clock, { hasRight: async () => false })
    await processCustomDomains(d)
    expect(checks).toEqual([7])
    expect(rows[0].lastCheckedAt).toEqual(new Date(clock.t))
    expect(rows[0].lastCheckError).toBe("txt_missing")
  })

  it("chaque domaine actif examiné est noté comme vu", async () => {
    const clock = { t: Date.parse("2026-12-01T10:00:00Z") }
    const rows = [row({ companyId: 3, status: "ACTIVE" })]
    const { d, checks } = fakeDeps(rows, clock)
    await processCustomDomains(d)
    expect(checks).toEqual([3])
    expect(rows[0].lastCheckedAt).toEqual(new Date(clock.t))
  })

  it("entrée Vercel disparue (404) malgré vercelAddedAt : rajoutée puis domaine activé", async () => {
    const clock = { t: Date.parse("2026-12-01T10:00:00Z") }
    const rows = [row({ companyId: 5, vercelAddedAt: new Date(clock.t - 1_000) })]
    let adds = 0
    let states = 0
    const { d } = fakeDeps(rows, clock, {
      lookupTxt: async () => ["df-x"],
      vercel: {
        addDomain: async () => {
          adds++
          return { ok: true as const, value: true as const }
        },
        getDomainState: async () =>
          ++states === 1
            ? { ok: false as const, error: "vercel_error" as const, status: 404 }
            : { ok: true as const, value: { verified: true, misconfigured: false } },
        removeDomain: async () => ({ ok: true as const, value: true as const }),
      },
    })
    const out = await processCustomDomains(d)
    expect(adds).toBe(1)
    expect(out).toMatchObject({ ran: true, checked: 1, activated: 1 })
  })

  it("upsertPendingDomain n'écrase jamais une ligne ACTIVE (setWhere)", () => {
    const src = readFileSync("lib/custom-domains/store.ts", "utf8")
    expect(src).toMatch(/setWhere:\s*sql`\$\{companyDomains\.status\} <> 'ACTIVE'`/)
  })
})

describe("L92 M2 — suffixes à deux niveaux", () => {
  it.each(["monentreprise.asso.fr", "garage.com.fr", "garage.co.uk", "https://Garage.Asso.FR/"])(
    "%s est un domaine principal : refusé",
    (input) => {
      const r = normalizeDomainInput(input, "detailflow.fr")
      expect(r.ok).toBe(false)
    },
  )

  it("reservation.monentreprise.asso.fr est accepté", () => {
    expect(normalizeDomainInput("reservation.monentreprise.asso.fr", "detailflow.fr")).toEqual({
      ok: true,
      domain: "reservation.monentreprise.asso.fr",
    })
  })

  it("nom DNS relatif juste sur un suffixe à deux niveaux", () => {
    expect(relativeRecordName("reservation.monentreprise.co.uk")).toBe("reservation")
    expect(relativeRecordName("rdv.paris.monentreprise.asso.fr")).toBe("rdv.paris")
    expect(relativeRecordName("reservation.monentreprise.fr")).toBe("reservation")
    const [cname, txt] = dnsRecordsFor("reservation.monentreprise.asso.fr", "df-1")
    expect(cname.name).toBe("reservation")
    expect(txt.name).toBe("_detailflow.reservation")
  })
})

describe("L92 M3 — écran aligné sur l'aperçu validé", () => {
  const html = (view: DomainView) =>
    renderToStaticMarkup(createElement(DomainSettings, { view, canVerify: true })).replace(/&#x27;/g, "'")
  const records = dnsRecordsFor("reservation.garage.fr", "df-1")

  it("formule perdue : avertissement et ligne du domaine, sans boutons", () => {
    const out = html({
      kind: "active",
      domain: "reservation.garage.fr",
      records,
      lastCheckError: null,
      checked: false,
      graceEndsAt: "30/12/2026",
    })
    expect(out).toContain("Votre formule n'inclut plus le domaine personnalisé")
    expect(out).toContain("reservation.garage.fr")
    expect(out).toContain("Actif")
    expect(out).not.toContain("Ouvrir ma page")
    expect(out).not.toContain("Retirer ce domaine")
  })

  it("vérification incomplète : bilan ✓/✗ et boutons, sans les blocs DNS", () => {
    const out = html({
      kind: "pending",
      domain: "reservation.garage.fr",
      records,
      lastCheckError: "dns_not_ready",
      checked: true,
      graceEndsAt: null,
    })
    expect(out).toContain("✓ Preuve de propriété trouvée")
    expect(out).toContain("✗ L'adresse ne pointe pas encore")
    expect(out).toContain("Vérifier maintenant")
    expect(out).toContain("Retirer ce domaine")
    expect(out).not.toContain("1. Diriger l'adresse vers votre page")
    expect(out).not.toContain("2. Prouver que le domaine est à vous")
  })

  it("en attente sans vérification : les deux blocs DNS restent affichés", () => {
    const out = html({
      kind: "pending",
      domain: "reservation.garage.fr",
      records,
      lastCheckError: null,
      checked: false,
      graceEndsAt: null,
    })
    expect(out).toContain("1. Diriger l'adresse vers votre page")
    expect(out).toContain("2. Prouver que le domaine est à vous")
  })

  it("actif : Ouvrir ma page et Retirer ce domaine", () => {
    const out = html({
      kind: "active",
      domain: "reservation.garage.fr",
      records,
      lastCheckError: null,
      checked: false,
      graceEndsAt: null,
    })
    expect(out).toContain("Ouvrir ma page")
    expect(out).toContain("Retirer ce domaine")
  })
})
