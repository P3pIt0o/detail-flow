import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { NextRequest } from "next/server"

/**
 * L172 — espace partenaire sur une VRAIE base PostgreSQL en mémoire : migration,
 * isolation entre partenaires et entre rôles, seuil « moins de 3 », accès.
 */
const { holder, authMock, blobGet } = vi.hoisted(() => ({
  holder: { db: null as unknown, userId: null as string | null, tenant: null as { id: number } | null },
  authMock: { handler: vi.fn() },
  blobGet: vi.fn(async (_p: string, _o: unknown) => ({ statusCode: 200, stream: "IMG", blob: { contentType: "image/png" } })),
}))

class Denied extends Error {}

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))
vi.mock("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: async () =>
        holder.userId ? { user: { id: holder.userId, email: `${holder.userId}@ex.fr`, name: holder.userId } } : null,
    },
    handler: authMock.handler,
  },
}))
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "www.detailflow.test", origin: "https://www.detailflow.test" }),
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Denied("notFound")
  },
  redirect: (to: string) => {
    throw new Denied(`redirect:${to}`)
  },
}))
vi.mock("@/lib/tenant", () => ({
  getCurrentTenant: async () => holder.tenant,
  getTenantFromMembership: async () => null,
  requireTenant: async () => holder.tenant,
}))
vi.mock("@vercel/blob", () => ({ get: blobGet, del: vi.fn() }))

import * as schema from "@/lib/db/schema"
import { requireCompanyMember, requireSuperAdmin } from "@/lib/admin"
import { requirePartner } from "@/lib/shop/partner-guard"
import {
  getPartnerResults,
  listPartnerAccesses,
  listPartnerOffers,
  markLinkFailed,
} from "@/lib/shop/partner"
import { provisionCompany, provisionCompanyForUser } from "@/lib/company/provision"
import { grantPartnerAccessAction, revokePartnerAccessAction } from "@/app/super-admin/boutique/actions"
import { GET as image } from "@/app/api/partenaire/image/route"

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8")
const MIGRATION = read("scripts/l172-acces-partenaires-migration.sql")
const NOW = new Date("2026-12-14T12:00:00Z")
let pg: PGlite

const q = async <T = Record<string, unknown>>(sql: string) => (await pg.query<T>(sql)).rows
const fd = (values: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(values)) f.set(k, v)
  return f
}
const grant = (partnerId: number, email: string, firstName = "Camille") =>
  grantPartnerAccessAction(null, fd({ partnerId: String(partnerId), email, firstName }))
const userIdOf = async (email: string) =>
  (await q<{ id: string }>(`SELECT id FROM "user" WHERE email = '${email}'`))[0]?.id
