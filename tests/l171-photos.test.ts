import { randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import sharp from "sharp"

/** L171 — photos de la boutique lues chez le partenaire : base en mémoire, réseau et Blob simulés. */
const { holder, put, del } = vi.hoisted(() => ({
  holder: { db: null as unknown, superAdmin: true },
  put: vi.fn(),
  del: vi.fn(),
}))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))
vi.mock("@vercel/blob", () => ({ put, del }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/admin", () => ({
  requireSuperAdmin: async () => {
    if (!holder.superAdmin) throw new Error("NEXT_NOT_FOUND")
  },
}))

import { importPartnerPhotosAction } from "@/app/super-admin/boutique/actions"
import type { NetDeps, RawResponse } from "@/lib/flow/agent/site-reader"
import { extractImageUrl, importMissingPhotos, importSummary } from "@/lib/shop/photo-import"
import { SHOP_IMAGE_MAX_BYTES, isShopImagePath } from "@/lib/shop/types"

const PAGE = "https://algo.fr/produits/a/"
const IMG = "https://algo.fr/img/a.jpg"

const res = (body: Buffer | string = "", over: Partial<RawResponse> = {}): RawResponse => ({
  status: 200,
  location: null,
  body: Buffer.from(body),
  truncated: false,
  ...over,
})
const og = (src: string) => `<html><head><meta content="${src}" property="og:image" /></head></html>`

let jpeg: Buffer
function net(routes: Record<string, RawResponse>, ips: Record<string, string> = {}) {
  const request = vi.fn(async (url: URL) => routes[url.href] ?? res("", { status: 404 }))
  return { resolve: async (host: string) => [ips[host] ?? "93.184.216.34"], request } satisfies NetDeps
}
const good = () => net({ [PAGE]: res(og(IMG)), [IMG]: res(jpeg) })

describe("L171 — image de la page", () => {
  it("og:image : absolue, relative, &amp;", () => {
    expect(extractImageUrl(og(IMG), PAGE)).toBe(IMG)
    expect(extractImageUrl(og("../../img/a.jpg"), PAGE)).toBe(IMG)
    expect(extractImageUrl(og("/i.jpg?a=1&amp;b=2"), PAGE)).toBe("https://algo.fr/i.jpg?a=1&b=2")
    expect(extractImageUrl(`<meta property="og:image:width" content="600">`, PAGE)).toBeNull()
  })
  it("sans og:image : image produit seulement, sinon rien", () => {
    const logo = `<img src="/logo.png">`
    expect(extractImageUrl(`${logo}<img class="x wp-post-image" src="/p-300.jpg" data-large_image="/p.jpg">`, PAGE)).toBe("https://algo.fr/p.jpg")
    expect(extractImageUrl(`${logo}<img itemprop="image" src='/q.jpg'>`, PAGE)).toBe("https://algo.fr/q.jpg")
    expect(extractImageUrl(logo, PAGE)).toBeNull()
  })
})

