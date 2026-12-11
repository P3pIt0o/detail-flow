import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND")
  },
}))
// Page de paiement : la page partagée (base, Stripe) est remplacée par un repère.
vi.mock("@/app/(site)/reservation/paiement/[bookingId]/page", () => ({ default: () => "PAGE-PAIEMENT" }))
vi.mock("@/lib/tenant", () => ({
  getCurrentTenant: async () => ({ id: 1, slug: "garage-demo", name: "Garage Démo", cgv: "CGV du garage" }),
}))
vi.mock("@/lib/public-contact", () => ({
  getPublicContact: async () => ({ name: "Garage Démo", address: null, phone: null, phoneRaw: null, email: null }),
}))

import { BookingLinkHome, type BookingLinkHomeProps } from "@/components/booking-link/booking-link-home"
import { BookingLinkService } from "@/components/booking-link/booking-link-service"
import { StepHeader } from "@/components/booking-v2/step-header"
import { StepContact } from "@/components/booking-v2/step-contact"
import { LEGAL_LINK_LABEL } from "@/components/booking-link/booking-link-legal"
import { DEFAULT_BOOKING_LINK_SETTINGS } from "@/lib/booking-link/settings"
import { buildLinkServiceCards, groupLinkServices, linkSocials } from "@/lib/booking-link/view"
import { TUNNEL_STEP_LABELS } from "@/lib/booking-link/tunnel"
import BookingLinkPaymentPage from "@/app/r/[slug]/paiement/[bookingId]/page"

const SLUG = "garage-demo"
const services = [
  { id: 1, categoryId: null, name: "Intérieur complet", slug: "int", description: "Aspiration et plastiques.", image: null, basePriceCents: 8000, durationMin: 90 },
  { id: 2, categoryId: null, name: "Extérieur", slug: "ext", description: null, image: null, basePriceCents: 5000, durationMin: 60 },
  { id: 3, categoryId: null, name: "Masquée", slug: "hid", description: null, image: null, basePriceCents: 1000, durationMin: 30 },
]
const vehicleTypes = [{ id: 10, name: "Citadine", slug: "cit", description: null, examples: null }]
const priceMap = { "1-10": { priceCents: 8000, durationMin: 90 }, "2-10": { priceCents: 5000, durationMin: 60 }, "3-10": { priceCents: 1000, durationMin: 30 } }
const settings = { ...DEFAULT_BOOKING_LINK_SETTINGS, serviceOrder: [2], hiddenServiceIds: [3], popularServiceIds: [1], headerText: "Suppléments poils d'animaux" }

function homeProps(embed: boolean): BookingLinkHomeProps {
  return {
    slug: SLUG,
    embed,
    name: "Garage Démo",
    logoSrc: "/api/company-logo?company=garage-demo",
    bannerSrc: "/api/booking-link-image?company=garage-demo&kind=banner",
    headerText: settings.headerText,
    city: "Annecy",
    placeLabel: "On se déplace",
    phone: { display: "06 00 00 00 00", raw: "0600000000" },
    socials: linkSocials({ instagram: "https://instagram.com/garage", facebook: "javascript:alert(1)" }),
    sections: groupLinkServices(buildLinkServiceCards(services, vehicleTypes, priceMap, settings), []),
  }
}

const anchors = (html: string) => [...html.matchAll(/<a\s[^>]*>/g)].map((m) => m[0])
const hrefOf = (a: string) => /href="([^"]*)"/.exec(a)?.[1] ?? ""

