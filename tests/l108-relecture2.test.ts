/**
 * L108 — relecture @36505714 : métadonnées du lien partagé, suivi des visites,
 * fenêtre légale sans CGV.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { NextRequest } from "next/server"

const st = vi.hoisted(() => ({
  header: "",
  tenant: null as null | Record<string, unknown>,
}))

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-tenant-slug": st.header }) }))
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  notFound: () => {
    throw new Error("NOT_FOUND")
  },
}))
vi.mock("@/lib/tenant", () => ({ getCurrentTenant: async () => st.tenant }))
vi.mock("@/components/booking-link/booking-link-frame-sync", () => ({ BookingLinkFrameSync: () => null }))

import { generateMetadata } from "@/app/r/[slug]/layout"
import { middleware } from "@/middleware"

const tenant = (id: number, slug: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  slug,
  name,
  city: "Lyon",
  logoUrl: null,
  siteContent: {},
  ...extra,
})

describe("métadonnées du lien partagé : au nom du detailer", () => {
  beforeEach(() => {
    st.header = "garage-a"
    st.tenant = tenant(1, "garage-a", "Garage A")
  })

  const meta = (slug = "garage-a") => generateMetadata({ params: Promise.resolve({ slug }) })

  it("titre, partage et adresse canonique du detailer, rien de DetailFlow", async () => {
    const m = await meta()
    expect(m.title).toEqual({ absolute: "Réserver chez Garage A" })
    expect(m.alternates?.canonical).toMatch(/\/r\/garage-a$/)
    expect(m.openGraph).toMatchObject({ title: "Réserver chez Garage A", siteName: "Garage A", images: [] })
    expect(m.twitter).toMatchObject({ title: "Réserver chez Garage A", images: [] })
    expect(m.manifest).toBeNull()
    expect(m.robots).toEqual({ index: false, follow: false })
    expect(JSON.stringify(m)).not.toMatch(/DetailFlow/i)
  })

  it("description reprise du texte d'en-tête, image reprise de la bannière", async () => {
    st.tenant = tenant(1, "garage-a", "Garage A", {
      siteContent: { bookingLink: { headerText: "Lavage à domicile.", bannerUrl: "booking-link/company-1-banner.jpg" } },
    })
    const m = await meta()
    expect(m.description).toBe("Lavage à domicile.")
    expect(JSON.stringify(m.openGraph)).toContain("/api/booking-link-image?company=garage-a&kind=banner")
  })

  it("un slug différent du tenant de la requête ne révèle rien", async () => {
    st.tenant = tenant(2, "garage-b", "Garage B")
    st.header = "garage-b"
    const m = await meta("garage-a")
    expect(JSON.stringify(m)).not.toContain("Garage B")
    expect(m.robots).toEqual({ index: false, follow: false })
  })
})

describe("suivi des visites sur /r", () => {
  const run = (referer: string | null, host = "www.detailflow.fr", url = "/api/track") => {
    const headers: Record<string, string> = { host }
    if (referer) headers.referer = referer
    const res = middleware(new NextRequest(new URL(url, `https://${host}`), { method: "POST", headers }))
    return res.headers.get("x-middleware-request-x-tenant-slug")
  }

  it("le layout /r monte le suivi", () => {
    expect(readFileSync("app/r/[slug]/layout.tsx", "utf8")).toContain("<SiteTracker tenant={tenant.slug} />")
  })

  it("domaine racine : le tenant vient du chemin /r/<slug> de la page appelante", () => {
    expect(run("https://www.detailflow.fr/r/garage-a?service=4")).toBe("garage-a")
    expect(run("https://www.detailflow.fr/r/garage-b/paiement/12")).toBe("garage-b")
  })

  it("référent absent, d'un autre hôte ou hors /r : aucun tenant", () => {
    expect(run(null)).toBe("")
    expect(run("https://autre.example/r/garage-a")).toBe("")
    expect(run("https://www.detailflow.fr/beta")).toBe("")
  })
})

describe("fenêtre légale sans CGV", () => {
  it("ne renvoie pas à des conditions « ci-dessus » inexistantes", () => {
    const src = readFileSync("components/booking-link/booking-link-legal.tsx", "utf8").replace(/\s+/g, " ")
    expect(src).toMatch(/\{cgv \? \( <>[^?]*ci-dessus/)
    expect(src).toContain("Pour toute question sur l&apos;annulation ou la rétractation, contactez {companyName}.")
  })
})