const img = (p: string) => image(new NextRequest(`http://localhost/api/partenaire/image?p=${encodeURIComponent(p)}`))

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE "user" (id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE,
      "emailVerified" boolean NOT NULL DEFAULT false, image text, "superAdmin" boolean NOT NULL DEFAULT false,
      "createdAt" timestamp NOT NULL DEFAULT now(), "updatedAt" timestamp NOT NULL DEFAULT now());
    CREATE TABLE account (id text PRIMARY KEY, "accountId" text, "providerId" text, "userId" text, password text);
    CREATE TABLE session (id text PRIMARY KEY, "userId" text, token text, "expiresAt" timestamp);
    CREATE TABLE companies (id serial PRIMARY KEY, name text, slug text, status text NOT NULL DEFAULT 'ACTIVE', "createdAt" timestamp DEFAULT now());
    CREATE TABLE company_members (id serial PRIMARY KEY, "companyId" int NOT NULL, "userId" text NOT NULL, role text, "createdAt" timestamp DEFAULT now());
    INSERT INTO companies (id, name, slug, status) VALUES
      (1, 'Lavage Secret Un', 'secret-un', 'ACTIVE'), (2, 'Lavage Secret Deux', 'secret-deux', 'BETA'),
      (3, 'Lavage Secret Trois', 'secret-trois', 'ACTIVE'), (4, 'Vieux', 'vieux', 'ARCHIVED');
    INSERT INTO "user" (id, name, email, "superAdmin") VALUES
      ('u-pro', 'Pro', 'pro@ex.fr', false), ('u-super', 'Super', 'super@ex.fr', true);
    INSERT INTO company_members ("companyId", "userId", role) VALUES (1, 'u-pro', 'OWNER');
  `)
  await pg.exec(read("scripts/boutique-partenaires-migration.sql"))
  await pg.exec(`INSERT INTO shop_partners (id, name) VALUES (1, 'Marque A'), (2, 'Marque B')`)
  holder.db = drizzle(pg, { schema })
})

beforeEach(() => {
  holder.userId = "u-super"
  holder.tenant = null
  authMock.handler.mockReset()
  authMock.handler.mockResolvedValue(new Response("{}", { status: 200 }))
  blobGet.mockClear()
})

describe("L172 — avant la migration", () => {
  it("personne n'est partenaire, l'inscription n'est pas bloquée, le super-admin a un message clair", async () => {
    holder.userId = "u-pro"
    await expect(requirePartner()).rejects.toThrow("notFound")
    await expect(
      provisionCompanyForUser({ userId: "u-pro", userName: "Pro", userEmail: "pro@ex.fr", companyName: "X", slug: "x" }),
    ).resolves.toMatchObject({ created: false })
    holder.userId = "u-super"
    const r = await grant(1, "a@marque.fr")
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain("l172-acces-partenaires")
    // Transaction annulée : aucun compte orphelin.
    expect(await userIdOf("a@marque.fr")).toBeUndefined()
  })
})

describe("L172 — migration", () => {
  it("rejouable, additive, sans données", async () => {
    await pg.exec(MIGRATION)
    await pg.exec(MIGRATION)
    expect(await q(`SELECT 1 FROM shop_partner_access`)).toEqual([])
    const code = MIGRATION.replace(/--.*$/gm, "").replace(/ON DELETE CASCADE/g, "")
    expect(code).not.toMatch(/\b(DROP|RENAME|INSERT|UPDATE|DELETE|ALTER)\b/i)
    await pg.exec(`
      INSERT INTO shop_products (id, partner_id, category, name, image_pathname, url, promo_code, ends_on, active) VALUES
        (1, 1, 'lavage', 'A visible', 'shop/products/a.jpg', 'https://a.example', 'CODE', NULL, true),
        (2, 1, 'lavage', 'A masque', NULL, 'https://a.example', 'CODE', NULL, false),
        (3, 1, 'lavage', 'A termine', NULL, 'https://a.example', 'CODE', '2026-12-01', true),
        (4, 2, 'lavage', 'B secret', 'shop/products/b.jpg', 'https://b.example', 'CODE', NULL, true);
    `)
  })
})

describe("L172 — donner et retirer un accès", () => {
  it("réservé au super-admin", async () => {
    for (const id of ["u-pro", null]) {
      holder.userId = id
      await expect(grant(1, "a@marque.fr")).rejects.toBeInstanceOf(Denied)
      await expect(revokePartnerAccessAction(1, "u-pro")).rejects.toBeInstanceOf(Denied)
    }
    expect(await q(`SELECT 1 FROM shop_partner_access`)).toEqual([])
  })

  it("crée le compte non vérifié et envoie le lien depuis l'origine de la requête", async () => {
    expect(await grant(1, " A@Marque.fr ")).toMatchObject({ ok: true })
    expect(await grant(2, "b@marque.fr", "Bea")).toMatchObject({ ok: true })
    const [u] = await q(`SELECT name, "emailVerified" FROM "user" WHERE email = 'a@marque.fr'`)
    expect(u).toEqual({ name: "Camille", emailVerified: false })
    const req = authMock.handler.mock.calls[0][0] as Request
    expect(req.url).toBe("https://www.detailflow.test/api/auth/sign-in/magic-link")
    expect(await req.json()).toEqual({ email: "a@marque.fr", callbackURL: "/partenaire", errorCallbackURL: "/partenaire" })
    // Même adresse, même partenaire : invitation renvoyée, pas de doublon.
    expect(await grant(1, "a@marque.fr")).toMatchObject({ ok: true })
    expect(await listPartnerAccesses()).toHaveLength(2)
  })

  it("refuse une adresse pro, super-admin, de SUPER_ADMIN_EMAILS, ou d'un autre partenaire", async () => {
    vi.stubEnv("SUPER_ADMIN_EMAILS", "Chef@ex.fr")
    for (const email of ["pro@ex.fr", "super@ex.fr", "chef@ex.fr", "b@marque.fr", "pas-un-mail"]) {
      expect((await grant(1, email)).ok).toBe(false)
    }
    vi.unstubAllEnvs()
    expect((await grant(99, "c@marque.fr")).ok).toBe(false)
    expect((await grant(1, "c@marque.fr", " ")).ok).toBe(false)
    expect(await listPartnerAccesses()).toHaveLength(2)
    expect(authMock.handler).not.toHaveBeenCalled()
  })

  it("signale un e-mail non parti (refus HTTP ou échec d'envoi)", async () => {
    authMock.handler.mockResolvedValueOnce(new Response("{}", { status: 429 }))
    expect((await grant(1, "a@marque.fr")).ok).toBe(false)
    authMock.handler.mockImplementationOnce(async () => {
      markLinkFailed("a@marque.fr")
      return new Response("{}", { status: 200 })
    })
    expect((await grant(1, "a@marque.fr")).ok).toBe(false)
    expect((await grant(1, "a@marque.fr")).ok).toBe(true)
  })

  it("compte préexistant non vérifié : mot de passe et sessions posés avant retirés", async () => {
    await pg.exec(`
      INSERT INTO "user" (id, name, email) VALUES ('u-tiers', 'Tiers', 'c@marque.fr');
      INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ('c1', 'u-tiers', 'credential', 'u-tiers', 'x');
      INSERT INTO session (id, "userId", token, "expiresAt") VALUES ('s1', 'u-tiers', 't', now());
    `)
    expect(await grant(2, "c@marque.fr")).toMatchObject({ ok: true })
    expect(await q(`SELECT 1 FROM account WHERE "userId" = 'u-tiers'`)).toEqual([])
    expect(await q(`SELECT 1 FROM session WHERE "userId" = 'u-tiers'`)).toEqual([])
    await pg.exec(`DELETE FROM shop_partner_access WHERE user_id = 'u-tiers'`)
  })
})

describe("L172 — rôles", () => {
  it("un partenaire n'a ni /admin, ni /super-admin, ni entreprise", async () => {
    const id = await userIdOf("a@marque.fr")
    holder.userId = id
    await expect(requireCompanyMember()).rejects.toThrow("redirect:/admin/creer-mon-espace")
    holder.tenant = { id: 1 }
    await expect(requireCompanyMember()).rejects.toThrow("notFound")
    holder.tenant = null
    await expect(requireSuperAdmin()).rejects.toThrow("notFound")
    await expect(
      provisionCompanyForUser({ userId: id, userName: "A", userEmail: "a@marque.fr", companyName: "Ma boîte", slug: "ma-boite" }),
    ).rejects.toThrow("partenaire")
    await expect(
      provisionCompany({ name: "Boîte", slug: "boite", ownerName: "A", ownerEmail: "A@marque.fr" }),
    ).rejects.toThrow("partenaire")
    expect(await q(`SELECT 1 FROM companies`)).toHaveLength(4)
    expect(read("app/admin/creer-mon-espace/page.tsx")).toContain('redirect("/partenaire")')
  })

  it("requirePartner : partenaire oui ; detailer et super-admin non ; anonyme = formulaire", async () => {
    holder.userId = await userIdOf("a@marque.fr")
    expect(await requirePartner()).toMatchObject({ partnerId: 1, partnerName: "Marque A" })
    for (const id of ["u-pro", "u-super"]) {
      holder.userId = id
      await expect(requirePartner()).rejects.toThrow("notFound")
    }
    holder.userId = null
    expect(await requirePartner()).toBeNull()
  })
})

describe("L172 — isolation entre partenaires", () => {
  it("vitrine : seulement ses articles, avec leur état", async () => {
    const offers = await listPartnerOffers(1, "2026-12-14")
    expect(offers.map((o) => [o.offer.name, o.status])).toEqual([
      ["A masque", "Masqué"],
      ["A termine", "Offre terminée"],
      ["A visible", "Visible"],
    ])
  })

  it("photos : les siennes seulement, jamais sans session partenaire", async () => {
    holder.userId = await userIdOf("a@marque.fr")
    expect((await img("shop/products/a.jpg")).status).toBe(200)
    expect((await img("shop/products/b.jpg")).status).toBe(404)
    expect(blobGet).toHaveBeenCalledTimes(1)
    holder.userId = null
    expect((await img("shop/products/a.jpg")).status).toBe(404)
    holder.userId = "u-pro"
    await expect(img("shop/products/a.jpg")).rejects.toThrow("notFound")
  })

  it("résultats : seuil à 3 entreprises, clics de B absents, aucune donnée d'entreprise", async () => {
    const click = (product: number, partner: number, company: number, at: string) =>
      pg.exec(`INSERT INTO shop_clicks (product_id, partner_id, "companyId", created_at) VALUES (${product}, ${partner}, ${company}, '${at}')`)
    // Article 1 : 2 entreprises sur 7 j, 3 depuis le début. Article 2 : 2 entreprises.
    await click(1, 1, 1, "2026-12-13 10:00")
    await click(1, 1, 1, "2026-12-13 11:00")
    await click(1, 1, 2, "2026-12-13 10:00")
    await click(1, 1, 3, "2026-11-20 10:00")
    await click(2, 1, 1, "2026-10-01 10:00")
    await click(2, 1, 2, "2026-10-01 10:00")
    for (const c of [1, 2, 3]) await click(4, 2, c, "2026-12-13 10:00")

    const r = await getPartnerResults(1, NOW)
    expect(r.total).toEqual([null, 4, 6])
    expect(r.products).toEqual([
      { id: 1, name: "A visible", clicks: [null, 4, 4] },
      { id: 2, name: "A masque", clicks: [null, null, null] },
      { id: 3, name: "A termine", clicks: [null, null, null] },
    ])
    expect(r.detailers).toBe(3)
    expect(JSON.stringify(r)).not.toMatch(/Secret|B secret|company|@/i)
    expect((await getPartnerResults(2, NOW)).total).toEqual([3, 3, 3])
  })
})

describe("L172 — retrait", () => {
  it("immédiat, et seulement pour le partenaire visé", async () => {
    const id = await userIdOf("a@marque.fr")
    expect((await revokePartnerAccessAction(2, id)).ok).toBe(false)
    expect((await revokePartnerAccessAction(1, id)).ok).toBe(true)
    holder.userId = id
    await expect(requirePartner()).rejects.toThrow("notFound")
    expect((await img("shop/products/a.jpg").catch(() => ({ status: 404 }))).status).toBe(404)
  })
})
