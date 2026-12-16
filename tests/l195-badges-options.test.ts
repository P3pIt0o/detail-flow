import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"

/**
 * L195 — badges « Mise en avant » sur /r/<slug> et ordre des options, sur une
 * VRAIE base PostgreSQL en mémoire (aucune base externe).
 */
const { holder } = vi.hoisted(() => ({ holder: { db: null as unknown, companyId: 1 } }))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  get db() {
    return holder.db
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@vercel/blob", () => ({ del: async () => {} }))
vi.mock("@/lib/admin", () => ({
  requireCompanyMember: async () => ({ tenant: { id: holder.companyId } }),
}))
vi.mock("@/lib/tenant", () => ({
  requireCompanyId: async () => holder.companyId,
  getCompanyIdOrNull: async () => holder.companyId,
}))

import * as schema from "@/lib/db/schema"
import { reorderOptions, saveOption } from "@/app/admin/(dashboard)/prestations/actions"
import { getOptions } from "@/lib/booking/queries"
import { OptionsManager } from "@/components/admin/options-manager"
import { BookingLinkHome, type BookingLinkHomeProps } from "@/components/booking-link/booking-link-home"
import { BookingLinkService } from "@/components/booking-link/booking-link-service"
import { DEFAULT_BOOKING_LINK_SETTINGS } from "@/lib/booking-link/settings"
import { buildLinkServiceCards, groupLinkServices } from "@/lib/booking-link/view"

const A = 1
const B = 2
let pg: PGlite

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`
    CREATE TABLE options (id serial PRIMARY KEY, "companyId" int NOT NULL, name text NOT NULL, slug text NOT NULL,
      description text, "priceCents" int NOT NULL DEFAULT 0, "durationMin" int NOT NULL DEFAULT 0,
      "sortOrder" int NOT NULL DEFAULT 0, visible boolean NOT NULL DEFAULT true);
  `)
  holder.db = drizzle(pg, { schema })
})

// Ids fixes : A = 1, 2, 3 (3 masquée) ; B = 11, 12. Tous à sortOrder 0, comme en production.
beforeEach(async () => {
  holder.companyId = A
  await pg.exec(`
    DELETE FROM options;
    INSERT INTO options (id, "companyId", name, slug, visible) VALUES
      (2, 1, 'A2', 'a2', true), (1, 1, 'A1', 'a1', true), (3, 1, 'A3', 'a3', false),
      (11, 2, 'B1', 'b1', true), (12, 2, 'B2', 'b2', true);
    SELECT setval('options_id_seq', 100);
  `)
})

const orders = async (companyId: number) =>
  (
    await pg.query<{ id: number; sortOrder: number }>(
      `SELECT id, "sortOrder" FROM options WHERE "companyId" = $1 ORDER BY id`,
      [companyId],
    )
  ).rows.map((r) => [r.id, r.sortOrder])

const publicIds = async (companyId: number) => (await getOptions(companyId)).map((o) => o.id)

const input = (name: string) => ({ name, description: "", priceCents: 1000, durationMin: 0, visible: true })

describe("L195 — ordre des options", () => {
  it("à égalité de sortOrder, départage par id (même après une mise à jour de ligne)", async () => {
    await pg.exec(`UPDATE options SET name = 'A1 bis' WHERE id = 1`)
    expect(await publicIds(A)).toEqual([1, 2])
  })

  it("écrit 1..n et la page publique suit l'ordre ; l'option masquée garde son rang", async () => {
    expect(await reorderOptions([2, 3, 1])).toEqual({ ok: true })
    expect(await orders(A)).toEqual([[1, 3], [2, 1], [3, 2]])
    expect(await orders(B)).toEqual([[11, 0], [12, 0]])
    expect(await publicIds(A)).toEqual([2, 1])
  })

  it("nouvelle option : en dernier, sans tenir compte des autres entreprises", async () => {
    await reorderOptions([2, 1, 3])
    await pg.exec(`UPDATE options SET "sortOrder" = 50 WHERE "companyId" = 2`)
    expect(await saveOption(input("Nouvelle"))).toEqual({ ok: true })
    expect((await getOptions(A)).at(-1)).toMatchObject({ name: "Nouvelle", sortOrder: 4 })
  })

  it("modifier une option ne change pas son rang", async () => {
    await reorderOptions([2, 1, 3])
    await saveOption({ ...input("Renommée"), id: 2 })
    expect(await orders(A)).toEqual([[1, 2], [2, 1], [3, 3]])
  })
})

