import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { NextRequest } from "next/server"

/**
 * L108 — écran admin « Mon lien de réservation » : actions serveur et route
 * publique de l'image, sur une VRAIE base PostgreSQL en mémoire (PGlite).
 */
const { holder, delMock, getMock } = vi.hoisted(() => ({
  holder: {
    db: null as unknown,
    ctx: { tenant: { id: 1, slug: "alpha" }, role: "OWNER", isSuperAdmin: false } as {
      tenant: { id: number; slug: string }
      role: string
      isSuperAdmin: boolean
    },
  },
  delMock: vi.fn(async (_p: string) => {}),
  getMock: vi.fn(async (pathname: string) => ({
    statusCode: 200,
    stream: `image:${pathname}`,
    blob: { contentType: "image/png", etag: "etag-1" },
  })),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@vercel/blob", () => ({ del: delMock, get: getMock }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => holder.ctx,
}))

import * as schema from "@/lib/db/schema"
import { saveBookingLinkImage, saveBookingLinkSettings } from "@/app/admin/(dashboard)/mon-lien/actions"
import { GET as getBookingLinkImage } from "@/app/api/booking-link-image/route"
import { bookingLinkImagePrefix } from "@/lib/booking-link/settings"
import { buildAdminNav, buildAdminNavGroups, buildPlusGroups } from "@/lib/admin/nav"
import { isAdminNavHidden, isAdminRouteHidden } from "@/lib/admin/custom-site-admin-profile"

const A = 1
const B = 2
const IMG_A = `${bookingLinkImagePrefix(A)}banner-1-abc.png`
const IMG_B = `${bookingLinkImagePrefix(B)}banner-1-xyz.png`
let pg: PGlite

const asTenant = (id: number, role = "OWNER") => {
  holder.ctx = { tenant: { id, slug: id === A ? "alpha" : "beta" }, role, isSuperAdmin: false }
}

const siteContent = async (id: number) =>
  (await pg.query<{ siteContent: Record<string, unknown> | null }>(`SELECT "siteContent" FROM companies WHERE id = $1`, [id]))
    .rows[0]?.siteContent ?? null

