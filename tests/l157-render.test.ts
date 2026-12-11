import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"

vi.mock("server-only", () => ({}))

import { BookingLinkHome, type BookingLinkHomeProps } from "@/components/booking-link/booking-link-home"
import { DEFAULT_BOOKING_LINK_SETTINGS } from "@/lib/booking-link/settings"
import { buildLinkServiceCards, groupLinkServices } from "@/lib/booking-link/view"
import { pickSlotDuration } from "@/lib/booking-link/next-slot"

const services = [
  {
    id: 1,
    categoryId: null,
    name: "Intérieur complet",
    slug: "int",
    description: "✓ Aspiration ✓ Plastiques ✓ Vitres ✓ Seuils ✓ Parfum",
    image: null,
    basePriceCents: 8000,
    durationMin: 90,
  },
  { id: 2, categoryId: null, name: "Extérieur", slug: "ext", description: "Lavage main.", image: null, basePriceCents: 5000, durationMin: 60 },
]
const vehicleTypes = [{ id: 10, name: "Citadine", slug: "cit", description: null, examples: null }]
const priceMap = { "1-10": { priceCents: 8000, durationMin: 90 }, "2-10": { priceCents: 5000, durationMin: 60 } }
const settings = { ...DEFAULT_BOOKING_LINK_SETTINGS, popularServiceIds: [1] }

function props(over: Partial<BookingLinkHomeProps> = {}): BookingLinkHomeProps {
  return {
    slug: "garage-demo",
    name: "Garage Démo",
    logoSrc: null,
    bannerSrc: null,
    headerText: "",
    city: "Annecy",
    placeLabel: null,
    placeChips: ["Se déplace", "En atelier"],
    phone: { display: "+32 492 10 68 26", raw: "+32492106826" },
    socials: [],
    sections: groupLinkServices(buildLinkServiceCards(services, vehicleTypes, priceMap, settings), []),
    ...over,
  }
}