describe("L195 — isolation et refus sans écriture", () => {
  const untouched = async () => {
    expect(await orders(A)).toEqual([[1, 0], [2, 0], [3, 0]])
    expect(await orders(B)).toEqual([[11, 0], [12, 0]])
  }

  it("le tenant B ne réordonne pas les options du tenant A", async () => {
    holder.companyId = B
    expect((await reorderOptions([3, 2, 1])).ok).toBe(false)
    await untouched()
  })

  it("le tenant B est refusé même avec autant d'ids de A qu'il a d'options", async () => {
    holder.companyId = B
    expect((await reorderOptions([2, 1])).ok).toBe(false)
    await untouched()
  })

  it.each([
    ["liste mêlant A et B", [3, 2, 1, 11]],
    ["id étranger à la place d'un id de A", [3, 2, 11]],
    ["id inconnu", [3, 2, 999]],
    ["doublon", [1, 2, 2]],
    ["liste incomplète", [2, 1]],
    ["liste vide", []],
    ["valeur non entière", [1, 2, 3.5]],
    ["autre chose qu'une liste", null],
  ])("%s : refus", async (_label, ids) => {
    const res = await reorderOptions(ids as number[])
    expect(res.ok).toBe(false)
    expect(res.error).toBeTruthy()
    await untouched()
  })
})

const button = (markup: string, label: string) => {
  const tag = markup.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0]
  expect(tag, label).toBeTruthy()
  return { tag: tag!, disabled: /\sdisabled=""/.test(tag!) }
}

describe("L195 — flèches des options", () => {
  const option = (id: number, name: string) => ({ id, name, description: null, priceCents: 1000, durationMin: 0, visible: true })

  it("libellés avec le nom, 44 px, désactivées aux extrémités sur fond grisé lisible", () => {
    const markup = renderToStaticMarkup(createElement(OptionsManager, { options: [option(1, "Un"), option(2, "Deux")] }))
    expect(button(markup, "Monter Un").disabled).toBe(true)
    expect(button(markup, "Descendre Un").disabled).toBe(false)
    expect(button(markup, "Monter Deux").disabled).toBe(false)
    expect(button(markup, "Descendre Deux").disabled).toBe(true)
    const { tag } = button(markup, "Monter Un")
    expect(tag).toContain("size-11")
    expect(tag).toContain("disabled:bg-muted")
    expect(tag).toContain("disabled:opacity-100")
    expect(markup).toContain("L&#x27;ordre ici est celui de votre page de réservation.")
  })
})

const vehicleTypes = [{ id: 10, name: "Citadine", slug: "cit", description: null, examples: null }]
const service = (id: number, highlightKind: string | null, highlightLabel: string | null) => ({
  id,
  categoryId: null,
  name: `Prestation ${id}`,
  slug: `p${id}`,
  description: null,
  image: null,
  basePriceCents: 5000,
  durationMin: 60,
  highlightKind,
  highlightLabel,
})
const cards = (list: ReturnType<typeof service>[]) =>
  buildLinkServiceCards(list, vehicleTypes, {}, DEFAULT_BOOKING_LINK_SETTINGS)

const home = (list: ReturnType<typeof service>[]) => {
  const props: BookingLinkHomeProps = {
    slug: "demo",
    name: "Démo",
    logoSrc: null,
    bannerSrc: null,
    headerText: "",
    city: null,
    placeLabel: null,
    phone: null,
    socials: [],
    sections: groupLinkServices(cards(list), []),
  }
  return renderToStaticMarkup(createElement(BookingLinkHome, props))
}
const tunnel = (s: ReturnType<typeof service>) =>
  renderToStaticMarkup(
    createElement(BookingLinkService, { slug: "demo", name: "Démo", logoSrc: null, service: cards([s])[0], placeLabel: null }),
  )
const badge = (markup: string, text: string) => markup.match(new RegExp(`<span class="([^"]*)" title="[^"]*">${text}</span>`))?.[1]

describe("L195 — badge « Mise en avant »", () => {
  const custom = service(1, "custom", "*Le plus populaire")
  const preset = service(2, "most_booked", null)
  const none = service(3, null, null)

  it("la carte transporte le type et le libellé", () => {
    expect(cards([custom, preset, none]).map((c) => [c.highlightKind, c.highlightLabel])).toEqual([
      ["custom", "*Le plus populaire"],
      ["most_booked", null],
      [null, null],
    ])
  })

  it("liste et tunnel : libellé tel que saisi (astérisque gardé), en 14 px", () => {
    for (const markup of [home([custom]), tunnel(custom)]) {
      const classes = badge(markup, "\\*Le plus populaire")
      expect(classes).toContain("text-sm")
      expect(classes).not.toContain("text-xs")
    }
  })

  it("badge prédéfini, sans libellé en base : affiché", () => {
    for (const markup of [home([preset]), tunnel(preset)]) expect(markup).toContain(">Le plus réservé</span>")
  })

  it("sans badge (ou libellé vide) : ni badge ni bloc vide", () => {
    for (const s of [none, service(4, "custom", "   ")]) {
      for (const markup of [home([s]), tunnel(s)]) {
        expect(markup).not.toContain("title=")
        expect(markup).not.toMatch(/<div[^>]*><\/div><h1/)
      }
      expect(tunnel(s)).toMatch(/<h1 class="mt-4 /)
    }
  })
})