const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8")

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, slug text NOT NULL UNIQUE, status text NOT NULL DEFAULT 'ACTIVE', "siteContent" jsonb);
    CREATE TABLE services (id serial PRIMARY KEY, "companyId" int NOT NULL);
  `)
  holder.db = drizzle(pg, { schema })
})

beforeEach(async () => {
  asTenant(A)
  delMock.mockClear()
  getMock.mockClear()
  await pg.exec(`
    DELETE FROM companies; DELETE FROM services;
    INSERT INTO companies (id, slug, "siteContent") VALUES
      (1, 'alpha', '{"heroTitle":"Alpha","bookingLink":{"bannerUrl":"${IMG_A}","headerText":"Texte A"}}'),
      (2, 'beta', '{"heroTitle":"Beta"}');
    INSERT INTO services (id, "companyId") VALUES (1, 1), (2, 1), (3, 1), (11, 2), (12, 2);
  `)
})

describe("L108 admin — isolation entre entreprises", () => {
  it("le tenant B enregistre ses réglages sans toucher à ceux de A", async () => {
    const before = await siteContent(A)
    asTenant(B)
    expect(await saveBookingLinkSettings({ headerText: "Texte B", serviceOrder: [12, 11] })).toEqual({ ok: true })
    expect(await siteContent(A)).toEqual(before)
    const b = await siteContent(B)
    expect(b?.heroTitle).toBe("Beta") // le reste du contenu est conservé
    expect(b?.bookingLink).toMatchObject({ headerText: "Texte B", serviceOrder: [12, 11] })
  })

  it("le tenant B ne peut pas pointer vers l'image de A (refus, rien écrit)", async () => {
    asTenant(B)
    expect((await saveBookingLinkImage("banner", IMG_A)).ok).toBe(false)
    expect((await siteContent(B))?.bookingLink).toBeUndefined()
    expect(await saveBookingLinkSettings({ bannerUrl: IMG_A, logoUrl: IMG_A })).toEqual({ ok: true })
    expect((await siteContent(B))?.bookingLink).toMatchObject({ bannerUrl: null, logoUrl: null })
    expect(delMock).not.toHaveBeenCalled()
  })

  it("une prestation d'un autre tenant est retirée de l'ordre, de « Populaire » et des masquées", async () => {
    expect(
      await saveBookingLinkSettings({ serviceOrder: [3, 11, 1], popularServiceIds: [12, 2], hiddenServiceIds: [11, 3, 999] }),
    ).toEqual({ ok: true })
    expect((await siteContent(A))?.bookingLink).toMatchObject({
      serviceOrder: [3, 1],
      popularServiceIds: [2],
      hiddenServiceIds: [3],
    })
  })

  it("un employé ne modifie pas les réglages", async () => {
    asTenant(A, "EMPLOYEE")
    const before = await siteContent(A)
    expect((await saveBookingLinkSettings({ headerText: "Pirate" })).ok).toBe(false)
    expect((await saveBookingLinkImage("logo", null)).ok).toBe(false)
    expect(await siteContent(A)).toEqual(before)
  })
})

describe("L108 admin — images", () => {
  it.each([
    ["autre tenant", IMG_B],
    ["préfixe d'un id voisin", "booking-link/company-12-banner.png"],
    ["remontée de dossier", `${bookingLinkImagePrefix(A)}../company-2-x.png`],
    ["URL externe", "https://exemple.fr/image.png"],
    ["autre dossier", "hero-images/company-1-x.png"],
  ])("image hors préfixe refusée (%s)", async (_label, value) => {
    const before = await siteContent(A)
    expect((await saveBookingLinkImage("banner", value)).ok).toBe(false)
    expect(await siteContent(A)).toEqual(before)
  })

  it("nouvelle image sous le préfixe : enregistrée, ancienne supprimée", async () => {
    const next = `${bookingLinkImagePrefix(A)}banner-2-def.png`
    expect(await saveBookingLinkImage("banner", next)).toEqual({ ok: true })
    expect((await siteContent(A))?.bookingLink).toMatchObject({ bannerUrl: next, headerText: "Texte A" })
    expect(delMock).toHaveBeenCalledWith(IMG_A)
  })

  it("revue : « Enregistrer » ne remplace jamais les images (onglet obsolète, blob déjà supprimé)", async () => {
    const stale = `${bookingLinkImagePrefix(A)}banner-0-old.png`
    expect(await saveBookingLinkSettings({ bannerUrl: stale, logoUrl: stale, headerText: "Nouveau" })).toEqual({ ok: true })
    expect((await siteContent(A))?.bookingLink).toMatchObject({ bannerUrl: IMG_A, logoUrl: null, headerText: "Nouveau" })
  })

  it("revue : lecture verrouillée en transaction (aucune sauvegarde concurrente de siteContent écrasée)", () => {
    const src = read("app/admin/(dashboard)/mon-lien/actions.ts")
    expect(src).toContain("db.transaction(async (tx) =>")
    expect(src).toContain('.for("update")')
    expect(src).not.toMatch(/await db\s*\.update\(companies\)/)
  })

  it("revue : jeton d'upload réservé aux rôles qui peuvent enregistrer", () => {
    const src = read("app/api/admin/booking-link-image/route.ts")
    expect(src).toMatch(/ctx\.isSuperAdmin \|\| ctx\.role === "OWNER" \|\| ctx\.role === "ADMIN"/)
  })

  it("type d'image inconnu refusé", async () => {
    expect((await saveBookingLinkImage("avatar", null)).ok).toBe(false)
  })
})

describe("L108 — route publique de l'image", () => {
  const call = (qs: string) => getBookingLinkImage(new NextRequest(`https://www.exemple.fr/api/booking-link-image?${qs}`))

  it("sert l'image enregistrée par CETTE entreprise", async () => {
    const res = await call("company=alpha&kind=banner")
    expect(res.status).toBe(200)
    expect(getMock).toHaveBeenCalledWith(IMG_A, expect.objectContaining({ access: "private" }))
  })

  it("ignore tout pathname passé dans la requête", async () => {
    const res = await call(`company=beta&kind=banner&pathname=${encodeURIComponent(IMG_A)}&url=${encodeURIComponent(IMG_A)}`)
    expect(res.status).toBe(404)
    expect(getMock).not.toHaveBeenCalled()
  })

  it("image d'un autre tenant glissée dans le contenu : 404", async () => {
    await pg.query(`UPDATE companies SET "siteContent" = $1 WHERE id = 2`, [JSON.stringify({ bookingLink: { bannerUrl: IMG_A } })])
    expect((await call("company=beta&kind=banner")).status).toBe(404)
    expect(getMock).not.toHaveBeenCalled()
  })

  it("entreprise archivée, absente, ou paramètres invalides", async () => {
    await pg.exec(`UPDATE companies SET status = 'ARCHIVED' WHERE id = 1`)
    expect((await call("company=alpha&kind=banner")).status).toBe(404)
    expect((await call("company=inconnue&kind=banner")).status).toBe(404)
    expect((await call("company=alpha&kind=autre")).status).toBe(400)
    expect((await call("kind=banner")).status).toBe(400)
    expect(getMock).not.toHaveBeenCalled()
  })

  it("source : seuls « company » et « kind » sont lus dans la requête", () => {
    const src = read("app/api/booking-link-image/route.ts")
    const params = [...src.matchAll(/searchParams\.get\("([^"]+)"\)/g)].map((m) => m[1])
    expect(params.sort()).toEqual(["company", "kind"])
    expect(src).toMatch(/readBookingLinkSettings\(company\.siteContent, company\.id\)/)
    expect(src).not.toMatch(/request\.json|formData|searchParams\.getAll/)
  })
})