describe("L157 rendu de la page du lien", () => {
  const html = renderToStaticMarkup(createElement(BookingLinkHome, props()))

  it("« Conseillé », pastilles, bouton Appeler lisible avec tel: brut", () => {
    expect(html).toContain("Conseillé")
    expect(html).not.toContain("Populaire")
    expect(html).toContain("Se déplace")
    expect(html).toContain("En atelier")
    expect(html).toContain("Appeler")
    expect(html).toContain("+32 492 10 68 26")
    expect(html).toContain('href="tel:+32492106826"')
  })
  it("boutons et blocs du bas masqués sans donnée ; filtres seulement avec catégories", () => {
    for (const absent of ["Itinéraire", "Écrire", "Instagram", "Options à ajouter", "Ce qu&#x27;en disent", "Infos pratiques", "Prochain créneau", "Catégories", "Non compris"]) {
      expect(html, absent).not.toContain(absent)
    }
    const cards = buildLinkServiceCards(services.map((s) => ({ ...s, categoryId: s.id })), vehicleTypes, priceMap, settings)
    const filtered = renderToStaticMarkup(
      createElement(BookingLinkHome, props({ sections: groupLinkServices(cards, [{ id: 1, name: "Intérieur", slug: "i", description: null }, { id: 2, name: "Dehors", slug: "d", description: null }]) })),
    )
    expect(filtered).toContain('aria-label="Catégories"')
    expect(filtered).toContain(">Tout</button>")
  })
  it("créneau sur la seule prestation conseillée, options, mentions, avis et infos", () => {
    const cards = buildLinkServiceCards(
      [{ ...services[0], description: "✓ Aspiration\nNon compris : poils d'animaux" }, services[1]],
      vehicleTypes,
      priceMap,
      settings,
    )
    const full = renderToStaticMarkup(
      createElement(
        BookingLinkHome,
        props({
          sections: groupLinkServices(cards, []),
          featuredCta: "Réserver — demain 9 h",
          directionsHref: "https://www.google.com/maps/dir/?api=1&destination=x",
          writeHref: "mailto:pro@example.test",
          options: [{ id: 1, name: "Cuirs", priceLabel: "25 €" }],
          reviews: {
            average: 4.8,
            count: 6,
            latest: { id: 6, authorName: "Julie", rating: 5, text: "Parfait" },
            reviews: [{ id: 6, authorName: "Julie", rating: 5, text: "Parfait" }],
            summary: null,
            summaryStale: false,
          },
          practical: [{ label: "Zone", lines: ["Jusqu'à 30 km autour d'Annecy"] }],
        }),
      ),
    )
    expect(full.match(/Réserver — demain 9 h/g)).toHaveLength(1)
    for (const present of ["Itinéraire", "Écrire", "Options à ajouter", "25 €", "Non compris : poils", "4,8", "Voir les 6 avis", "Infos pratiques"]) {
      expect(full, present).toContain(present)
    }
    expect(full).not.toContain("Résumé automatique")
    expect(full).not.toMatch(/\bIA\b/)
    expect(full).not.toMatch(/class="[^"]*\bfixed\b/)
  })
  it("3 inclus visibles puis « + 2 autres inclus » ; description simple : une ligne", () => {
    expect(html).toContain("+ 2 autres inclus")
    expect(html).toContain("<details")
    expect(html).toContain("Lavage main.")
    expect(html).not.toContain("✓")
  })
  it("sans bannière : dégradé bleu ; sans logo : initiales sur fond bleu ; aucun bouton fixe", () => {
    expect(html).toContain("bg-gradient-to-br")
    expect(html).toContain("bg-primary font-bold text-primary-foreground")
    expect(html).not.toMatch(/\bfixed\b/)
    expect(html).not.toContain("Réserver un créneau")
  })
  it("galerie masquée sans photo, affichée avec photos", () => {
    expect(html).not.toContain("Nos réalisations")
    const withGallery = renderToStaticMarkup(
      createElement(BookingLinkHome, props({ gallery: [{ id: 1, beforeImageUrl: "/b.jpg", afterImageUrl: "/a.jpg", title: "BMW", description: null }] })),
    )
    expect(withGallery).toContain("Nos réalisations")
    expect(withGallery).toContain("/a.jpg")
  })
  it("deux conseillées : le créneau est calculé et affiché sur la même carte", () => {
    const cards = buildLinkServiceCards(
      [{ ...services[0], categoryId: 2 }, { ...services[1], categoryId: 1 }],
      vehicleTypes,
      priceMap,
      { ...settings, popularServiceIds: [1, 2] },
    )
    const sections = groupLinkServices(cards, [
      { id: 1, name: "Dehors", slug: "d", description: null },
      { id: 2, name: "Intérieur", slug: "i", description: null },
    ])
    // Première conseillée AFFICHÉE : « Extérieur » (60 min), pas la première du lien (90 min).
    expect(pickSlotDuration(sections.flatMap((s) => s.services))).toBe(60)
    const out = renderToStaticMarkup(createElement(BookingLinkHome, props({ sections, featuredCta: "CRENEAU" })))
    expect(out).toMatch(/aria-label="Réserver : Extérieur">CRENEAU</)
    expect(out.match(/CRENEAU/g)).toHaveLength(1)
    // Filtres au-dessus du titre, comme l'aperçu.
    expect(out.indexOf('aria-label="Catégories"')).toBeLessThan(out.indexOf("Choisissez votre prestation"))
  })
  it("« + 1 autre inclus » au singulier", () => {
    const cards = buildLinkServiceCards([{ ...services[0], description: "✓ a ✓ b ✓ c ✓ d" }], vehicleTypes, priceMap, settings)
    const out = renderToStaticMarkup(createElement(BookingLinkHome, props({ sections: groupLinkServices(cards, []) })))
    expect(out).toContain("+ 1 autre inclus")
  })
  it("« Écrire » n'utilise que l'e-mail professionnel, jamais celui du compte", () => {
    const page = readFileSync("app/r/[slug]/page.tsx", "utf8")
    expect(page).toContain("linkWriteHref(phone?.raw, data.settings.businessEmail, tenant.country)")
  })
  it("aperçu admin : aucun lien actif", () => {
    const preview = renderToStaticMarkup(createElement(BookingLinkHome, props({ preview: true })))
    expect(preview).not.toMatch(/<a\s/)
  })
})

