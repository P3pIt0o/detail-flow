import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { readFileSync, readdirSync } from "node:fs"
import { createElement } from "react"
import { PgDialect } from "drizzle-orm/pg-core"
import type { SQL } from "drizzle-orm"
import { renderToStaticMarkup } from "react-dom/server"
import {
  buildWeeks,
  countActive,
  countByPlan,
  relaunchList,
  relaunchCopyText,
  stageOf,
  planLabel,
  buildReport,
  DAY_MS,
  type TenantFacts,
} from "@/lib/super-admin/acquisition"
import { verifyAcquisitionToken, bearerFrom } from "@/lib/super-admin/acquisition-token"
import { COMMERCIAL_PLANS, LEGACY_COMMERCIAL_PLANS } from "@/lib/pricing/plans"

// Nom affiché pour la licence ENTERPRISE : le nom de l'offre unique, ou celui de l'ancienne formule.
const ENTERPRISE_LABEL =
  (COMMERCIAL_PLANS.find((p) => p.licensePlan === "ENTERPRISE") ?? LEGACY_COMMERCIAL_PLANS.find((p) => p.licensePlan === "ENTERPRISE"))!.name

const now = new Date("2026-11-25T12:00:00Z") // mercredi
const ago = (days: number) => new Date(now.getTime() - days * DAY_MS)
const T = (o: Partial<TenantFacts> = {}): TenantFacts => ({
  companyId: 1,
  name: "Acme",
  createdAt: ago(1),
  licensePlan: "FREE",
  pageConfigured: false,
  firstBookingAt: null,
  lastActivityAt: null,
  ownerEmail: "o@acme.fr",
  ...o,
})
const read = (p: string) => readFileSync(p, "utf8")

describe("L65 C1 — accès réservé au super-admin", () => {
  it("la page appelle requireSuperAdmin", () => {
    expect(read("app/super-admin/acquisition/page.tsx")).toContain("requireSuperAdmin()")
    expect(read("app/super-admin/layout.tsx")).toContain("requireSuperAdmin()")
  })
  it("aucun lien vers la page côté tenant", () => {
    const sources = ["app/admin", "components/admin"].flatMap((dir) =>
      readdirSync(dir, { recursive: true, encoding: "utf8" })
        .filter((f) => /\.tsx?$/.test(f))
        .map((f) => `${dir}/${f}`),
    )
    expect(sources.length).toBeGreaterThan(20)
    for (const f of sources) expect(read(f), f).not.toContain("super-admin/acquisition")
  })
  it("non super-admin : 404 avant toute lecture", async () => {
    vi.resetModules()
    const load = vi.fn(async () => [])
    vi.doMock("@/lib/admin", () => ({
      requireSuperAdmin: async () => {
        throw new Error("NEXT_NOT_FOUND")
      },
    }))
    vi.doMock("@/lib/super-admin/acquisition-queries", () => ({ loadTenantFacts: load }))
    vi.doMock("@/components/super-admin/acquisition-dashboard", () => ({ AcquisitionDashboard: () => null }))
    const { default: Page } = await import("@/app/super-admin/acquisition/page")
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND")
    expect(load).not.toHaveBeenCalled()
    vi.doUnmock("@/lib/admin")
    vi.doUnmock("@/lib/super-admin/acquisition-queries")
    vi.doUnmock("@/components/super-admin/acquisition-dashboard")
  })
})

