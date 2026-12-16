import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("@/app/admin/(dashboard)/actions", () => ({ updateBookingStatus: vi.fn() }))
vi.mock("@/lib/invoice/actions", () => ({ createInvoiceFromBooking: vi.fn() }))
vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }))
vi.mock("@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions", () => ({
  saveVisitNoteAction: vi.fn(),
  recordVisitPhotoAction: vi.fn(),
  deleteVisitPhotoAction: vi.fn(),
  finishVisitAction: vi.fn(),
}))

import { TodayScreen } from "@/components/admin/today/today-screen"
import { DaySummary } from "@/components/admin/today/day-summary"
import { ToFinish } from "@/components/admin/today/to-finish"
import { ShareTour } from "@/components/admin/today/share-tour"
import { TourMap, TravelFees } from "@/components/admin/today/tour-map"
import { VisitFlow } from "@/components/admin/visit/visit-flow"
import { buildTodayModel, type TodayData } from "@/lib/admin/today"

const clean = (s: string) => s.replace(/&#x27;/g, "'").replace(/ | /g, " ")
const render = (el: Parameters<typeof renderToStaticMarkup>[0]) => clean(renderToStaticMarkup(el))
const src = (p: string) => readFileSync(p, "utf8")

const data = (over: Partial<TodayData> = {}): TodayData => ({
  today: "2026-11-29",
  settings: {
    businessName: "A",
    businessPhone: "1",
    businessAddress: "1",
    billingConfirmed: true,
    mobileEnabled: true,
    workshopEnabled: false,
    workshopAddress: "",
    workshopPostalCode: "",
    workshopCity: "",
    hasBaseLocation: true,
    vatEnabled: false,
  },
  serviceCount: 1,
  vehicleTypeCount: 1,
  openDayCount: 1,
  publishedPage: true,
  hasBooking: true,
  todayBookings: [
    {
      id: 5,
      customerName: "MARTIN Camille",
      customerPhone: "06",
      address: "1 rue, 31000 Toulouse",
      startTime: "14:00",
      status: "confirmed",
      totalCents: 21000,
      depositCents: 0,
      paidOnlineCents: 0,
      isDemo: false,
      locationType: null,
      items: [{ service: "Lavage complet", brand: null, model: null, type: "Berline" }],
    },
  ],
  nextBooking: null,
  lapsed: null,
  pendingDeposit: 0,
  requests: { newCount: 0, acceptedCount: 0, quoteSentCount: 0, firstActionId: null },
  unpaid: { count: 0, cents: 0, currencies: [], firstId: null },
  subscriptionRequests: 0,
  cancellationRequests: 0,
  leadsDue: 0,
  figures: null,
  ...over,
})
const ctx = { href: (p: string) => p, intent: null, customSiteKey: null, distributionMode: null, siteTextComplete: true, paymentsEnabled: false, shareUrl: "https://x.fr" }

describe("L105 — écran Aujourd'hui", () => {
  it("en-tête : « 210 € prévus aujourd'hui » ; bouton « Fin de visite » vers le nouvel écran", () => {
    const html = render(createElement(TodayScreen, { model: buildTodayModel(data(), ctx), firstName: "Alex", tenant: null, statsHref: "/s" }))
    expect(html).toContain("Bonjour Alex")
    expect(html).toContain("210,00 €")
    expect(html).toContain("prévus aujourd'hui")
    expect(html).toContain('href="/admin/reservations/5/fin-de-visite"')
    expect(html).toContain("Fin de visite")
  })

  it("chiffres de la journée sur une ligne ; route « environ » quand estimée", () => {
    const html = render(createElement(DaySummary, { vehicleCount: 2, dayTotalCents: 21000, route: { km: 18.4, minutes: 26, approximate: true } }))
    expect(html).toContain("2")
    expect(html).toContain("véhicules")
    expect(html).toContain("210 €")
    expect(html).toContain("environ 18 km · 26 min")
    const noRoute = render(createElement(DaySummary, { vehicleCount: 1, dayTotalCents: 9000, route: null }))
    expect(noRoute).toContain("véhicule")
    expect(noRoute).not.toContain("km")
  })

  it("visites à terminer : liste, « et N autres »", () => {
    const html = render(
      createElement(ToFinish, {
        data: { items: [{ id: 1, name: "Julien LEROY", vehicle: "SUV", date: "26 nov.", href: "/admin/reservations/1/fin-de-visite" }], more: 3 },
      }),
    )
    expect(html).toContain("Visites à terminer")
    expect(html).toContain("Terminez-les pour encaisser et noter le compte rendu.")
    expect(html).toContain("SUV")
    expect(html).toContain("26 nov.")
    expect(html).toContain("et 3 autres")
  })

  it("tournée : envoi à un proche, adresses complètes seulement sur demande", () => {
    const html = render(createElement(ShareTour, { text: "TEXTE-COURT", fullText: "TEXTE-COMPLET" }))
    expect(html).toContain("Envoyer ma tournée à un proche")
    expect(html).toContain("Ajouter les adresses complètes")
    expect(html).toContain("Heures, prénoms, véhicules et villes.")
  })

  it("carte : numéros, initiale ou photo, carte complète ; point de départ à renseigner", () => {
    const html = render(
      createElement(TourMap, {
        origin: null,
        stops: [
          { id: 1, n: 1, initial: "C", photoUrl: null, lat: 43.6, lng: 1.44, time: "09:00" },
          { id: 2, n: 2, initial: "M", photoUrl: "/api/admin/visit-photo/media?p=x", lat: 43.7, lng: 1.5, time: "11:00" },
        ],
        orderNote: "Ordre proposé : 2 puis 1. Vos horaires ne changent pas.",
        originHref: "/admin/parametres?tab=travel",
      }),
    )
    expect(html).toContain("Voir la carte complète")
    expect(html).toContain("Renseigner mon point de départ")
    expect(html).toContain("Vos horaires ne changent pas.")
    expect(html).not.toContain("Vos déplacements")
    const fees = render(createElement(TravelFees, { label: "0,50 € par km · 10 km offerts", href: "/admin/parametres?tab=travel" }))
    expect(fees).toContain("Vos déplacements")
    expect(fees).toContain("0,50 € par km · 10 km offerts")
    expect(fees).toContain("Modifier mes frais")
  })

  it("ordinateur : partage, visites à terminer et frais dans la colonne de droite ; téléphone : ordre de l'aperçu", () => {
    const d = data({ toFinish: { total: 1, items: [{ id: 9, date: "2026-11-26", customerName: "LEROY Julien", vehicle: "SUV" }] } })
    const html = render(
      createElement(TodayScreen, {
        model: buildTodayModel(d, ctx),
        firstName: "Alex",
        tenant: null,
        statsHref: "/s",
        tourMap: createElement("p", null, "CARTE"),
        tourShare: createElement("p", null, "PARTAGE"),
        tourFees: createElement("p", null, "FRAIS"),
      }),
    )
    // Deux colonnes : la carte reste à gauche (avant la semaine), le reste à droite (après).
    const at = (s: string) => html.indexOf(s)
    expect(at("CARTE")).toBeLessThan(at("Votre semaine"))
    expect(at("Votre semaine")).toBeLessThan(at("PARTAGE"))
    expect(at("PARTAGE")).toBeLessThan(at("Visites à terminer"))
    expect(at("Visites à terminer")).toBeLessThan(at("FRAIS"))
    expect(html).toContain("lg:grid-cols-[1.4fr_1fr]")
    // Téléphone : carte 3, partage 4, visites 5, frais 6, semaine 7.
    expect(html).toMatch(/max-lg:order-3[^>]*><p>CARTE/)
    expect(html).toMatch(/max-lg:order-4[^>]*><p>PARTAGE/)
    expect(html).toMatch(/max-lg:order-6[^>]*><p>FRAIS/)
  })

  it("ordre proposé : économie en km annoncée", async () => {
    const { planTour, tourStops } = await import("@/lib/admin/day-tour")
    const stops = tourStops([
      { id: 1, time: "09:00", customerName: "A", vehicle: null, address: null, lat: 43.9, lng: 1.44, atWorkshop: false },
      { id: 2, time: "10:00", customerName: "B", vehicle: null, address: null, lat: 43.61, lng: 1.44, atWorkshop: false },
      { id: 3, time: "11:00", customerName: "C", vehicle: null, address: null, lat: 43.95, lng: 1.44, atWorkshop: false },
    ])
    const plan = await planTour({ origin: { lat: 43.6, lng: 1.44 }, stops, fetchImpl: async () => new Response("{}", { status: 500 }) })
    expect(plan.differsFromSchedule).toBe(true)
    expect(plan.savedKm).toBeGreaterThan(0)
    expect(src("app/admin/(dashboard)/page.tsx")).toContain("km de moins)")
  })

  it("la page passe la tournée seulement pour les detailers qui se déplacent ; Spirit inchangé", () => {
    const page = src("app/admin/(dashboard)/page.tsx")
    expect(page).toContain("shouldShowTour(")
    expect(page).toContain("data.settings.mobileEnabled")
    expect(page.indexOf('company.customSiteKey === "spirit-acs"')).toBeLessThan(page.indexOf("loadTodayData("))
    expect(page).toContain("beforePhotosFor(companyId")
  })
})

describe("L105 — fin de visite", () => {
  const props = {
    bookingId: 5,
    companyId: 1,
    tenant: null,
    title: "Camille MARTIN · Berline · Lavage complet",
    status: "confirmed",
    backHref: "/admin/reservations/5",
    photos: [],
    note: "",
    reportReady: true,
    remainingCents: 12000,
    remainingKnown: true,
    paidInFull: false,
    message: "Bonjour Camille, …",
    sameServices: "Lavage complet",
  }

  it("photos, compte rendu, encaissement explicite, prochain rendez-vous", () => {
    const html = render(createElement(VisitFlow, props))
    expect(html).toContain("Fin de visite")
    expect(html).toContain("Avant")
    expect(html).toContain("Après")
    expect(html).toContain("Compte rendu")
    expect(html).toContain("Gardé sur ce téléphone si la connexion coupe.")
    expect(html).toContain("Reste à payer : 120,00 €")
    for (const m of ["Espèces", "Carte", "Virement", "Autre"]) expect(html).toContain(m)
    expect(html).toContain("L'émission attribue un numéro de facture définitif.")
    expect(html).toContain("Terminer et encaisser 120,00 €")
    expect(html).toContain("Terminer sans encaisser")
    expect(html).toContain("Même prestation que la dernière fois : Lavage complet")
    expect(html).toContain("Copier le message avec mon lien")
    expect(html).not.toMatch(/client reçoit le compte rendu|publier/i)
  })

  it("sans migration : photos et compte rendu indisponibles, terminer possible, encaisser depuis la facture", () => {
    const html = render(createElement(VisitFlow, { ...props, reportReady: false }))
    expect(html).toContain("Photos et compte rendu bientôt disponibles.")
    expect(html).toContain("Terminer la visite")
    expect(html).toContain("Encaissez depuis la facture de la réservation.")
    expect(html).not.toContain("Terminer et encaisser")
  })

  it("visite déjà terminée et soldée : plus de bouton d'encaissement", () => {
    const html = render(createElement(VisitFlow, { ...props, status: "completed", remainingCents: 0 }))
    expect(html).not.toContain("Terminer et encaisser")
    expect(html).toContain("Rien à encaisser")
  })

  it("sécurité : tenant du serveur, Blob privé, chemin vérifié, lecture réservée au tenant", () => {
    const page = src("app/admin/(dashboard)/reservations/[id]/fin-de-visite/page.tsx")
    expect(page).toContain("requireCompanyMember(ALL_ROLES)")
    expect(page).toMatch(/getBookingDetail\(numId, companyId\)/)
    const upload = src("app/api/admin/visit-photo/route.ts")
    expect(upload).toContain('access: "private"')
    expect(upload).toContain("parseVisitPhotoPath(companyId")
    expect(upload).toContain("eq(bookings.companyId, companyId)")
    const media = src("app/api/admin/visit-photo/media/route.ts")
    expect(media).toContain("hasVisitPhoto(")
    expect(media).toContain("private, no-store")
    const actions = src("app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions.ts")
    expect(actions).toContain("requireCompanyMember(ALL_ROLES)")
    expect(actions).not.toMatch(/companyId\s*:\s*input|formData\.get\("companyId"\)/)
  })

  it("suppression d'entreprise : les photos de visite partent avec", () => {
    expect(src("lib/company/provision.ts")).toContain("collectVisitPhotoPathnames(companyId)")
  })

  it("fiche réservation : lien « Fin de visite » et compte rendu interne", () => {
    const page = src("app/admin/(dashboard)/reservations/[id]/page.tsx")
    expect(page).toContain("/fin-de-visite")
    expect(page).toContain("getVisitReport(currentTenant.id, booking.id)")
  })
})
