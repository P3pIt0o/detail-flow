import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { NextRequest } from "next/server"

/**
 * L111 — boutique partenaires sur une VRAIE base PostgreSQL en mémoire :
 * migration rejouable, visibilité, lien suivi (entreprise de la session
 * uniquement), écriture réservée au super-admin, photos, statistiques.
 */
const { holder, blob } = vi.hoisted(() => ({
  holder: {
    db: null as unknown,
    session: true,
    companyId: 1,
    userId: "u-a",
    isSuperAdmin: false,
  },
  blob: {
    get: vi.fn(async (_p: string, _o: unknown) => ({ statusCode: 200, stream: "IMG", blob: { contentType: "image/png" } })),
    tokenOpts: null as unknown,
    tokenError: null as unknown,
  },
}))

class Denied extends Error {}

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => {
    if (!holder.session) throw new Denied("login")
    return {
      user: { id: holder.userId, email: "x@example.com", name: "X" },
      tenant: { id: holder.companyId },
      role: "OWNER",
      isSuperAdmin: holder.isSuperAdmin,
    }
  },
  requireSuperAdmin: async () => {
    if (!holder.session || !holder.isSuperAdmin) throw new Denied("notFound")
    return { id: holder.userId }
  },
}))
vi.mock("@vercel/blob", () => ({ get: blob.get }))
vi.mock("@vercel/blob/client", () => ({
  handleUpload: async (opts: { body: { payload: { pathname: string } }; onBeforeGenerateToken: (p: string) => Promise<unknown> }) => {
    blob.tokenOpts = null
    blob.tokenError = null
    try {
      blob.tokenOpts = await opts.onBeforeGenerateToken(opts.body.payload.pathname)
      return { type: "blob.generate-client-token", clientToken: "tok" }
    } catch (e) {
      blob.tokenError = e
      throw e
    }
  },
}))

import * as schema from "@/lib/db/schema"
import { getClickStats, hasVisibleOffers, listVisibleOffers } from "@/lib/shop/store"
import { GET as order } from "@/app/admin/(dashboard)/boutique/commander/[id]/route"
import { GET as image, POST as imageUpload } from "@/app/api/shop/image/route"
import {
  savePartnerAction,
  saveProductAction,
  setPartnerActiveAction,
  setProductActiveAction,
} from "@/app/super-admin/boutique/actions"
import { shopToday } from "@/lib/shop/types"

const MIGRATION = readFileSync(join(process.cwd(), "scripts/boutique-partenaires-migration.sql"), "utf8")
let pg: PGlite
const today = shopToday()
const yesterday = new Date(Date.now() - 2 * 86400000).toLocaleDateString("en-CA", { timeZone: "Europe/Paris" })

function fd(values: Record<string, string>): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries(values)) f.set(k, v)
  return f
}

