/**
 * L108 — corrections des relectures (M1 à M5, S3, S4).
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

const st = vi.hoisted(() => ({
  tenant: null as null | { id: number; slug: string; onboardingIntent: string | null; customSiteKey: string | null; status: string },
  keys: [] as unknown[][],
}))

vi.mock("server-only", () => ({}))
// Habillage Cleanyzer : charge des polices Next, sans objet ici.
vi.mock("@/components/custom-sites/cleanyzer/site-base", () => ({ ClzHostShell: () => null }))
vi.mock("@/components/custom-sites/cleanyzer/booking-back-link", () => ({ ClzBookingBackLink: () => null }))
vi.mock("swr", () => ({
  default: (key: unknown) => {
    if (Array.isArray(key)) st.keys.push(key)
    return { data: undefined, isLoading: false }
  },
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND")
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`)
  },
}))
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-tenant-slug": st.tenant?.slug ?? "" }) }))
vi.mock("@/lib/tenant", () => ({
  resolvePublicRequestTenant: async () => st.tenant,
  resolveRequestTenant: async () => st.tenant,
  getCurrentTenant: async () => st.tenant,
}))
vi.mock("@/lib/company/publication", () => ({ getPublicationFlags: async () => ({ customSitePublished: false, bookingLinkEnabled: true }) }))
vi.mock("@/lib/licensing/enforce", () => ({ canUseFeature: async () => true }))
vi.mock("@/lib/booking/online-booking-access", () => ({ isOnlineBookingOpen: () => true }))
// La page n'atteint les données qu'APRÈS la redirection : « DONNEES » = pas de redirection.
vi.mock("@/lib/booking/queries", () => {
  const stop = async () => {
    throw new Error("DONNEES")
  }
  return { getServices: stop, getCategories: stop, getVehicleTypes: stop, getOptions: stop, getServicePrices: stop, getSettings: stop }
})
vi.mock("@/lib/payments/queries", () => ({ getCompanyPaymentConfig: async () => null }))
vi.mock("@/lib/booking/location", () => ({ getLocationConfig: async () => ({}) }))
vi.mock("@/lib/public-contact", () => ({ getPublicContact: async () => ({}) }))
vi.mock("@/lib/db", () => ({ db: {} }))
vi.mock("@/app/(site)/reservation/actions", () => ({}))

import ReservationPage from "@/app/(site)/reservation/page"
import { StepDateTime } from "@/components/booking-v2/step-datetime"
import { legacyReservationRedirect, tunnelOffersResume, tunnelResumeStep, tunnelStepHint, tunnelStepValid } from "@/lib/booking-link/tunnel"
import type { BookingDraft } from "@/lib/booking/draft"
import { newV2Vehicle, toVehicleSelections } from "@/lib/booking/v2"

const read = (p: string) => readFileSync(p, "utf8")

describe("M1 fenêtre légale : données personnelles", () => {
  const src = read("components/booking-link/booking-link-legal.tsx").replace(/\s+/g, " ")

  it("n'affirme plus que les données servent « uniquement » à la réservation", () => {
    expect(src).not.toContain("uniquement à traiter")
    expect(src).toContain(
      "Les informations saisies sont notamment utilisées pour traiter votre réservation auprès de {companyName} et pour son suivi (confirmation, rappel, demande d&apos;avis).",
    )
  })
})

describe("M2 reprise d'un brouillon : le lieu doit être revérifié", () => {
  it("au plus l'étape 2 tant que le lieu n'est pas vérifié", () => {
    expect(tunnelResumeStep(3, false)).toBe(2)
    expect(tunnelResumeStep(2, false)).toBe(2)
    expect(tunnelResumeStep(1, false)).toBe(1)
    expect(tunnelResumeStep(0, false)).toBe(1)
    expect(tunnelResumeStep(3, true)).toBe(3)
    expect(tunnelResumeStep(9, true)).toBe(3)
  })

  it("l'étape 3 n'est pas valide sans lieu vérifié, et le dit", () => {
    const base = { vehiclesComplete: true, contactValid: true, locationReady: false, hasSlot: true, canConfirm: true }
    expect(tunnelStepValid(base)[3]).toBe(false)
    const hint = tunnelStepHint({ contactValid: true, locationType: "client", locationReady: false, hasSlot: true, pricingIssue: false })
    expect(hint[3]).toBe("Vérifiez votre adresse d'intervention.")
  })

  it("BookingV2 : reprise plafonnée et ancienne vérification d'adresse oubliée", () => {
    const src = read("components/booking-v2/booking-v2.tsx")
    expect(src).toContain("setStep(tunnelResumeStep(restored.step, atWorkshop))")
    expect(src).toMatch(/if \(tunnel\) \{\s*setTravel\(null\)/)
  })
})

describe("M3 reprise proposée seulement pour la prestation de l'adresse", () => {
  const draft = (serviceId: number | null, extra: Partial<BookingDraft> = {}): BookingDraft => ({
    v: 1,
    step: 2,
    vehicles: toVehicleSelections([newV2Vehicle([])], serviceId),
    date: null,
    startTime: null,
    contact: { name: "A", email: "", phone: "", address: "", notes: "" },
    promoInput: "",
    savedAt: 0,
    ...extra,
  })

  it("même prestation : oui ; autre prestation ou inconnue : non", () => {
    expect(tunnelOffersResume(draft(4), 4)).toBe(true)
    expect(tunnelOffersResume(draft(4), 5)).toBe(false)
    expect(tunnelOffersResume(draft(null), 5)).toBe(false)
  })

  it("un paiement en attente ou payé n'est jamais proposé en reprise (double réservation)", () => {
    const pending = { pendingPayment: { reference: "R", payPath: "/r/a/paiement/1" } }
    expect(tunnelOffersResume(draft(4, pending), 5)).toBe(false)
    expect(tunnelOffersResume(draft(4, pending), 4)).toBe(false)
  })

  it("BookingV2 efface le brouillon à paiement en attente à l'ouverture du tunnel", () => {
    const src = read("components/booking-v2/booking-v2.tsx")
    expect(src).toContain("tunnel && restored?.pendingPayment")
  })

  it("BookingV2 n'applique la règle qu'en tunnel", () => {
    const src = read("components/booking-v2/booking-v2.tsx")
    expect(src).toContain("!tunnel || tunnelOffersResume(restored, initialServiceId)")
  })
})

describe("S3 créneau pris : message conservé, disponibilités rechargées", () => {
  const slotsKeys = (reloadKey?: number) => {
    st.keys = []
    renderToStaticMarkup(
      createElement(StepDateTime, {
        date: null,
        startTime: null,
        durationMin: 60,
        vehicleCount: 1,
        onSelectSlot: () => {},
        location: { mobile: false, workshop: true, workshopAddress: null },
        locationType: "workshop",
        onLocationType: () => {},
        address: "",
        onAddress: () => {},
        travel: null,
        onTravel: () => {},
        roundTrip: false,
        freeDistanceKm: 0,
        part: "slots",
        reloadKey,
      }),
    )
    return st.keys.find((k) => k[0] === "bv2-availability")
  }

  it("un rechargement demandé change la clé des disponibilités", () => {
    expect(slotsKeys(0)).toBeDefined()
    expect(slotsKeys(1)).not.toEqual(slotsKeys(0))
  })

  it("BookingV2 recharge puis repose l'erreur après le changement d'étape (qui l'efface)", () => {
    const src = read("components/booking-v2/booking-v2.tsx")
    expect(src).toMatch(/setSlotsReload\(\(n\) => n \+ 1\)/)
    expect(src).toMatch(/if \(retry != null\) goTo\(retry\)\s*(\/\/[^\n]*\s*)?setError\(res\.error\)/)
    expect(src).toContain('<StepDateTime {...tunnelDateTimeProps} part="slots" reloadKey={slotsReload} />')
  })
})

describe("S4 widget : la hauteur peut redescendre", () => {
  it("pas de hauteur minimale d'écran dans l'iframe", () => {
    expect(read("app/r/[slug]/layout.tsx")).toContain("min-h-dvh [html.df-embed_&]:min-h-0")
  })
})

describe("M5 redirection de l'ancienne page vers /r", () => {
  const base = { slug: "garage-a", onboardingIntent: "booking_only", customSiteKey: null, searchParams: {} }

  it("réservation seule : redirigée, paramètres de prestation et de suivi conservés", () => {
    expect(legacyReservationRedirect(base)).toBe("/r/garage-a")
    expect(
      legacyReservationRedirect({
        ...base,
        searchParams: { service: "4", utm_source: "ig", gclid: "abc", fbclid: "f", tenant: "garage-b", autre: "x" },
      }),
    ).toBe("/r/garage-a?service=4&utm_source=ig&gclid=abc&fbclid=f")
  })

  it.each([
    ["entreprise avec un site", { onboardingIntent: "public_page" }],
    ["intention inconnue", { onboardingIntent: null }],
    ["site sur mesure", { customSiteKey: "spirit-acs" }],
    ["widget", { searchParams: { embed: "1" } }],
    ["view=both", { searchParams: { view: "both" } }],
  ])("pas de redirection : %s", (_n, over) => {
    expect(legacyReservationRedirect({ ...base, ...over })).toBeNull()
  })

  describe("page /reservation", () => {
    const open = (searchParams: Record<string, string> = {}) => ReservationPage({ searchParams: Promise.resolve(searchParams) })
    beforeEach(() => {
      st.tenant = { id: 1, slug: "garage-a", onboardingIntent: "booking_only", customSiteKey: null, status: "ACTIVE" }
    })

    it("cible construite avec le slug du tenant résolu côté serveur (jamais ?tenant= du navigateur)", async () => {
      await expect(open({ tenant: "garage-b" })).rejects.toThrow(/^REDIRECT \/r\/garage-a$/)
      st.tenant = { id: 2, slug: "garage-b", onboardingIntent: "booking_only", customSiteKey: null, status: "ACTIVE" }
      await expect(open({ service: "7" })).rejects.toThrow(/^REDIRECT \/r\/garage-b\?service=7$/)
    })

    it("entreprise avec un site ou widget : la page reste servie", async () => {
      await expect(open({ embed: "1" })).rejects.toThrow("DONNEES")
      st.tenant!.onboardingIntent = "public_page"
      await expect(open()).rejects.toThrow("DONNEES")
    })
  })
})
