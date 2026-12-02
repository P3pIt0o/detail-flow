import { afterEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { middleware } from "@/middleware"
import {
  customDomainHost,
  customDomainRedirect,
  customDomainsEnabled,
  dnsRecordsFor,
  graceEndsAt,
  isWithinGrace,
  normalizeDomainInput,
} from "@/lib/custom-domains/shared"
import { PLAN_MATRIX } from "@/lib/licensing/registry"
import { LICENSE_PLANS } from "@/lib/licensing/types"

/** L92 — règles pures : saisie, droits par plan, hôtes, redirections, middleware. */

const ROOT = "detailflow.fr"

describe("L92 — saisie du domaine", () => {
  it.each([
    ["reservation.monentreprise.fr", "reservation.monentreprise.fr"],
    ["  https://Reservation.MonEntreprise.fr/reserver?x=1 ", "reservation.monentreprise.fr"],
    ["rdv.garage-dupont.com.", "rdv.garage-dupont.com"],
    ["a.b.mon-garage.fr", "a.b.mon-garage.fr"],
  ])("%s → %s", (raw, expected) => {
    expect(normalizeDomainInput(raw, ROOT)).toEqual({ ok: true, domain: expected })
  })

  it.each([
    "",
    "monentreprise.fr", // domaine principal : jamais touché
    "detailflow.fr",
    "garage.detailflow.fr",
    "www.detailflow.fr",
    "mon-app.vercel.app",
    "reservation.cleanyzer.fr",
    "www.spiritacs.com",
    "localhost",
    "app.localhost",
    "192.168.1.10",
    "1.2.3.4",
    "reservation.monentreprise.fr:8080",
    "contact@monentreprise.fr",
    "réservation.monentreprise.fr",
    "-bad.monentreprise.fr",
    "reservation.monentreprise.123",
    "x".repeat(260) + ".fr",
  ])("refuse « %s »", (raw) => {
    expect(normalizeDomainInput(raw, ROOT).ok).toBe(false)
  })

  it("refuse une valeur non textuelle", () => {
    expect(normalizeDomainInput(42, ROOT).ok).toBe(false)
    expect(normalizeDomainInput(null, ROOT).ok).toBe(false)
  })

  it("enregistrements DNS : CNAME relatif + TXT _detailflow avec le code", () => {
    expect(dnsRecordsFor("reservation.monentreprise.fr", "df-abc")).toEqual([
      { type: "CNAME", name: "reservation", fullName: "reservation.monentreprise.fr", value: "cname.vercel-dns.com" },
      {
        type: "TXT",
        name: "_detailflow.reservation",
        fullName: "_detailflow.reservation.monentreprise.fr",
        value: "df-abc",
      },
    ])
  })
})

describe("L92 — droit custom_domain par plan", () => {
  it("PRO (L138 : anciens abonnés), BUSINESS, ENTERPRISE, FOUNDER autorisés ; FREE, ESSENTIAL refusés", () => {
    const granted = LICENSE_PLANS.filter((p) => PLAN_MATRIX[p].features.custom_domain)
    expect(granted).toEqual(["PRO", "BUSINESS", "ENTERPRISE", "FOUNDER"])
  })
})

describe("L92 — délai de 30 jours", () => {
  const lost = new Date("2026-12-01T10:00:00Z")
  it("fin = +30 jours", () => {
    expect(graceEndsAt(lost).toISOString()).toBe("2026-12-31T10:00:00.000Z")
  })
  it("servi pendant 30 jours, plus après", () => {
    expect(isWithinGrace(null, new Date())).toBe(true)
    expect(isWithinGrace(lost, new Date("2026-12-31T09:59:59Z"))).toBe(true)
    expect(isWithinGrace(lost, new Date("2026-12-31T10:00:00Z"))).toBe(false)
  })
})

describe("L92 — hôte candidat", () => {
  it.each([
    "detailflow.fr",
    "www.detailflow.fr",
    "garage-a.detailflow.fr",
    "spiritacs.com",
    "www.spiritacs.com",
    "cleanyzer.fr",
    "www.cleanyzer.fr",
    "mon-projet.vercel.app",
    "localhost",
    "garage.localhost",
    "127.0.0.1",
    "monentreprise.fr",
    "",
  ])("%s n'est jamais un domaine personnalisé", (host) => {
    expect(customDomainHost(host, ROOT)).toBeNull()
  })

  it("sous-domaine inconnu → candidat (port retiré, minuscules)", () => {
    expect(customDomainHost("Reservation.MonEntreprise.fr:443", ROOT)).toBe("reservation.monentreprise.fr")
  })

  it("sans domaine racine configuré : aucun candidat", () => {
    expect(customDomainHost("reservation.monentreprise.fr", undefined)).toBeNull()
  })
})

describe("L92 — redirections sur le domaine du pro (décision 8)", () => {
  const sp = (s = "") => new URLSearchParams(s)
  it.each([
    ["/admin", "https://www.detailflow.fr/admin"],
    ["/admin/parametres", "https://www.detailflow.fr/admin/parametres"],
    ["/super-admin", "https://www.detailflow.fr/super-admin"],
    ["/demarrer", "https://www.detailflow.fr/demarrer"],
    ["/marketing", "https://www.detailflow.fr/"],
    ["/marketing/tarifs", "https://www.detailflow.fr/tarifs"],
    ["/book/garage-a", "https://www.detailflow.fr/book/garage-a"],
    ["/p/garage-b", "https://www.detailflow.fr/p/garage-b"],
  ])("%s → %s", (path, to) => {
    expect(customDomainRedirect(path, sp(), ROOT)).toBe(to)
  })

  it("?tenant= retiré, autres paramètres conservés", () => {
    expect(customDomainRedirect("/admin", sp("tenant=garage-b&x=1"), ROOT)).toBe("https://www.detailflow.fr/admin?x=1")
  })

  it.each(["/", "/reservation", "/prestations", "/booking", "/administration", "/cgv"])("%s reste sur le domaine", (p) => {
    expect(customDomainRedirect(p, sp(), ROOT)).toBeNull()
  })
})

describe("L92 — middleware", () => {
  const prevRoot = process.env.NEXT_PUBLIC_ROOT_DOMAIN
  afterEach(() => {
    vi.unstubAllEnvs()
    if (prevRoot === undefined) delete process.env.NEXT_PUBLIC_ROOT_DOMAIN
    else process.env.NEXT_PUBLIC_ROOT_DOMAIN = prevRoot
  })
  const run = (host: string, path: string) =>
    middleware(new NextRequest(new URL(path, `https://${host}`), { headers: { host } }))
  const snapshot = (r: Response) => ({
    status: r.status,
    location: r.headers.get("location"),
    rewrite: r.headers.get("x-middleware-rewrite"),
    kind: r.headers.get("x-middleware-request-x-tenant-kind"),
    slug: r.headers.get("x-middleware-request-x-tenant-slug"),
  })

  const CASES: [string, string][] = [
    ["reservation.monentreprise.fr", "/"],
    ["reservation.monentreprise.fr", "/admin"],
    ["reservation.monentreprise.fr", "/reservation?tenant=garage-b"],
    ["www.detailflow.fr", "/"],
    ["www.detailflow.fr", "/tarifs"],
    ["garage-a.detailflow.fr", "/"],
    ["garage-a.detailflow.fr", "/marketing"],
    ["www.spiritacs.com", "/"],
    ["www.cleanyzer.fr", "/"],
    ["www.detailflow.fr", "/p/cleanyzer"],
    ["mon-projet.vercel.app", "/?tenant=garage-a"],
  ]

  it("interrupteur coupé : comportement identique à « valeur absente »", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", ROOT)
    vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "")
    const off = CASES.map(([h, p]) => snapshot(run(h, p)))
    vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "false")
    expect(customDomainsEnabled()).toBe(false)
    expect(CASES.map(([h, p]) => snapshot(run(h, p)))).toEqual(off)
    // Domaine inconnu coupé : traité comme aujourd'hui (vitrine), jamais « custom-domain ».
    expect(off[0].kind).toBe("root")
  })

  it("interrupteur allumé : hôtes DetailFlow, Spirit, Cleanyzer et Preview inchangés", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", ROOT)
    vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "false")
    const off = CASES.slice(3).map(([h, p]) => snapshot(run(h, p)))
    vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true")
    expect(CASES.slice(3).map(([h, p]) => snapshot(run(h, p)))).toEqual(off)
  })

  it("interrupteur allumé : domaine du pro marqué custom-domain, sans slug, ?tenant= ignoré", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", ROOT)
    vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true")
    const home = snapshot(run("reservation.monentreprise.fr", "/"))
    expect(home).toMatchObject({ location: null, rewrite: null, kind: "custom-domain", slug: "" })
    const spoof = snapshot(run("reservation.monentreprise.fr", "/reservation?tenant=garage-b"))
    expect(spoof).toMatchObject({ location: null, kind: "custom-domain", slug: "" })
  })

  it("interrupteur allumé : /admin et /p/* renvoient vers detailflow.fr", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", ROOT)
    vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true")
    const admin = run("reservation.monentreprise.fr", "/admin?tenant=garage-b")
    expect(admin.status).toBe(307)
    expect(admin.headers.get("location")).toBe("https://www.detailflow.fr/admin")
    expect(run("reservation.monentreprise.fr", "/p/garage-b").headers.get("location")).toBe(
      "https://www.detailflow.fr/p/garage-b",
    )
  })
})
