import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }))
vi.mock("@/app/admin/(dashboard)/reservations/[id]/fin-de-visite/actions", () => ({
  saveVisitNoteAction: vi.fn(),
  recordVisitPhotoAction: vi.fn(),
  deleteVisitPhotoAction: vi.fn(),
  finishVisitAction: vi.fn(),
  setVisitShareAction: vi.fn(),
}))

import { dedupeVehicles, type KnownVehicle } from "@/lib/admin/client-crm"
import type { ClientProfile } from "@/lib/admin/client-profile"
import { ClientProfileView } from "@/components/admin/client-profile-view"
import { VisitFlow } from "@/components/admin/visit/visit-flow"
import { swipeStep } from "@/lib/visits/rules"
import { formatDateShort } from "@/lib/format"
import { reviewRequestEmail, statusCompletedEmail, type BookingEmailData } from "@/lib/email/templates"

const render = (el: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, "&")

const car = (over: Partial<KnownVehicle>): KnownVehicle => ({ type: "SUV", brand: null, model: null, plate: null, lastDate: null, ...over })

describe("L160 — véhicules regroupés", () => {
  it("casse et espaces ignorés", () => {
    const out = dedupeVehicles([
      car({ brand: "Range rover", model: "SV", lastDate: "2026-09-03" }),
      car({ brand: "Range  Rover ", model: "sv", lastDate: "2026-11-12" }),
    ])
    expect(out).toHaveLength(1)
    expect(out[0].lastDate).toBe("2026-11-12")
  })
  it("immatriculation prioritaire : deux plaques = deux véhicules, même plaque = un seul", () => {
    expect(dedupeVehicles([car({ brand: "VW", plate: "AB-123-CD" }), car({ brand: "VW", plate: "EF-456-GH" })])).toHaveLength(2)
    expect(dedupeVehicles([car({ brand: "VW", plate: "AB-123-CD" }), car({ brand: "Volkswagen", plate: "ab123cd" })])).toHaveLength(1)
  })
})

const photo = { kind: "before" as const, pathname: "visit-photos/company-1/booking-11/before-x.jpg" }

const profile = (over: Partial<ClientProfile> = {}): ClientProfile => ({
  companyId: 1,
  clientId: null,
  anchorBookingId: 11,
  name: "Client Test",
  email: null,
  phone: null,
  address: null,
  notes: null,
  customerType: null,
  hasManualRecord: false,
  source: "booking",
  stats: { bookingsCount: 1, completedCount: 1, lastCompletedDay: null, daysSinceLastCompleted: null, reservedCents: 0, collectedNetCents: 0 },
  vehicles: [
    {
      ...car({ brand: "Range Rover", model: "SV", lastDate: "2026-11-12" }),
      visits: [
        { bookingId: 11, day: "2026-11-12", note: "Rayure jante avant gauche", photos: [photo] },
        { bookingId: 9, day: "2026-09-03", note: "", photos: [] },
      ],
    },
  ],
  invoices: [],
  photos: [],
  timeline: [
    { key: "bk-done-11", day: "2026-11-12", sortTs: 1, kind: "completed", label: "Prestation terminée", status: "completed", amountCents: null, vehicle: null, href: "/admin/reservations/11", photos: [photo] },
  ],
  needsReview: false,
  ...over,
})

const view = (p: ClientProfile) => render(createElement(ClientProfileView, { profile: p, tenantParam: null, tenantSlug: "atelier-a" }))