describe("L108 page du lien : tunnel fermé", () => {
  const html = renderToStaticMarkup(createElement(BookingLinkHome, homeProps(false)))

  it("aucune ancre vers le site : seulement le tunnel, le téléphone et les réseaux (nouvel onglet)", () => {
    const links = anchors(html)
    expect(links.length).toBeGreaterThan(0)
    for (const a of links) {
      const href = hrefOf(a).replaceAll("&amp;", "&")
      if (href.startsWith(`/r/${SLUG}?service=`) || href.startsWith("tel:")) continue
      expect(href, a).toMatch(/^https:\/\/instagram\.com\//)
      expect(a).toContain('target="_blank"')
      expect(a).toContain('rel="noopener noreferrer"')
    }
    expect(html).not.toMatch(/<a\s[^>]*href="\/(?!r\/)/)
    expect(html).not.toContain("?tenant=")
    expect(html).not.toContain("javascript:")
    expect(html).not.toMatch(/<nav[\s>]/)
  })

  it("personnalisation appliquée : texte, bannière, ordre, masquage, Populaire", () => {
    expect(html).toContain("Suppléments poils d&#x27;animaux")
    expect(html).toContain("kind=banner")
    expect(html).not.toContain("Masquée")
    expect(html.indexOf("Extérieur")).toBeLessThan(html.indexOf("Intérieur complet"))
    expect(html).toContain("Conseillé")
    expect(html).toContain("Choisissez votre prestation")
    expect(html).toContain("Réservation propulsée par DetailFlow")
  })

  it("réseaux désactivés : aucune sortie hors tunnel", () => {
    const off = renderToStaticMarkup(createElement(BookingLinkHome, { ...homeProps(false), socials: [], phone: null }))
    for (const a of anchors(off)) expect(hrefOf(a)).toMatch(new RegExp(`^/r/${SLUG}\\?service=`))
  })

  it("widget = même rendu (seuls les liens internes gardent embed=1)", () => {
    const embed = renderToStaticMarkup(createElement(BookingLinkHome, homeProps(true)))
    expect(embed).toContain(`/r/${SLUG}?service=2&amp;embed=1`)
    expect(embed.replaceAll("&amp;embed=1", "")).toBe(html)
  })

  it("aperçu de l'admin : aucun lien actif", () => {
    const preview = renderToStaticMarkup(createElement(BookingLinkHome, { ...homeProps(false), preview: true }))
    expect(anchors(preview)).toEqual([])
  })

  it("page d'une prestation : seul lien = retour à la liste du tunnel", () => {
    const card = buildLinkServiceCards(services, vehicleTypes, priceMap, settings)[1]
    const s = renderToStaticMarkup(
      createElement(BookingLinkService, { slug: SLUG, embed: true, name: "Garage Démo", logoSrc: null, service: card, placeLabel: "À votre adresse" }),
    )
    expect(anchors(s).map(hrefOf)).toEqual([`/r/${SLUG}?embed=1`])
    expect(s).toContain("Toutes les prestations")
    expect(s).toContain("Voir le détail")
    expect(s).toContain("À votre adresse")
  })
})

describe("L108 parcours en 3 étapes", () => {
  it("barre de progression nommée, dans l'ordre", () => {
    const h = renderToStaticMarkup(
      createElement(StepHeader, { step: 1, title: "Vos coordonnées", labels: TUNNEL_STEP_LABELS }),
    )
    const i1 = h.indexOf("1. Véhicule")
    const i2 = h.indexOf("2. Coordonnées")
    const i3 = h.indexOf("3. Date et heure")
    expect(i1).toBeGreaterThan(-1)
    expect(i1).toBeLessThan(i2)
    expect(i2).toBeLessThan(i3)
    expect(h).toContain('aria-current="step"')
    expect(h).toContain("Étape 2 sur 3")
  })

  const contactBase = {
    contact: { firstName: "", lastName: "", email: "", phone: "", notes: "" },
    onContact: () => {},
    serviceId: 1,
    vehicles: [],
    services,
    vehicleTypes,
    options: [],
    priceMap,
    date: null,
    startTime: null,
    address: "",
    travelFeeCents: 0,
    durationMin: 90,
    subtotalCents: 8000,
    totalCents: 8000,
    paymentPlan: "online_full" as const,
    depositType: "none",
    depositValue: 0,
    promo: { input: "", onInput: () => {}, applied: null, error: null, loading: false, onApply: () => {}, onClear: () => {} },
    remember: false,
    onRemember: () => {},
    error: null,
    legal: createElement("button", { type: "button" }, LEGAL_LINK_LABEL),
  }

  it("lien légal présent à l'étape de paiement (récapitulatif), absent des coordonnées", () => {
    const recap = renderToStaticMarkup(createElement(StepContact, { ...contactBase, part: "recap" }))
    expect(recap).toContain(LEGAL_LINK_LABEL)
    expect(recap).toContain("PAIEMENT")
    expect(recap).not.toContain('id="bv2-first"')
    const contact = renderToStaticMarkup(createElement(StepContact, { ...contactBase, part: "contact" }))
    expect(contact).toContain('id="bv2-first"')
    expect(contact).not.toContain("RÉCAPITULATIF")
    expect(contact).not.toContain(LEGAL_LINK_LABEL)
  })

  it("revue : la fenêtre légale n'affirme aucune règle juridique non vérifiée (renvoi aux CGV)", () => {
    const src = readFileSync("components/booking-link/booking-link-legal.tsx", "utf8")
    expect(src).not.toContain("un droit de rétractation peut s&apos;appliquer")
    expect(src).toContain("sont celles des conditions de vente de {companyName}")
  })

  it("le site standard garde ses 4 étapes (mode par défaut inchangé)", () => {
    const all = renderToStaticMarkup(createElement(StepContact, { ...contactBase, legal: undefined }))
    expect(all).toContain('id="bv2-first"')
    expect(all).toContain("RÉCAPITULATIF")
    const h = renderToStaticMarkup(createElement(StepHeader, { step: 0, badge: "ÉTAPE 1 SUR 4", title: "t", subtitle: "s" }))
    expect(h).toContain("Étape 1 sur 4")
    expect(h).not.toContain("1. Véhicule")
  })

  it("BookingV2 en tunnel : 3 étapes, brouillon par slug, paiement sous /r, confirmation sans lien vers le site", () => {
    const src = readFileSync("components/booking-v2/booking-v2.tsx", "utf8")
    expect(src).toContain("useBookingDraft(\n    tunnel ? tunnelDraftScope(tunnel.slug) : tenant,")
    expect(src).toContain("tunnelPayPath(tunnel.slug, res.payUrl, res.reference)")
    expect(src).toContain('<StepContact {...tunnelContactProps} part="contact" />')
    expect(src).toContain('<StepDateTime {...tunnelDateTimeProps} part="place" />')
    expect(src).toContain('<StepDateTime {...tunnelDateTimeProps} part="slots" reloadKey={slotsReload} />')
    expect(src).toContain('<StepContact {...tunnelContactProps} part="recap" legal={tunnel.legal} cgvAvailable={tunnel.hasCgv} />')
    const success = readFileSync("components/booking-v2/success-screen.tsx", "utf8")
    expect(success).toMatch(/\{!tunnel && \(\s*<Link\s+href=\{detailHref\}/)
  })
})

describe("L108 page de paiement du lien", () => {
  const props = (slug: string) => ({
    params: Promise.resolve({ slug, bookingId: "7" }),
    searchParams: Promise.resolve({ ref: "REF" }),
  })

  it("lien légal sous le paiement, sans le vide prévu pour le menu du site", async () => {
    const h = renderToStaticMarkup(await BookingLinkPaymentPage(props(SLUG)))
    expect(h.indexOf(LEGAL_LINK_LABEL)).toBeGreaterThan(h.indexOf("PAGE-PAIEMENT"))
    expect(h).toContain("[&amp;&gt;section]:pt-8")
    expect(h).toContain("[&amp;&gt;section]:min-h-0")
    expect(h).not.toMatch(/<a\s/)
  })

  it("autre slug que le tenant de la requête : 404, aucune information d'un autre tenant", async () => {
    await expect(BookingLinkPaymentPage(props("autre-garage"))).rejects.toThrow("NOT_FOUND")
  })
})

describe("L108 routes /r : tenant de la requête uniquement", () => {
  const layout = readFileSync("app/r/[slug]/layout.tsx", "utf8")
  const page = readFileSync("app/r/[slug]/page.tsx", "utf8")
  const retour = readFileSync("app/r/[slug]/paiement/[bookingId]/retour/page.tsx", "utf8")

  it("chemin ≠ tenant de la requête → 404 (autre slug sur le domaine d'un detailer)", () => {
    expect(layout).toContain('(await headers()).get("x-tenant-slug")?.trim() !== slug) notFound()')
    expect(layout).toContain("tenant.slug !== slug) notFound()")
    expect(page).toContain("tenant.slug !== slug) notFound()")
    expect(retour).toContain("tenant.slug !== slug) notFound()")
  })

  it("noindex", () => {
    expect(layout).toContain("robots: { index: false, follow: false }")
  })

  it("prestation d'un autre tenant refusée : seules les prestations du tenant (et affichées sur le lien) ouvrent le parcours", () => {
    expect(page).toContain("const selected = requested != null ? cards.find((c) => c.id === requested) : undefined")
    expect(page).toContain("services={linkServices}")
  })

  it("retour de paiement borné au tenant, sans lien vers le site", () => {
    expect(retour).toContain("getBookingPaymentReturnInfo(id, tenant.id)")
    expect(retour).not.toMatch(/withTenant\("\/"/)
    expect(retour).toContain("href={tunnelHref(slug)}")
  })

  it("Spirit ACS / Rozan : renvoyés vers leur page de réservation actuelle", () => {
    expect(page).toContain("usesLegacyBookingWizard(tenant.customSiteKey)")
    expect(page).toMatch(/redirect\(/)
  })
})