describe("L171 — import", () => {
  let pg: PGlite
  const images = async () =>
    (await pg.query<{ id: number; image_pathname: string | null }>(`SELECT id, image_pathname FROM shop_products ORDER BY id`)).rows.map(
      (r) => r.image_pathname,
    )
  const add = (url: string, partner = 1, active = true, image: string | null = null) =>
    pg.query(`INSERT INTO shop_products (partner_id, category, name, url, active, image_pathname, discount_bps) VALUES ($1,'lavage','P',$2,$3,$4,2000)`, [
      partner,
      url,
      active,
      image,
    ])

  beforeAll(async () => {
    jpeg = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#369" } }).jpeg().toBuffer()
    pg = new PGlite()
    await pg.exec(`CREATE TABLE companies (id serial PRIMARY KEY)`)
    await pg.exec(readFileSync("scripts/boutique-partenaires-migration.sql", "utf8"))
    await pg.exec(`INSERT INTO shop_partners (name) VALUES ('Algo'), ('Autre')`)
    holder.db = drizzle(pg)
  })
  afterAll(async () => {
    await pg.close()
  })
  beforeEach(async () => {
    holder.superAdmin = true
    put.mockReset().mockImplementation(async () => ({ pathname: `shop/products/photo-${put.mock.calls.length}.webp` }))
    del.mockReset()
    await pg.exec(`DELETE FROM shop_products`)
  })

  it("ajoute une photo WebP privée de 1600 px au plus", async () => {
    await add(PAGE)
    expect(await importMissingPhotos(1, good())).toEqual({ added: 1, notFound: 0, remaining: 0 })
    const [path, data, options] = put.mock.calls[0]
    expect(isShopImagePath(path)).toBe(true)
    expect(options).toMatchObject({ access: "private", contentType: "image/webp", addRandomSuffix: true })
    expect(await sharp(data).metadata()).toMatchObject({ format: "webp", width: 1600 })
    expect(await images()).toEqual(["shop/products/photo-1.webp"])
  })

  it("article illustré, désactivé ou d'un autre partenaire : ni lu ni modifié", async () => {
    await add(PAGE, 1, true, "shop/products/deja.webp")
    await add(PAGE, 1, false)
    await add(PAGE, 2)
    const n = good()
    expect(await importMissingPhotos(1, n)).toEqual({ added: 0, notFound: 0, remaining: 0 })
    expect(n.request).not.toHaveBeenCalled()
    expect(put).not.toHaveBeenCalled()
    expect(await images()).toEqual(["shop/products/deja.webp", null, null])
  })

  it("illustré entre-temps : la photo en place reste, le fichier déposé est supprimé", async () => {
    await add(PAGE)
    put.mockImplementation(async () => {
      await pg.exec(`UPDATE shop_products SET image_pathname = 'shop/products/main.webp'`)
      return { pathname: "shop/products/perdu.webp" }
    })
    expect(await importMissingPhotos(1, good())).toEqual({ added: 0, notFound: 0, remaining: 0 })
    expect(del).toHaveBeenCalledWith("shop/products/perdu.webp")
    expect(await images()).toEqual(["shop/products/main.webp"])
  })

  it("écriture en base en erreur : le fichier n'est pas supprimé (elle a pu aboutir)", async () => {
    await add(PAGE)
    put.mockResolvedValue({ pathname: "shop/products/\u0000.webp" }) // refusé par PostgreSQL
    vi.spyOn(console, "error").mockImplementationOnce(() => {})
    expect(await importMissingPhotos(1, good())).toEqual({ added: 0, notFound: 1, remaining: 0 })
    expect(del).not.toHaveBeenCalled()
  })

  it("écran : résultat sous la liste, photo du formulaire ouvert tenue à jour", () => {
    const ui = readFileSync("components/super-admin/shop-forms.tsx", "utf8")
    expect(ui.indexOf("state={photos.pending")).toBeGreaterThan(ui.indexOf("Aucun partenaire pour"))
    expect(ui).toContain("<PhotoField key={e?.imagePathname")
  })

  it.each([
    ["lien avec un port", "https://algo.fr:8443/a", {}, {}],
    ["IP écrite", "https://127.0.0.1/a", {}, {}],
    ["nom résolu en IP privée", PAGE, {}, { "algo.fr": "10.0.0.1" }],
    ["adresse locale", PAGE, {}, { "algo.fr": "127.0.0.1" }],
    ["redirection de la page vers un autre domaine", PAGE, { [PAGE]: res("", { status: 302, location: "https://autre.fr/" }) }, {}],
    ["image en http", PAGE, { [PAGE]: res(og("http://algo.fr/img/a.jpg")) }, {}],
    ["image d'un autre domaine", PAGE, { [PAGE]: res(og("https://autre.fr/a.jpg")) }, {}],
    ["image d'un sous-domaine", PAGE, { [PAGE]: res(og("https://cdn.algo.fr/a.jpg")) }, {}],
    ["redirection de l'image vers un autre domaine", PAGE, { [IMG]: res("", { status: 301, location: "https://autre.fr/a.jpg" }) }, {}],
  ])("refus : %s", async (_label, link, routes, ips) => {
    await add(link)
    // L'adresse en http répond aussi : seul le contrôle https la fait refuser.
    const served = { [PAGE]: res(og(IMG)), [IMG]: res(jpeg), "http://algo.fr/img/a.jpg": res(jpeg) }
    const n = net({ ...served, ...(routes as Record<string, RawResponse>) }, ips as Record<string, string>)
    expect(await importMissingPhotos(1, n)).toEqual({ added: 0, notFound: 1, remaining: 0 })
    for (const [url] of n.request.mock.calls) expect((url as URL).host).toBe("algo.fr")
    expect(put).not.toHaveBeenCalled()
  })

  it.each([
    ["SVG", () => res(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>`)],
    ["HTML", () => res("<html></html>")],
    ["fichier source trop gros", () => res(jpeg, { truncated: true })],
  ])("refus du fichier : %s", async (_label, image) => {
    await add(PAGE)
    expect(await importMissingPhotos(1, net({ [PAGE]: res(og(IMG)), [IMG]: image() }))).toMatchObject({ added: 0, notFound: 1 })
    expect(put).not.toHaveBeenCalled()
  })

  it("refus d'une sortie au-delà de la taille maximale", async () => {
    const noise = await sharp(randomBytes(1600 * 2400 * 3), { raw: { width: 1600, height: 2400, channels: 3 } })
      .jpeg({ quality: 100 })
      .toBuffer()
    expect((await sharp(noise).webp({ quality: 80 }).toBuffer()).length).toBeGreaterThan(SHOP_IMAGE_MAX_BYTES)
    await add(PAGE)
    expect(await importMissingPhotos(1, net({ [PAGE]: res(og(IMG)), [IMG]: res(noise) }))).toMatchObject({ added: 0, notFound: 1 })
    expect(put).not.toHaveBeenCalled()
  })

  it("temps écoulé : le reste est annoncé pour le clic suivant", async () => {
    await add(PAGE)
    expect(await importMissingPhotos(1, good(), 0)).toEqual({ added: 0, notFound: 0, remaining: 1 })
  })

  it("sans super-admin : refusé, rien n'est lu ni écrit", async () => {
    await add(PAGE)
    holder.superAdmin = false
    await expect(importPartnerPhotosAction(1)).rejects.toThrow()
    expect(put).not.toHaveBeenCalled()
    expect(await images()).toEqual([null])
  })

  it("action : identifiant invalide, puis rien à faire", async () => {
    expect(await importPartnerPhotosAction("1 OR 1")).toMatchObject({ ok: false })
    expect(await importPartnerPhotosAction(1)).toEqual({ ok: true, message: "Aucune photo manquante." })
  })

  it("phrase de résultat", () => {
    expect(importSummary({ added: 22, notFound: 3, remaining: 0 })).toBe("22 photos ajoutées, 3 introuvables : ajoutez-les à la main.")
    expect(importSummary({ added: 1, notFound: 1, remaining: 0 })).toBe("1 photo ajoutée, 1 introuvable : ajoutez-la à la main.")
    expect(importSummary({ added: 12, notFound: 0, remaining: 13 })).toBe("12 photos ajoutées, 0 introuvable. 13 articles restants : relancez.")
    expect(importSummary({ added: 0, notFound: 0, remaining: 1 })).toBe("0 photo ajoutée, 0 introuvable. 1 article restant : relancez.")
  })
})