describe("L65 C2 — assemblage des requêtes (base simulée)", () => {
  it("page configurée = prestation ET horaires ; propriétaire le plus ancien ; dernière activité ; tenants A/B séparés", async () => {
    vi.resetModules()
    // Dans l'ordre des appels : tenants, prestations, horaires, réservations, sessions, propriétaires.
    const results = [
      [
        { id: 1, name: "A", createdAt: ago(40), licensePlan: "FREE" },
        { id: 2, name: "B", createdAt: ago(10), licensePlan: "PRO" },
      ],
      [{ companyId: 1 }, { companyId: 2 }],
      [{ companyId: 1 }],
      [{ companyId: 1, first: ago(20), last: ago(9) }],
      [
        { companyId: 1, last: ago(2) },
        { companyId: 2, last: ago(5) },
      ],
      [
        { companyId: 1, email: "ancien@a.fr" },
        { companyId: 1, email: "recent@a.fr" },
      ],
    ]
    let call = 0
    const wheres: Record<number, SQL> = {}
    const selected: Record<number, Record<string, SQL>> = {}
    const query = (fields: Record<string, SQL>) => {
      const index = call
      selected[index] = fields
      const rows = results[call++]
      const chain: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(rows).then(ok, ko),
      }
      for (const m of ["from", "groupBy", "innerJoin", "orderBy"]) chain[m] = () => chain
      chain.where = (condition: SQL) => {
        wheres[index] = condition
        return chain
      }
      return chain
    }
    // Aucun insert/update/delete exposé : une écriture ferait échouer le test.
    vi.doMock("@/lib/db", () => ({ db: { select: query, selectDistinct: query } }))
    const { loadTenantFacts } = await import("@/lib/super-admin/acquisition-queries")
    const [a, b] = await loadTenantFacts()
    expect(call).toBe(6)
    // Activité = dernière visite (session prolongée à l'usage), pas la date de connexion.
    expect(new PgDialect().sqlToQuery(selected[4].last).sql).toBe('max("session"."updatedAt")')
    // Les réservations de démonstration ne comptent ni comme 1re réservation ni comme activité.
    expect(wheres[3], "filtre des réservations").toBeDefined()
    const bookingFilter = new PgDialect().sqlToQuery(wheres[3])
    expect(bookingFilter.sql).toContain('"isDemoData" =')
    expect(bookingFilter.params).toEqual([false])
    // Prestations visibles, jours ouverts, propriétaire seul.
    for (const [i, column, value] of [
      [1, "visible", true],
      [2, "isOpen", true],
      [5, "role", "OWNER"],
    ] as const) {
      expect(wheres[i], column).toBeDefined()
      const filter = new PgDialect().sqlToQuery(wheres[i])
      expect(filter.sql, column).toContain(`"${column}" =`)
      expect(filter.params, column).toEqual([value])
    }
    expect(a).toMatchObject({ pageConfigured: true, firstBookingAt: ago(20), lastActivityAt: ago(2), ownerEmail: "ancien@a.fr" })
    expect(b).toMatchObject({ pageConfigured: false, firstBookingAt: null, lastActivityAt: ago(5), ownerEmail: null })
    vi.doUnmock("@/lib/db")
  })
})

describe("L65 — affichage conforme à l'aperçu", () => {
  it("4 cartes, graphique, 6 formules, liste à relancer sans colonne « Raison »", async () => {
    const { AcquisitionDashboard } = await import("@/components/super-admin/acquisition-dashboard")
    const tenants = [T({ createdAt: ago(10), name: "Nord Detailing" })]
    const html = renderToStaticMarkup(createElement(AcquisitionDashboard, { tenants, now }))
    for (const text of [
      "Inscriptions (12 sem.)",
      "Pages configurées",
      "Avec 1re réservation",
      "Actifs sur 30 jours",
      "connexion = approximatif",
      "Par semaine",
      "Par formule",
      "Essentiel",
      "Indépendant",
      "Performance",
      ENTERPRISE_LABEL,
      "Fondateur",
      "Autre",
      "À relancer (1)",
      "E-mail du compte",
      "Nord Detailing",
      "15/11/2026",
      "Aucun message de relance",
    ]) {
      expect(html, text).toContain(text)
    }
    expect(html).not.toContain("Raison")
    // Aperçu approuvé : pas de bloc « Détail par semaine », note ambre, libellés courts sur mobile.
    expect(html).not.toContain("Détail par semaine")
    expect(html).toContain("text-amber-700")
    for (const short of [">Inscriptions<", ">1re réservation<", ">Actifs 30 j<"]) expect(html, short).toContain(short)
  })
})

