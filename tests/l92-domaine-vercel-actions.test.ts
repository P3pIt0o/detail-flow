import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const h = vi.hoisted(() => ({
  member: null as null | { role: string; customSiteKey: string | null },
  mode: null as string | null,
  calls: [] as string[],
}))

vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async (roles?: string[]) => {
    h.calls.push(`roles:${(roles ?? []).join(",")}`)
    if (!h.member) throw new Error("REDIRECT_LOGIN")
    if (roles && !roles.includes(h.member.role)) throw new Error("NOT_FOUND")
    return { tenant: { id: 7, customSiteKey: h.member.customSiteKey }, role: h.member.role, isSuperAdmin: false }
  },
}))
vi.mock("@/lib/company/booking-distribution", () => ({ getBookingDistributionMode: async () => h.mode }))
vi.mock("@/lib/custom-domains/service", () => ({
  saveDomain: async (companyId: number, domain: string) => (h.calls.push(`save:${companyId}:${domain}`), { ok: true }),
  verifyNow: async (companyId: number) => (h.calls.push(`verify:${companyId}`), { ok: true, result: "txt_missing" }),
  removeDomain: async (companyId: number) => (h.calls.push(`remove:${companyId}`), { ok: true }),
}))

import { createVercelDomainsClient } from "@/lib/custom-domains/vercel"
import { ALL_IN_PLAN } from "@/lib/pricing/plans"
import {
  removeCustomDomainAction,
  saveCustomDomainAction,
  verifyCustomDomainAction,
} from "@/app/admin/(dashboard)/parametres/domaine/actions"

const TOKEN = "vercel-secret-token-123"
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")