describe("L160 — fiche client", () => {
  const html = view(profile())
  it("vignettes servies par la route admin avec le tenant, jamais d'URL Blob", () => {
    expect(html).toContain(`/api/admin/visit-photo/media?p=${encodeURIComponent(photo.pathname)}&tenant=atelier-a`)
    expect(html).not.toContain("blob.vercel-storage.com")
  })
  it("vignettes dans l'encadré de la ligne « Prestation terminée », hors du lien", () => {
    expect(html).toMatch(/<li class="rounded-lg border [^"]*"><a [^>]*>(?:(?!<\/a>).)*Prestation terminée(?:(?!<\/a>).)*<\/a><div class="px-3 pb-3">/)
  })
  it("historique du véhicule : compte rendu à côté, plus récente en premier", () => {
    expect(html).toContain("Rayure jante avant gauche")
    const details = html.slice(html.indexOf("<details"))
    expect(details.indexOf(formatDateShort("2026-11-12"))).toBeGreaterThan(-1)
    expect(details.indexOf(formatDateShort("2026-09-03"))).toBeGreaterThan(details.indexOf(formatDateShort("2026-11-12")))
  })
  it("une seule section Factures & avoirs", () => {
    expect(html.match(/Factures & avoirs/g)).toHaveLength(1)
  })
  it("pas de bloc « Photos jointes » sans photo de demande", () => {
    expect(html).not.toContain("Photos jointes")
    expect(view(profile({ photos: [{ id: 1, name: "a.jpg", size: 10, contentType: "image/jpeg" }] }))).toContain("Photos jointes (1)")
  })
})

describe("L160 — galerie", () => {
  it("glissement : vers la gauche = suivante, vers la droite = précédente, petit geste ignoré", () => {
    expect(swipeStep(-80)).toBe(1)
    expect(swipeStep(80)).toBe(-1)
    expect(swipeStep(10)).toBe(0)
  })
})

describe("L160 — fin de visite", () => {
  const flow = (over: Record<string, unknown>) =>
    render(
      createElement(VisitFlow, {
        bookingId: 11, companyId: 1, tenant: null, title: "T", status: "confirmed", backHref: "/x", photos: [], note: "",
        reportReady: true, remainingCents: 0, remainingKnown: true, paidInFull: false, message: "m", sameServices: "",
        shareReady: true, sendPhotos: false, ...over,
      }),
    )
  it("interrupteur désactivé par défaut et texte mis à jour", () => {
    const html = flow({})
    expect(html).toContain("Envoyer l'avant / après au client")
    expect(html).toContain('aria-checked="false"')
    expect(html).toContain("Envoyées au client seulement si vous activez l'envoi")
    expect(html).not.toContain("jamais envoyées au client")
  })
  it("sans la migration : pas d'interrupteur, photos annoncées internes", () => {
    const html = flow({ shareReady: false })
    expect(html).not.toContain("Envoyer l'avant / après au client")
    expect(html).toContain("jamais envoyées au client")
  })
})

const booking: BookingEmailData = {
  reference: "R1", customerName: "Client", customerPhone: "06", date: "2026-11-12", startTime: "09:00", endTime: "10:00",
  totalDurationMin: 60, address: null, atWorkshop: true, items: [], servicesCents: 0, travelFeeCents: 0, totalCents: 0,
  depositCents: 0, businessName: "Atelier Exemple",
} as unknown as BookingEmailData

describe("L160 — e-mails", () => {
  const url = "https://detailflow.fr/photos-visite?t=abc&tenant=a"
  const review = (b: BookingEmailData) => reviewRequestEmail(b, { reviewUrl: "https://g.page/x", optOutUrl: "https://detailflow.fr/o" }).html
  it("sans lien : aucune mention de photos", () => {
    expect(statusCompletedEmail(booking).html).not.toContain("photos-visite")
    expect(statusCompletedEmail(booking).html).not.toContain("Voir les photos")
    expect(review(booking)).not.toContain("photos-visite")
  })
  it("avec lien : présent dans les deux e-mails, durée annoncée", () => {
    for (const html of [statusCompletedEmail({ ...booking, photosUrl: url }).html, review({ ...booking, photosUrl: url })]) {
      expect(html).toContain("photos-visite?t=abc")
      expect(html).toContain("30 jours")
    }
  })
})