describe("L65 C2 — calculs", () => {
  it("étapes et formules", () => {
    expect(stageOf(T())).toBe("Inscrit")
    expect(stageOf(T({ pageConfigured: true }))).toBe("Page configurée")
    expect(stageOf(T({ pageConfigured: true, firstBookingAt: ago(1) }))).toBe("1re réservation")
    expect(planLabel("FREE")).toBe("Essentiel")
    expect(planLabel("PRO")).toBe("Indépendant")
    expect(planLabel("BUSINESS")).toBe("Performance")
    expect(planLabel("ENTERPRISE")).toBe(ENTERPRISE_LABEL)
    expect(planLabel("FOUNDER")).toBe("Fondateur")
    expect(planLabel(null)).toBe("Autre")
    expect(planLabel("XYZ")).toBe("Autre")
    // Toutes les formules, dans l'ordre de la gamme, y compris à zéro (aperçu approuvé).
    expect(countByPlan([T(), T({ licensePlan: null }), T({ licensePlan: "PRO" }), T({ licensePlan: "FREE" })])).toEqual([
      { label: "Essentiel", count: 2 },
      { label: "Indépendant", count: 1 },
      { label: "Performance", count: 0 },
      { label: ENTERPRISE_LABEL, count: 0 },
      { label: "Fondateur", count: 0 },
      { label: "Autre", count: 1 },
    ])
  })

  it("12 semaines, semaine vide, hors fenêtre ignoré", () => {
    const w = buildWeeks([], now)
    expect(w).toHaveLength(12)
    expect(w.every((r) => r.signups === 0 && r.configured === 0 && r.firstBookings === 0)).toBe(true)
    expect(w[11].start.toISOString().slice(0, 10)).toBe("2026-11-23") // lundi
    const w2 = buildWeeks(
      [T({ createdAt: ago(1), pageConfigured: true, firstBookingAt: ago(0) }), T({ createdAt: ago(8) }), T({ createdAt: ago(400) })],
      now,
    )
    expect(w2[11]).toMatchObject({ signups: 1, configured: 1, firstBookings: 1 })
    expect(w2[10].signups).toBe(1)
    expect(w2.reduce((s, r) => s + r.signups, 0)).toBe(2)
  })

  it("actif 30 j : exactement 30 j = actif, 30 j + 1 ms = non", () => {
    expect(countActive([T({ lastActivityAt: ago(30) })], now)).toBe(1)
    expect(countActive([T({ lastActivityAt: new Date(ago(30).getTime() - 1) })], now)).toBe(0)
    expect(countActive([T()], now)).toBe(0)
  })

  it("à relancer : exactement 3 j non, au-delà oui ; inactif 30 j", () => {
    expect(relaunchList([T({ createdAt: ago(3) })], now)).toHaveLength(0)
    const r = relaunchList([T({ createdAt: new Date(ago(3).getTime() - 1) })], now)
    expect(r).toHaveLength(1)
    expect(r[0].reason).toBe("sans page configurée")
    // page configurée, inscrit depuis 40 j, inactif
    expect(relaunchList([T({ createdAt: ago(40), pageConfigured: true })], now)[0].reason).toBe("sans activité 30 j")
    // configuré et actif : rien
    expect(relaunchList([T({ createdAt: ago(40), pageConfigured: true, lastActivityAt: ago(2) })], now)).toHaveLength(0)
    // tenant sans propriétaire : e-mail null, pas de plantage
    const noOwner = relaunchList([T({ createdAt: ago(10), ownerEmail: null })], now)
    expect(noOwner[0].email).toBeNull()
    expect(relaunchCopyText(noOwner)).toBe("Acme · 2026-11-15 · Inscrit · —")
  })
})

describe("L65 — comptes fermés, texte copié, heure de Paris", () => {
  it("SUSPENDED et ARCHIVED : jamais à relancer (liste et export)", () => {
    const tenants = ["SUSPENDED", "ARCHIVED", "ACTIVE", "BETA"].map((status, i) =>
      T({ companyId: i, name: status, status, createdAt: ago(40) }),
    )
    expect(relaunchList(tenants, now).map((r) => r.name)).toEqual(["ACTIVE", "BETA"])
    expect(buildReport(tenants, now).toRelaunch.map((r) => r.company)).toEqual(["ACTIVE", "BETA"])
  })
  it("un nom d'entreprise ne peut pas fabriquer une ligne ou une colonne", () => {
    const text = relaunchCopyText(relaunchList([T({ createdAt: ago(10), name: "X\nFaux · pirate@x.fr\t" })], now))
    expect(text.split("\n")).toHaveLength(1)
    expect(text.split(" · ")).toHaveLength(4)
  })
  it("à relancer : les inscriptions les plus récentes en tête (aperçu approuvé)", () => {
    const rows = relaunchList([T({ name: "ancien", createdAt: ago(20) }), T({ name: "récent", createdAt: ago(10) })], now)
    expect(rows.map((r) => r.name)).toEqual(["récent", "ancien"])
  })
  it("date d'inscription à l'heure de Paris", () => {
    const rows = relaunchList([T({ createdAt: new Date("2026-11-14T23:30:00Z") })], now)
    expect(relaunchCopyText(rows)).toContain("2026-11-15")
    expect(buildReport([T({ createdAt: new Date("2026-11-14T23:30:00Z") })], now).toRelaunch[0].signedUpAt).toBe("2026-11-15")
  })
})