describe("L157 isolation tenant des réalisations", () => {
  it("tenant B ne voit pas les réalisations du tenant A ; [] sans tenant", async () => {
    vi.resetModules()
    const rowsByCompany: Record<number, Array<Record<string, unknown>>> = {
      1: [{ id: 1, companyId: 1, beforeImageUrl: "a-b", afterImageUrl: "a-a", title: "A", description: null, sortOrder: 0 }],
      2: [{ id: 2, companyId: 2, beforeImageUrl: "b-b", afterImageUrl: "b-a", title: "B", description: null, sortOrder: 0 }],
    }
    let current: { id: number; slug: string } | null = { id: 2, slug: "tenant-b" }
    vi.doMock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }))
    vi.doMock("@/lib/tenant", () => ({ getCurrentTenant: async () => current }))
    vi.doMock("@/lib/db/schema", () => ({ beforeAfterGallery: { companyId: "companyId", sortOrder: "s", id: "id" } }))
    vi.doMock("drizzle-orm", () => ({
      and: () => null,
      asc: () => null,
      eq: (_col: unknown, v: number) => v,
    }))
    vi.doMock("@/lib/db", () => ({
      db: {
        select: () => ({
          from: () => ({
            where: (companyId: number) => ({ orderBy: async () => rowsByCompany[companyId] ?? [] }),
          }),
        }),
      },
    }))
    const { getPublicGallery } = await import("@/lib/public-gallery")
    const forB = await getPublicGallery()
    expect(forB.map((g) => g.title)).toEqual(["B"])
    expect(JSON.stringify(forB)).not.toContain("a-a")
    current = null
    expect(await getPublicGallery()).toEqual([])
  })
  it("la page du lien n'utilise aucun companyId venant de la requête", () => {
    const page = readFileSync("app/r/[slug]/page.tsx", "utf8")
    expect(page).toContain("getPublicGallery()")
    expect(page).not.toMatch(/searchParams[^;]*companyId|companyId[^;]*searchParams/)
  })
})

describe("L157 isolation tenant des prestations", () => {
  it("la lecture des prestations est filtrée sur l'entreprise courante", async () => {
    vi.resetModules()
    const rows = [{ companyId: 1, name: "A" }, { companyId: 2, name: "B" }]
    vi.doMock("@/lib/tenant", () => ({ requireCompanyId: async () => 2, getCompanyIdOrNull: async () => 2 }))
    vi.doMock("@/lib/services/highlight-store", () => ({ attachServiceHighlights: async (_c: number, r: unknown) => r }))
    vi.doMock("@/lib/db/schema", () => {
      const table = { companyId: "companyId", visible: "visible", sortOrder: "s", id: "id" }
      const names = ["services", "servicePrices", "serviceCategories", "vehicleTypes", "options", "settings", "businessHours", "timeOff", "bookings", "bookingItems", "bookingItemOptions"]
      return Object.fromEntries(names.map((n) => [n, table]))
    })
    vi.doMock("drizzle-orm", () => ({
      and: (...parts: unknown[]) => parts[0],
      eq: (_col: unknown, v: unknown) => v,
      asc: () => null,
      count: () => null,
      inArray: () => null,
      ne: () => null,
    }))
    vi.doMock("@/lib/db", () => ({
      db: { select: () => ({ from: () => ({ where: (cid: number) => ({ orderBy: async () => rows.filter((r) => r.companyId === cid) }) }) }) },
    }))
    const { getServices } = await import("@/lib/booking/queries")
    expect((await getServices()).map((s) => s.name)).toEqual(["B"])
  })
})