beforeEach(() => {
  h.member = { role: "OWNER", customSiteKey: null }
  h.mode = null
  h.calls = []
  vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true")
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("L92 — client Vercel", () => {
  it("variables manquantes : refus propre, aucun appel réseau", async () => {
    const fetchImpl = vi.fn()
    const c = createVercelDomainsClient({ VERCEL_DOMAINS_TOKEN: TOKEN }, fetchImpl)
    expect(await c.addDomain("a.b.fr")).toEqual({ ok: false, error: "vercel_not_configured" })
    expect(await c.getDomainState("a.b.fr")).toEqual({ ok: false, error: "vercel_not_configured" })
    expect(await c.removeDomain("a.b.fr")).toEqual({ ok: false, error: "vercel_not_configured" })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("ajout : bon projet, équipe en paramètre, jeton seulement dans l'en-tête", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }))
    const c = createVercelDomainsClient(
      { VERCEL_DOMAINS_TOKEN: TOKEN, VERCEL_DOMAINS_PROJECT_ID: "prj_1", VERCEL_DOMAINS_TEAM_ID: "team_1" },
      fetchImpl,
    )
    expect(await c.addDomain("rdv.garage-a.fr")).toEqual({ ok: true, value: true })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("https://api.vercel.com/v10/projects/prj_1/domains?teamId=team_1")
    expect(url).not.toContain(TOKEN)
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`)
    expect(JSON.parse(init.body as string)).toEqual({ name: "rdv.garage-a.fr" })
  })

  it("état : vérifié et bien configuré seulement si Vercel le dit", async () => {
    const replies = [
      new Response(JSON.stringify({ verified: true }), { status: 200 }),
      new Response(JSON.stringify({ misconfigured: false }), { status: 200 }),
    ]
    const c = createVercelDomainsClient(
      { VERCEL_DOMAINS_TOKEN: TOKEN, VERCEL_DOMAINS_PROJECT_ID: "prj_1" },
      vi.fn(async () => replies.shift()!),
    )
    expect(await c.getDomainState("rdv.garage-a.fr")).toEqual({ ok: true, value: { verified: true, misconfigured: false } })
  })

  it("erreur : le jeton n'apparaît ni dans le résultat ni dans les journaux", async () => {
    const logs: unknown[] = []
    vi.spyOn(console, "error").mockImplementation((...a) => void logs.push(a))
    const c = createVercelDomainsClient(
      { VERCEL_DOMAINS_TOKEN: TOKEN, VERCEL_DOMAINS_PROJECT_ID: "prj_1" },
      vi.fn(async () => new Response(JSON.stringify({ error: { message: `bad ${TOKEN}` } }), { status: 403 })),
    )
    const res = await c.addDomain("rdv.garage-a.fr")
    expect(res).toEqual({ ok: false, error: "vercel_error", status: 403 })
    const thrower = createVercelDomainsClient(
      { VERCEL_DOMAINS_TOKEN: TOKEN, VERCEL_DOMAINS_PROJECT_ID: "prj_1" },
      vi.fn(async () => {
        throw new Error(`network ${TOKEN}`)
      }),
    )
    expect((await thrower.removeDomain("rdv.garage-a.fr")).ok).toBe(false)
    expect(JSON.stringify(res)).not.toContain(TOKEN)
    expect(JSON.stringify(logs)).not.toContain(TOKEN)
  })

  it("409 : accepté seulement si le domaine est déjà dans CE projet", async () => {
    const make = (second: number) =>
      createVercelDomainsClient(
        { VERCEL_DOMAINS_TOKEN: TOKEN, VERCEL_DOMAINS_PROJECT_ID: "prj_1" },
        vi.fn()
          .mockResolvedValueOnce(new Response("{}", { status: 409 }))
          .mockResolvedValueOnce(new Response("{}", { status: second })),
      )
    vi.spyOn(console, "error").mockImplementation(() => {})
    expect((await make(200).addDomain("a.b.fr")).ok).toBe(true)
    expect((await make(404).addDomain("a.b.fr")).ok).toBe(false)
  })

  it("retrait : 404 = déjà retiré", async () => {
    const c = createVercelDomainsClient(
      { VERCEL_DOMAINS_TOKEN: TOKEN, VERCEL_DOMAINS_PROJECT_ID: "prj_1" },
      vi.fn(async () => new Response("{}", { status: 404 })),
    )
    expect(await c.removeDomain("a.b.fr")).toEqual({ ok: true, value: true })
  })
})

describe("L92 — actions de l'écran « Mon domaine »", () => {
  it("propriétaire : companyId du serveur uniquement", async () => {
    expect(await saveCustomDomainAction("rdv.garage-a.fr")).toEqual({ ok: true })
    expect(await verifyCustomDomainAction()).toMatchObject({ ok: true, message: expect.any(String) })
    expect(await removeCustomDomainAction()).toEqual({ ok: true })
    expect(h.calls).toContain("save:7:rdv.garage-a.fr")
    expect(h.calls).toContain("verify:7")
    expect(h.calls).toContain("remove:7")
    expect(h.calls.filter((c) => c.startsWith("roles:"))).toEqual(Array(3).fill("roles:OWNER,ADMIN"))
  })

  it("administrateur autorisé ; employé refusé (rien n'est appelé)", async () => {
    h.member = { role: "ADMIN", customSiteKey: null }
    expect((await saveCustomDomainAction("rdv.garage-a.fr")).ok).toBe(true)
    h.calls = []
    h.member = { role: "EMPLOYEE", customSiteKey: null }
    await expect(saveCustomDomainAction("rdv.garage-a.fr")).rejects.toThrow("NOT_FOUND")
    await expect(removeCustomDomainAction()).rejects.toThrow("NOT_FOUND")
    expect(h.calls.some((c) => /^(save|verify|remove):/.test(c))).toBe(false)
  })

  it("interrupteur coupé, site sur mesure, widget seul : refus", async () => {
    vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "false")
    expect((await saveCustomDomainAction("rdv.garage-a.fr")).ok).toBe(false)
    vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true")
    h.member = { role: "OWNER", customSiteKey: "cleanyzer" }
    expect((await saveCustomDomainAction("rdv.garage-a.fr")).ok).toBe(false)
    h.member = { role: "OWNER", customSiteKey: null }
    h.mode = "widget"
    expect((await verifyCustomDomainAction()).ok).toBe(false)
    expect(h.calls.some((c) => /^(save|verify|remove):/.test(c))).toBe(false)
  })
})

describe("L92 — branchements (lecture du code)", () => {
  it("cron : passe domaines isolée dans /api/cron/notifications, vercel.json inchangé", () => {
    const src = read("app/api/cron/notifications/route.ts")
    expect(src).toMatch(/processCustomDomains\(\)/)
    expect(src).toMatch(/custom_domains_error/)
    expect(read("vercel.json")).not.toMatch(/domain/i)
  })

  it("écran et ligne Paramètres : derrière l'interrupteur, rôles propriétaire/administrateur", () => {
    const page = read("app/admin/(dashboard)/parametres/domaine/page.tsx")
    expect(page.indexOf("if (!customDomainsEnabled()) notFound()")).toBeGreaterThan(0)
    expect(page.indexOf("if (!customDomainsEnabled()) notFound()")).toBeLessThan(page.indexOf("await requireCompanyMember("))
    expect(page).toMatch(/requireCompanyMember\(\["OWNER", "ADMIN"\]\)/)
    const settings = read("app/admin/(dashboard)/parametres/page.tsx")
    expect(settings).toMatch(/customDomainsEnabled\(\) &&/)
  })

  it("L138 : l'offre unique annonce « Domaine personnalisé » comme inclus, plus « arrive bientôt »", () => {
    expect(ALL_IN_PLAN.includedFeatures).toContain("custom_domain")
    expect(ALL_IN_PLAN.upcomingFeatures).not.toContain("Domaine personnalisé")
  })

  it(".env.example documente les variables (sans valeur secrète)", () => {
    const env = read(".env.example")
    for (const k of ["CUSTOM_DOMAINS_ENABLED", "VERCEL_DOMAINS_TOKEN", "VERCEL_DOMAINS_PROJECT_ID", "VERCEL_DOMAINS_TEAM_ID"]) {
      expect(env).toMatch(new RegExp(`^${k}=`, "m"))
    }
    expect(env).toMatch(/^VERCEL_DOMAINS_TOKEN=""$/m)
  })
})