async function clickCount(where = "true"): Promise<number> {
  const r = await pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM shop_clicks WHERE ${where}`)
  return r.rows[0].n
}

const callOrder = (id: string, query = "") =>
  order(new Request(`http://localhost/admin/boutique/commander/${id}${query}`), { params: Promise.resolve({ id }) })

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE companies (id serial PRIMARY KEY, name text);
    INSERT INTO companies (id, name) VALUES (1, 'A'), (2, 'B');
    CREATE TABLE company_members (id serial PRIMARY KEY, "companyId" int NOT NULL, "userId" text NOT NULL, role text);
    INSERT INTO company_members ("companyId", "userId", role) VALUES (1, 'u-a', 'OWNER'), (2, 'u-b', 'OWNER'), (1, 'u-super-membre', 'ADMIN');
  `)
  holder.db = drizzle(pg, { schema })
})

beforeEach(() => {
  holder.session = true
  holder.companyId = 1
  holder.userId = "u-a"
  holder.isSuperAdmin = false
  blob.get.mockClear()
})

describe("L111 — migration", () => {
  it("rejouable deux fois, additive, sans données d'exemple", async () => {
    await pg.exec(MIGRATION)
    await pg.exec(MIGRATION)
    for (const t of ["shop_partners", "shop_products", "shop_clicks"]) {
      const r = await pg.query(`SELECT 1 FROM ${t}`)
      expect(r.rows).toEqual([])
    }
    const code = MIGRATION.replace(/--.*$/gm, "").replace(/ON DELETE CASCADE/g, "")
    expect(code).not.toMatch(/\b(DROP|RENAME|INSERT|UPDATE|DELETE)\b/i)
    expect(code).not.toMatch(/ALTER\s+(TABLE|COLUMN)/i)
  })

  it("la base refuse un lien non https, un prix et une remise ensemble, un prix ≥ prix public", async () => {
    await pg.exec(`INSERT INTO shop_partners (id, name) VALUES (900, 'Contrôle')`)
    const bad = [
      `('http://x.example', 1000, null, null, null)`,
      `('https://x.example', 1000, 1500, null, null)`,
      `('https://x.example', 2000, null, null, 2000)`,
      `('https://x.example', null, null, null, null)`,
    ]
    for (const v of bad) {
      await expect(
        pg.exec(`INSERT INTO shop_products (partner_id, category, name, url, member_price_cents, discount_bps, promo_code, public_price_cents)
          SELECT 900, 'lavage', 'x', u, m, d, c, p FROM (VALUES ${v}) AS t(u, m, d, c, p)`),
      ).rejects.toThrow()
    }
    await pg.exec(`DELETE FROM shop_partners WHERE id = 900`)
  })
})

describe("L111 — sans catalogue", () => {
  it("aucune offre, aucune entrée de menu, écran et lien en 404", async () => {
    expect(await hasVisibleOffers(today)).toBe(false)
    expect(await listVisibleOffers(today)).toEqual([])
    expect((await callOrder("1")).status).toBe(404)
    expect(await clickCount()).toBe(0)
  })
})

describe("L111 — écriture réservée au super-admin", () => {
  const product = (partnerId: number, extra: Record<string, string> = {}) =>
    fd({
      partnerId: String(partnerId),
      category: "lavage",
      name: "Shampoing",
      url: "https://partenaire.example/shampoing?utm_source=detailflow",
      publicPrice: "24,90",
      memberPrice: "19,90",
      ...extra,
    })

  it("un OWNER non super-admin ne peut ni créer, ni modifier, ni désactiver, ni envoyer une photo", async () => {
    await expect(savePartnerAction(null, fd({ name: "Pirate" }))).rejects.toBeInstanceOf(Denied)
    await expect(saveProductAction(null, product(1))).rejects.toBeInstanceOf(Denied)
    await expect(setPartnerActiveAction(1, false)).rejects.toBeInstanceOf(Denied)
    await expect(setProductActiveAction(1, false)).rejects.toBeInstanceOf(Denied)
    const upload = new NextRequest("http://localhost/api/shop/image", {
      method: "POST",
      body: JSON.stringify({ type: "blob.generate-client-token", payload: { pathname: "shop/products/p.jpg" } }),
    })
    await expect(imageUpload(upload)).rejects.toBeInstanceOf(Denied)
    expect((await pg.query(`SELECT 1 FROM shop_partners`)).rows).toEqual([])
  })

  it("le super-admin crée partenaire et produits ; montants en centimes ; saisies invalides refusées", async () => {
    holder.isSuperAdmin = true
    expect(await savePartnerAction(null, fd({ name: "Partenaire Un" }))).toEqual({ ok: true, message: "Partenaire enregistré." })
    expect((await savePartnerAction(null, fd({ name: "Partenaire Deux" }))).ok).toBe(true)
    const partners = (await pg.query<{ id: number; name: string }>(`SELECT id, name FROM shop_partners ORDER BY id`)).rows
    const [p1, p2] = partners.map((p) => p.id)

    expect(await saveProductAction(null, product(p1))).toEqual({ ok: true, message: "Produit enregistré." })
    const [row] = (await pg.query<Record<string, unknown>>(`SELECT * FROM shop_products`)).rows
    expect(row).toMatchObject({ public_price_cents: 2490, member_price_cents: 1990, discount_bps: null })
    expect(row.url).toBe("https://partenaire.example/shampoing?utm_source=detailflow")

    // Refus : http, prix ET remise, prix ≥ public, aucun avantage, montant à 3 décimales, partenaire inconnu.
    expect((await saveProductAction(null, product(p1, { url: "http://x.example" }))).ok).toBe(false)
    expect((await saveProductAction(null, product(p1, { discount: "10" }))).ok).toBe(false)
    expect((await saveProductAction(null, product(p1, { memberPrice: "30" }))).ok).toBe(false)
    expect((await saveProductAction(null, product(p1, { memberPrice: "" }))).ok).toBe(false)
    expect((await saveProductAction(null, product(p1, { memberPrice: "19,999" }))).ok).toBe(false)
    expect((await saveProductAction(null, product(99999))).ok).toBe(false)

    // Remise seule + code + date de fin passée (expirée) chez le partenaire 2.
    expect(
      (await saveProductAction(null, product(p2, { name: "Cire", category: "polissage", memberPrice: "", discount: "15", promoCode: "DF15" }))).ok,
    ).toBe(true)
    expect((await saveProductAction(null, product(p2, { name: "Expirée", memberPrice: "", promoCode: "OLD", endsOn: yesterday }))).ok).toBe(
      true,
    )
    expect(await pg.query(`SELECT count(*)::int AS n FROM shop_products`)).toMatchObject({ rows: [{ n: 3 }] })
  })
})

describe("L111 — offres visibles et lien suivi", () => {
  const id = async (name: string) =>
    (await pg.query<{ id: number }>(`SELECT id FROM shop_products WHERE name = $1`, [name])).rows[0].id

  it("offres visibles : l'expirée est masquée ; le menu apparaît", async () => {
    expect(await hasVisibleOffers(today)).toBe(true)
    expect((await listVisibleOffers(today)).map((o) => o.name).sort()).toEqual(["Cire", "Shampoing"])
    const cire = (await listVisibleOffers(today)).find((o) => o.name === "Cire")!
    expect(cire).toMatchObject({ discountBps: 1500, memberPriceCents: null, promoCode: "DF15", partnerName: "Partenaire Deux" })
  })

  it("redirige vers l'adresse du catalogue seulement et compte le clic pour l'entreprise de la session", async () => {
    const res = await callOrder(String(await id("Shampoing")), "?companyId=2&url=https://evil.example")
    expect(res.status).toBe(303)
    expect(res.headers.get("location")).toBe("https://partenaire.example/shampoing?utm_source=detailflow")
    expect(res.headers.get("referrer-policy")).toBe("no-referrer")
    expect(await clickCount(`"companyId" = 1`)).toBe(1)
    expect(await clickCount(`"companyId" = 2`)).toBe(0)
  })

  it("A ne peut pas compter pour B : B compte pour B", async () => {
    holder.companyId = 2
    holder.userId = "u-b"
    await callOrder(String(await id("Shampoing")))
    await callOrder(String(await id("Cire")))
    expect(await clickCount(`"companyId" = 2`)).toBe(2)
    expect(await clickCount(`"companyId" = 1`)).toBe(1)
  })

  it("offre expirée, inconnue ou identifiant forgé : 404 et aucun clic", async () => {
    const before = await clickCount()
    expect((await callOrder(String(await id("Expirée")))).status).toBe(404)
    expect((await callOrder("424242")).status).toBe(404)
    expect((await callOrder("1 OR 1=1")).status).toBe(404)
    expect((await callOrder("-1")).status).toBe(404)
    expect(await clickCount()).toBe(before)
  })

  it("non connecté : refusé, aucun clic", async () => {
    holder.session = false
    const before = await clickCount()
    await expect(callOrder(String(await id("Shampoing")))).rejects.toBeInstanceOf(Denied)
    expect(await clickCount()).toBe(before)
  })

  it("super-admin en assistance non membre : redirigé mais non compté ; super-admin membre : compté", async () => {
    holder.isSuperAdmin = true
    holder.userId = "u-super-externe"
    const before = await clickCount()
    const res = await callOrder(String(await id("Shampoing")))
    expect(res.status).toBe(303)
    expect(await clickCount()).toBe(before)
    holder.userId = "u-super-membre"
    await callOrder(String(await id("Shampoing")))
    expect(await clickCount()).toBe(before + 1)
  })

  it("produit désactivé puis partenaire désactivé : masqués, aucun clic ; réactivation", async () => {
    holder.isSuperAdmin = true
    const shampoing = await id("Shampoing")
    expect((await setProductActiveAction(shampoing, false)).ok).toBe(true)
    holder.isSuperAdmin = false
    const before = await clickCount()
    expect((await callOrder(String(shampoing))).status).toBe(404)
    expect((await listVisibleOffers(today)).map((o) => o.name)).toEqual(["Cire"])

    holder.isSuperAdmin = true
    const p2 = (await pg.query<{ id: number }>(`SELECT partner_id AS id FROM shop_products WHERE name = 'Cire'`)).rows[0].id
    expect((await setPartnerActiveAction(p2, false)).ok).toBe(true)
    expect(await hasVisibleOffers(today)).toBe(false)
    holder.isSuperAdmin = false
    expect((await callOrder(String(await id("Cire")))).status).toBe(404)
    expect(await clickCount()).toBe(before)

    holder.isSuperAdmin = true
    expect((await setPartnerActiveAction(p2, true)).ok).toBe(true)
    expect((await setProductActiveAction(shampoing, true)).ok).toBe(true)
    expect((await setProductActiveAction("abc", true)).ok).toBe(false)
    expect((await setProductActiveAction(shampoing, "oui")).ok).toBe(false)
  })
})

describe("L111 — photos", () => {
  it("jeton d'envoi : super-admin, chemin shop/products, 2 Mo, JPEG/PNG/WebP, privé", async () => {
    holder.isSuperAdmin = true
    const req = (pathname: string) =>
      new NextRequest("http://localhost/api/shop/image", {
        method: "POST",
        body: JSON.stringify({ type: "blob.generate-client-token", payload: { pathname } }),
      })
    expect((await imageUpload(req("shop/products/photo.jpg"))).status).toBe(200)
    expect(blob.tokenOpts).toEqual({
      access: "private",
      addRandomSuffix: true,
      allowedContentTypes: ["image/jpeg", "image/png", "image/webp"],
      maximumSizeInBytes: 2 * 1024 * 1024,
    })
    expect((await imageUpload(req("visit-photos/company-1/x.jpg"))).status).toBe(400)
  })

  it("servie à un detailer seulement si l'offre est visible ; jamais si masquée ; aperçu admin réservé", async () => {
    await pg.exec(`
      UPDATE shop_products SET image_pathname = 'shop/products/visible.jpg' WHERE name = 'Shampoing';
      UPDATE shop_products SET image_pathname = 'shop/products/expiree.jpg' WHERE name = 'Expirée';
    `)
    const get = (q: string) => image(new NextRequest(`http://localhost/api/shop/image?${q}`))
    expect((await get("p=shop/products/visible.jpg")).status).toBe(200)
    expect((await get("p=shop/products/expiree.jpg")).status).toBe(404)
    expect((await get("p=shop/products/inconnue.jpg")).status).toBe(404)
    expect((await get("p=visit-photos/company-2/x.jpg")).status).toBe(404)
    // Un OWNER ne passe pas par l'aperçu super-admin.
    await expect(get("admin=1&p=shop/products/expiree.jpg")).rejects.toBeInstanceOf(Denied)
    holder.isSuperAdmin = true
    expect((await get("admin=1&p=shop/products/expiree.jpg")).status).toBe(200)
    holder.isSuperAdmin = false
    holder.session = false
    await expect(get("p=shop/products/visible.jpg")).rejects.toBeInstanceOf(Denied)
    expect(blob.get).toHaveBeenCalledTimes(2)
  })
})