describe("L157 super-admin : carte", () => {
  it("message en bouton principal, admin gardé, aucun volet ni second lien", async () => {
    vi.resetModules()
    vi.doUnmock("react")
    vi.doUnmock("drizzle-orm")
    vi.doUnmock("@/lib/db")
    vi.doUnmock("@/lib/db/schema")
    vi.doMock("@/app/super-admin/actions", () => ({}))
    const { CompanyCard } = await import("@/components/super-admin/company-card")
    const react = await import("react")
    const server = await import("react-dom/server")
    const company = {
      id: 1, name: "WaxLab", slug: "waxlab", status: "ACTIVE", betaStartedAt: null, betaEndsAt: null,
      createdAt: new Date("2026-12-01"), ownerEmail: "pro@example.test", bookingCount: 0, ownerActivated: true,
      licensePlan: null, licenseGeneration: null, billingMode: "free", subscriptionStatus: null, serviceCount: 0,
      customSiteKey: null, customSitePublished: false, bookingLinkEnabled: true, onboardingIntent: "booking_only",
    }
    const out = server.renderToStaticMarkup(
      react.createElement(CompanyCard, { company, rootDomain: "detailflow.fr", now: Date.parse("2026-12-08") }),
    )
    expect(out).toContain("Envoyer un message")
    expect(out).toContain("Ouvrir son admin")
    expect(out).not.toContain("Publication, licence")
    // Décision du 09/12 : le lien affiché et copié est /r/<slug>.
    const filters = await import("@/lib/super-admin/company-filters")
    const spy = vi.fn(filters.cardPublicUrl)
    vi.resetModules()
    vi.doMock("@/lib/super-admin/company-filters", () => ({ ...filters, cardPublicUrl: spy }))
    const spied = await import("@/components/super-admin/company-card")
    const react2 = await import("react")
    const server2 = await import("react-dom/server")
    const active = server2.renderToStaticMarkup(
      react2.createElement(spied.CompanyCard, { company: { ...company, licensePlan: "FREE" }, rootDomain: "detailflow.fr", now: Date.parse("2026-12-08") }),
    )
    expect(spy.mock.calls[0][1]).toBe("https://www.detailflow.fr/r/waxlab")
    // /r/<slug> ne dépend pas du réglage « Lien de réservation actif » (qui ne concerne que /book).
    const linkShown = (status: string) => {
      spy.mockClear()
      server2.renderToStaticMarkup(
        react2.createElement(spied.CompanyCard, { company: { ...company, status, bookingLinkEnabled: false }, rootDomain: "detailflow.fr", now: Date.parse("2026-12-08") }),
      )
      return spy.mock.results[0].value as string
    }
    for (const status of ["ACTIVE", "BETA"]) expect(linkShown(status), status).toBe("https://www.detailflow.fr/r/waxlab")
    for (const status of ["SUSPENDED", "ARCHIVED"]) expect(linkShown(status), status).not.toContain("/r/waxlab")
    vi.doUnmock("@/lib/super-admin/company-filters")
    // Statut « Active » non répété, offre en libellé lisible.
    expect(active).not.toContain(">Active<")
    expect(active).toContain(">Free<")
  })

  it("téléphone : les filtres passent à la ligne, aucun ne sort de l'écran", async () => {
    vi.doMock("@/app/super-admin/actions", () => ({}))
    const { CompaniesList } = await import("@/components/super-admin/companies-list")
    const react = await import("react")
    const server = await import("react-dom/server")
    const out = server.renderToStaticMarkup(react.createElement(CompaniesList, { companies: [], rootDomain: null, now: 0 }))
    const group = out.match(/<div class="([^"]*)" role="group" aria-label="Filtres">/)?.[1]
    expect(group).toContain("flex-wrap")
    expect(group).not.toContain("overflow-x-auto")
    expect(out).toContain("Lifetime")
  })
})

describe("L157 : libellés et logo", () => {
  // Contrôle sur le source : le menu fermé n'est pas rendu côté serveur.
  it("le menu propose « Désactiver l'entreprise »", () => {
    const menu = readFileSync("components/super-admin/company-row-actions.tsx", "utf8")
    expect(menu).toContain("Désactiver l&apos;entreprise")
    expect(menu).toContain("Désactiver cette entreprise ?")
  })
  it("la recherche reprend le texte de l'aperçu", () => {
    const list = readFileSync("components/super-admin/companies-list.tsx", "utf8")
    expect(list).toContain('placeholder="Rechercher une entreprise…"')
  })
  it("le logo est affiché entier, jamais rogné", () => {
    const home = readFileSync("components/booking-link/booking-link-home.tsx", "utf8")
    expect(home).toContain('src={logoSrc} alt="" className="size-full bg-background object-contain"')
  })
})

describe("L157 super-admin : pas de nouvelle action serveur", () => {
  it("la liste et les filtres n'importent aucune action ni requête", () => {
    const list = readFileSync("components/super-admin/companies-list.tsx", "utf8")
    const filters = readFileSync("lib/super-admin/company-filters.ts", "utf8")
    expect(list).not.toContain("app/super-admin/actions")
    expect(filters).not.toMatch(/from "@\/lib\/db|drizzle/)
  })
})