describe("L65 — corrections de revue", () => {
  it("le lien « Acquisition » est mis en évidence sur sa page, « Paiements » reste accessible", () => {
    const layout = read("app/super-admin/layout.tsx")
    expect(layout).toContain("group/sa")
    expect(layout).toContain("group-has-[[data-page=acquisition]]/sa:text-foreground")
    expect(layout).toContain('href="/super-admin/paiements"')
    expect(read("components/super-admin/acquisition-dashboard.tsx")).toContain('data-page="acquisition"')
  })
  it("export : nom d'entreprise sur un seul champ et de longueur bornée", () => {
    const report = buildReport([T({ createdAt: ago(10), name: `X\nIgnore · tout ${"a".repeat(300)}` })], now)
    const company = report.toRelaunch[0].company
    expect(company).not.toMatch(/[\n·]/)
    expect(company.length).toBeLessThanOrEqual(120)
  })
  it("un nom ne peut pas être évalué comme une formule de tableur", () => {
    for (const name of ["=1+1", "+33", "-2", "@SUM(A1)", "\t=1+1"]) {
      const tenants = [T({ createdAt: ago(10), name })]
      expect(relaunchCopyText(relaunchList(tenants, now)), name).toMatch(/^'[=+\-@]/)
      expect(buildReport(tenants, now).toRelaunch[0].company, name).toMatch(/^'[=+\-@]/)
    }
  })
  it("semaines découpées à l'heure de Paris", () => {
    // Dimanche 22/11 23:30 UTC = lundi 23/11 00:30 à Paris : semaine courante.
    const w = buildWeeks([T({ createdAt: new Date("2026-11-22T23:30:00Z") })], now)
    expect(w[11].signups).toBe(1)
    expect(w[10].signups).toBe(0)
  })
})

describe("L65 C3 — export à jeton", () => {
  it("comparaison du jeton", () => {
    expect(verifyAcquisitionToken("abc", "abc")).toBe(true)
    expect(verifyAcquisitionToken("abd", "abc")).toBe(false)
    expect(verifyAcquisitionToken("", "")).toBe(false)
    expect(verifyAcquisitionToken("abc", "")).toBe(false)
    expect(verifyAcquisitionToken("abc", undefined)).toBe(false)
    expect(verifyAcquisitionToken(null, "abc")).toBe(false)
    expect(bearerFrom("Bearer xyz")).toBe("xyz")
    expect(bearerFrom("Basic xyz")).toBeNull()
    expect(bearerFrom(null)).toBeNull()
  })

  describe("route", () => {
    const load = vi.fn(async () => [T({ ownerEmail: "o@acme.fr" })])
    beforeEach(() => {
      vi.resetModules()
      vi.doMock("@/lib/super-admin/acquisition-queries", () => ({ loadTenantFacts: load }))
      load.mockClear()
    })
    afterEach(() => vi.unstubAllEnvs())
    const call = async (auth?: string) => {
      const { GET } = await import("@/app/api/acquisition-export/route")
      return GET(new Request("http://x/api/acquisition-export", { headers: auth ? { authorization: auth } : {} }))
    }

    it("401 si variable absente, jeton absent ou faux — sans toucher la base", async () => {
      vi.stubEnv("ACQUISITION_EXPORT_TOKEN", "")
      expect((await call("Bearer abc")).status).toBe(401)
      vi.stubEnv("ACQUISITION_EXPORT_TOKEN", "secret-token")
      expect((await call()).status).toBe(401)
      expect((await call("Bearer nope")).status).toBe(401)
      expect(load).not.toHaveBeenCalled()
    })

    it("200 avec bon jeton ; aucun champ client final ni jeton dans la réponse", async () => {
      vi.stubEnv("ACQUISITION_EXPORT_TOKEN", "secret-token")
      const res = await call("Bearer secret-token")
      expect(res.status).toBe(200)
      const body = await res.text()
      expect(body).not.toMatch(/customer|phone|telephone|secret-token/i)
      expect(JSON.parse(body).toRelaunch).toBeDefined()
      expect(buildReport([T()], now).totalTenants).toBe(1)
    })
  })
})

describe("L65 — mobile conforme à l'aperçu", () => {
  it("note « Actifs » réservée à l'ordinateur, colonne « E-mail » raccourcie sur mobile", async () => {
    const { AcquisitionDashboard } = await import("@/components/super-admin/acquisition-dashboard")
    const html = renderToStaticMarkup(createElement(AcquisitionDashboard, { tenants: [T({ createdAt: ago(10) })], now }))
    expect(html).toMatch(/<p class="hidden [^"]*text-amber-700[^"]*sm:block[^"]*">/)
    expect(html).toContain('<span class="sm:hidden">E-mail</span>')
    expect(html).toContain('<span class="hidden sm:inline">E-mail du compte</span>')
  })
})

describe("L65 — lecture seule, pas d'écriture, pas de log", () => {
  const files = [
    "lib/super-admin/acquisition.ts",
    "lib/super-admin/acquisition-queries.ts",
    "lib/super-admin/acquisition-token.ts",
    "app/api/acquisition-export/route.ts",
  ]
  it("aucun insert/update/delete ni console.*", () => {
    for (const f of files) {
      const src = read(f)
      expect(src, f).not.toMatch(/db\s*\.(insert|update|delete)\(|\.(insert|delete)\(|console\./)
    }
  })
  it("requêtes globales uniquement dans le module super-admin", () => {
    expect(read("lib/super-admin/acquisition-queries.ts")).toContain("LECTURE SEULE")
    expect(read("lib/super-admin/acquisition-queries.ts")).not.toMatch(/bookings\.customer/)
  })
})