describe("L108 admin — câblage tenant (source)", () => {
  it("actions : companyId uniquement depuis requireCompanyMember, filtres par companyId", () => {
    const src = read("app/admin/(dashboard)/mon-lien/actions.ts")
    expect(src).toMatch(/const companyId = ctx\.tenant\.id/)
    expect(src).toMatch(/where\(eq\(services\.companyId, companyId\)\)/)
    expect(src.match(/where\(eq\(companies\.id, companyId\)\)/g)?.length).toBe(2)
    expect(src).not.toMatch(/searchParams|formData\.get|input\.companyId|requireCompanyId\(|resolvePublicRequestTenant/)
  })

  it("page : tenant de requireCompanyMember, lectures avec son id, pas de paramètre d'URL", () => {
    const src = read("app/admin/(dashboard)/mon-lien/page.tsx")
    expect(src).toMatch(/await requireCompanyMember\(\)/)
    expect(src).not.toMatch(/searchParams|params\b/)
    for (const fn of ["getServices", "getCategories", "getVehicleTypes", "getServicePrices", "getSettings", "getLocationConfig"]) {
      expect(src, fn).toMatch(new RegExp(`${fn}\\(companyId\\)`))
    }
  })

  it("route d'upload : préfixe du tenant connecté, ouverte aux sites sur mesure", () => {
    const src = read("app/api/admin/booking-link-image/route.ts")
    expect(src).toMatch(/getCompanyMemberContext\(\)/)
    expect(src).toMatch(/bookingLinkImagePrefix\(ctx\.tenant\.id\)/)
    expect(src).toMatch(/access: "private"/)
    expect(src).not.toMatch(/customSiteKey/)
  })
})

describe("L108 admin — menu", () => {
  const std = { intent: null, customSiteKey: null }

  it("« Mon lien de réservation » est dans le menu, le groupe « En ligne » et « Plus »", () => {
    for (const intent of [null, "booking_only", "public_page", "custom_website"] as const) {
      const nav = buildAdminNav({ intent, customSiteKey: null })
      expect(nav.find((i) => i.href === "/admin/mon-lien")?.label).toBe("Mon lien de réservation")
    }
    const enligne = buildAdminNavGroups(std).find((g) => g.id === "enligne")
    expect(enligne?.items.map((i) => i.href)).toContain("/admin/mon-lien")
    const connaitre = buildPlusGroups(std).find((g) => g.id === "connaitre")
    expect(connaitre?.items.map((i) => i.href)).toContain("/admin/mon-lien")
    expect(existsSync(join(process.cwd(), "app/admin/(dashboard)/mon-lien/page.tsx"))).toBe(true)
  })

  it("site sur mesure : absent du menu mais adresse toujours accessible", () => {
    const opts = { intent: null, customSiteKey: "cleanyzer" }
    expect(buildAdminNav(opts).map((i) => i.href)).not.toContain("/admin/mon-lien")
    expect(buildPlusGroups(opts).flatMap((g) => g.items.map((i) => i.href))).not.toContain("/admin/mon-lien")
    expect(isAdminNavHidden("cleanyzer", "/admin/mon-lien")).toBe(true)
    expect(isAdminRouteHidden("cleanyzer", "/admin/mon-lien")).toBe(false)
    expect(read("app/admin/(dashboard)/mon-lien/page.tsx")).not.toMatch(/redirect\(/)
  })

  it("les autres tenants ne sont pas concernés par ce masquage", () => {
    for (const key of [null, "justclean", "CLEANYZER", "constructor"]) {
      expect(isAdminNavHidden(key, "/admin/mon-lien")).toBe(false)
    }
  })

  it("parcours historiques (Spirit ACS, Rozan) : pas d'entrée (leur lien renvoie vers leur page)", () => {
    for (const key of ["spirit-acs", "rozan"]) {
      expect(buildAdminNav({ intent: null, customSiteKey: key }).map((i) => i.href)).not.toContain("/admin/mon-lien")
    }
  })

  it("« Ma réservation » renvoie vers l'écran du lien", () => {
    expect(read("app/admin/(dashboard)/ma-reservation/page.tsx")).toMatch(/href\("\/admin\/mon-lien"\)/)
  })
})