describe("L111 — statistiques", () => {
  it("clics et entreprises distinctes, 30 jours et total, par partenaire et par produit", async () => {
    // Un clic ancien (40 jours) de l'entreprise 2 sur Shampoing.
    await pg.exec(`
      INSERT INTO shop_clicks (product_id, partner_id, "companyId", created_at)
      SELECT id, partner_id, 2, now() - interval '40 days' FROM shop_products WHERE name = 'Shampoing';
    `)
    const stats = await getClickStats()
    const shampoing = stats.byProduct.find((r) => r.name === "Shampoing")!
    // Récents : A (1) + B (1) + super-admin membre de A (1) = 3 clics, 2 entreprises ; + 1 ancien de B.
    expect(shampoing).toMatchObject({ clicks30: 3, companies30: 2, clicksTotal: 4, companiesTotal: 2 })
    expect(stats.byProduct.find((r) => r.name === "Cire")).toMatchObject({ clicks30: 1, companies30: 1, clicksTotal: 1, companiesTotal: 1 })
    expect(stats.byProduct.find((r) => r.name === "Expirée")).toMatchObject({ clicks30: 0, companies30: 0, clicksTotal: 0, companiesTotal: 0 })
    expect(stats.byPartner.map((r) => [r.name, r.clicks30, r.companies30, r.clicksTotal, r.companiesTotal])).toEqual([
      ["Partenaire Deux", 1, 1, 1, 1],
      ["Partenaire Un", 3, 2, 4, 2],
    ])
  })
})
