import { describe, expect, it, vi } from "vitest"
import {
  capToBalance,
  cleanNote,
  draftKey,
  isPaymentMethod,
  isVisitPhotoKind,
  MAX_NOTE_LENGTH,
  nextVisitMessage,
  parseVisitPhotoPath,
  readDraft,
  visitPhotoPrefix,
  writeDraft,
  DRAFT_TTL_MS,
} from "@/lib/visits/rules"
import {
  fetchOsrm,
  planTour,
  postalCity,
  shareText,
  shouldShowTour,
  tourStops,
  travelFeesLabel,
  type TourBooking,
} from "@/lib/admin/day-tour"
import { buildTodayModel, type TodayBooking, type TodayData, type TodayContext } from "@/lib/admin/today"

vi.mock("server-only", () => ({}))

/** L105 — règles pures : chemins photo, brouillon, encaissement, tournée, partage, montant du jour. */

describe("chemins des photos de visite", () => {
  it("préfixe propre à l'entreprise ET à la réservation", () => {
    expect(visitPhotoPrefix(7, 42)).toBe("visit-photos/company-7/booking-42/")
    expect(parseVisitPhotoPath(7, "visit-photos/company-7/booking-42/before-abc.jpg")).toEqual({ bookingId: 42 })
  })
  it("le tenant B ne peut pas viser un chemin de A ; chemins piégés refusés", () => {
    expect(parseVisitPhotoPath(8, "visit-photos/company-7/booking-42/before.jpg")).toBeNull()
    expect(parseVisitPhotoPath(7, "visit-photos/company-7/booking-42/../../company-8/x.jpg")).toBeNull()
    expect(parseVisitPhotoPath(7, "visit-photos/company-70/booking-42/x.jpg")).toBeNull()
    expect(parseVisitPhotoPath(7, "visit-photos/company-7/booking-abc/x.jpg")).toBeNull()
    expect(parseVisitPhotoPath(7, "visit-photos/company-7/booking-42/")).toBeNull()
    expect(parseVisitPhotoPath(7, "flow-social/company-7-x.jpg")).toBeNull()
    expect(parseVisitPhotoPath(7, null)).toBeNull()
  })
  it("seulement avant / après", () => {
    expect(isVisitPhotoKind("before")).toBe(true)
    expect(isVisitPhotoKind("after")).toBe(true)
    expect(isVisitPhotoKind("other")).toBe(false)
  })
})

describe("compte rendu et brouillon", () => {
  it("note nettoyée et bornée", () => {
    expect(cleanNote("  RAS  ")).toBe("RAS")
    expect(cleanNote(42)).toBe("")
    expect(cleanNote("x".repeat(MAX_NOTE_LENGTH + 50))).toHaveLength(MAX_NOTE_LENGTH)
  })
  it("clé par entreprise + réservation ; gardé 7 jours puis oublié", () => {
    expect(draftKey(1, 2)).not.toBe(draftKey(2, 2))
    expect(draftKey(1, 2)).not.toBe(draftKey(1, 3))
    const now = new Date("2026-11-29T10:00:00Z")
    const raw = writeDraft("Jantes très sales", now)
    expect(readDraft(raw, now)).toBe("Jantes très sales")
    expect(readDraft(raw, new Date(now.getTime() + DRAFT_TTL_MS - 1000))).toBe("Jantes très sales")
    expect(readDraft(raw, new Date(now.getTime() + DRAFT_TTL_MS + 1000))).toBeNull()
    expect(readDraft("pas du json", now)).toBeNull()
    expect(readDraft(null, now)).toBeNull()
  })
})

describe("encaissement", () => {
  it("montant limité au solde, centimes entiers, jamais négatif", () => {
    expect(capToBalance(12000, 9000)).toBe(9000)
    expect(capToBalance(5000, 9000)).toBe(5000)
    expect(capToBalance(5000.6, 9000)).toBe(5001)
    expect(capToBalance(-10, 9000)).toBe(0)
    expect(capToBalance(5000, 0)).toBe(0)
    expect(capToBalance(Number.NaN, 9000)).toBe(0)
  })
  it("moyens de paiement existants seulement", () => {
    for (const m of ["cash", "card", "transfer", "other"]) expect(isPaymentMethod(m)).toBe(true)
    expect(isPaymentMethod("stripe")).toBe(false)
  })
})

describe("prochain rendez-vous : message prêt à copier", () => {
  it("prestation et lien de réservation, sans prix", () => {
    const msg = nextVisitMessage({
      firstName: "Camille",
      services: ["Lavage complet"],
      bookingUrl: "https://alex.detailflow.fr/reserver",
      businessName: "Alex Detailing",
    })
    expect(msg).toContain("Camille")
    expect(msg).toContain("Lavage complet")
    expect(msg).toContain("https://alex.detailflow.fr/reserver")
    expect(msg).not.toMatch(/€/)
  })
  it("sans prénom ni prestation : reste poli et utile", () => {
    const msg = nextVisitMessage({ firstName: null, services: [], bookingUrl: "https://x.fr/r", businessName: null })
    expect(msg).toMatch(/^Bonjour,/)
    expect(msg).toContain("https://x.fr/r")
  })
})

const tb = (over: Partial<TourBooking> = {}): TourBooking => ({
  id: 1,
  time: "09:00",
  customerName: "DUPONT Marie",
  customerPhone: "0612345678",
  vehicle: "Peugeot 308",
  address: "12 rue des Lilas, 31000 Toulouse",
  lat: 43.6,
  lng: 1.44,
  atWorkshop: false,
  ...over,
})

describe("tournée", () => {
  it("atelier seul : jamais de tournée ; domicile sans position : rien", () => {
    expect(shouldShowTour(false, tourStops([tb()]))).toBe(false)
    expect(shouldShowTour(true, tourStops([tb({ atWorkshop: true })]))).toBe(false)
    expect(shouldShowTour(true, tourStops([tb({ lat: null, lng: null })]))).toBe(false)
    expect(shouldShowTour(true, tourStops([tb()]))).toBe(true)
  })

  it("repli sans OSRM : ordre local, estimation « environ », aucun horaire modifié", async () => {
    const stops = tourStops([
      tb({ id: 1, time: "09:00", lat: 43.7, lng: 1.5 }),
      tb({ id: 2, time: "11:00", lat: 43.61, lng: 1.45 }),
    ])
    const failing = vi.fn(async () => {
      throw new Error("réseau")
    })
    const r = await planTour({ origin: { lat: 43.6, lng: 1.44 }, stops, fetchImpl: failing })
    expect(failing).toHaveBeenCalledTimes(1)
    expect(r.approximate).toBe(true)
    expect(r.orderIds.sort()).toEqual([1, 2])
    expect(r.km).toBeGreaterThan(0)
    expect(r.minutes).toBeGreaterThan(0)
    expect(stops.map((s) => s.time)).toEqual(["09:00", "11:00"])
  })

  it("OSRM répond : km et minutes de la route, pas « environ »", async () => {
    const stops = tourStops([tb({ id: 1 }), tb({ id: 2, time: "11:00", lat: 43.65, lng: 1.4 })])
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toMatch(/^https:\/\/router\.project-osrm\.org\/route\/v1\/driving\//)
      return new Response(JSON.stringify({ code: "Ok", routes: [{ distance: 18_400, duration: 1_560 }] }))
    })
    const r = await planTour({ origin: { lat: 43.6, lng: 1.44 }, stops, fetchImpl })
    expect(r).toMatchObject({ km: 18.4, minutes: 26, approximate: false })
  })

  it("OSRM : réponse invalide ou trop lente → null", async () => {
    const pts = [
      { lat: 43.6, lng: 1.44 },
      { lat: 43.7, lng: 1.5 },
    ]
    expect(await fetchOsrm({ points: pts, fetchImpl: async () => new Response("{}", { status: 500 }) })).toBeNull()
    expect(await fetchOsrm({ points: pts, fetchImpl: async () => new Response(JSON.stringify({ code: "NoRoute" })) })).toBeNull()
    const slow = (_u: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("abort"))))
    expect(await fetchOsrm({ points: pts, fetchImpl: slow, timeoutMs: 20 })).toBeNull()
    expect(await fetchOsrm({ points: [pts[0]], fetchImpl: async () => new Response("{}") })).toBeNull()
  })

  it("texte partagé : heures, prénom, véhicule, code postal et ville ; jamais téléphone, nom, prix", () => {
    const stops = [tb(), tb({ id: 2, time: "14:00", customerName: "Paul MARTIN", vehicle: "SUV", address: "3 rue B, 31500 Toulouse" })]
    const t = shareText({ dateLabel: "Dimanche 29 novembre", stops, withAddresses: false })
    expect(t).toContain("09:00")
    expect(t).toContain("Marie")
    expect(t).toContain("Peugeot 308")
    expect(t).toContain("31000 Toulouse")
    expect(t).toContain("Paul")
    expect(t).not.toMatch(/DUPONT|MARTIN|0612345678|€|rue des Lilas|3 rue B/)
    const full = shareText({ dateLabel: "Dimanche 29 novembre", stops, withAddresses: true })
    expect(full).toContain("12 rue des Lilas, 31000 Toulouse")
    expect(full).not.toMatch(/DUPONT|0612345678|€/)
  })

  it("code postal et ville extraits de l'adresse", () => {
    expect(postalCity("12 rue des Lilas, 31000 Toulouse")).toBe("31000 Toulouse")
    expect(postalCity("12 rue des Lilas 31000 Toulouse, France")).toBe("31000 Toulouse")
    expect(postalCity("adresse sans code")).toBeNull()
    expect(postalCity(null)).toBeNull()
  })

  it("frais de déplacement : valeurs des réglages, rien à inventer", () => {
    expect(travelFeesLabel({ pricePerKmCents: 50, freeDistanceKm: 10 })).toBe("0,50 € par km · 10 km offerts")
    expect(travelFeesLabel({ pricePerKmCents: 0, freeDistanceKm: 0 })).toBe("Déplacement offert")
    expect(travelFeesLabel({ pricePerKmCents: 120, freeDistanceKm: 0 })).toBe("1,20 € par km")
  })
})

const settings: TodayData["settings"] = {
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
}
const booking = (over: Partial<TodayBooking> = {}): TodayBooking => ({
  id: 1,
  customerName: "DUPONT Marie",
  customerPhone: "06",
  address: "12 rue",
  startTime: "09:00",
  status: "confirmed",
  totalCents: 9000,
  depositCents: 0,
  paidOnlineCents: 0,
  isDemo: false,
  locationType: null,
  items: [{ service: "Lavage", brand: "Peugeot", model: "308", type: null }],
  ...over,
})
const data = (over: Partial<TodayData> = {}): TodayData => ({
  today: "2026-11-29",
  settings,
  serviceCount: 1,
  vehicleTypeCount: 1,
  openDayCount: 1,
  publishedPage: true,
  hasBooking: true,
  todayBookings: [],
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
const ctx: TodayContext = {
  href: (p) => p,
  intent: null,
  customSiteKey: null,
  distributionMode: null,
  siteTextComplete: true,
  paymentsEnabled: false,
  shareUrl: "https://x.fr",
}

describe("journée", () => {
  it("montant prévu = somme des rendez-vous du jour (terminés compris) ; véhicules comptés", () => {
    const m = buildTodayModel(
      data({
        todayBookings: [
          booking({ id: 1, totalCents: 9000 }),
          booking({ id: 2, status: "completed", totalCents: 12000, items: [
            { service: "A", brand: null, model: null, type: "SUV" },
            { service: "B", brand: null, model: null, type: "Citadine" },
          ] }),
        ],
      }),
      ctx,
    )
    expect(m.dayTotalCents).toBe(21000)
    expect(m.vehicleCount).toBe(3)
  })

  it("rendez-vous de démonstration : ni dans le montant ni dans les véhicules", () => {
    const m = buildTodayModel(data({ todayBookings: [booking({ id: 1, totalCents: 9000 }), booking({ id: 2, isDemo: true, totalCents: 50000 })] }), ctx)
    expect(m.dayTotalCents).toBe(9000)
    expect(m.vehicleCount).toBe(1)
    expect(buildTodayModel(data({ todayBookings: [booking({ isDemo: true })] }), ctx).dayTotalCents).toBeNull()
  })

  it("aucun rendez-vous : pas de montant du jour", () => {
    expect(buildTodayModel(data(), ctx).dayTotalCents).toBeNull()
  })

  it("visites à terminer : 5 affichées puis « et N autres », lien vers la fin de visite", () => {
    const items = Array.from({ length: 5 }, (_, i) => ({
      id: 100 + i,
      date: `2026-11-2${i}`,
      customerName: "MARTIN Paul",
      vehicle: "SUV",
    }))
    const m = buildTodayModel(data({ toFinish: { total: 8, items } }), ctx)
    expect(m.toFinish?.items).toHaveLength(5)
    expect(m.toFinish?.more).toBe(3)
    expect(m.toFinish?.items[0]).toMatchObject({ name: "Paul MARTIN", vehicle: "SUV", href: "/admin/reservations/100/fin-de-visite" })
    expect(m.toFinish?.items[0].date).toBe("20 nov.")
    expect(buildTodayModel(data({ toFinish: { total: 0, items: [] } }), ctx).toFinish).toBeNull()
    expect(buildTodayModel(data(), ctx).toFinish).toBeNull()
  })

  it("rendez-vous confirmé du jour : bouton « Fin de visite » vers le nouvel écran", () => {
    const m = buildTodayModel(data({ todayBookings: [booking({ id: 5 })] }), ctx)
    expect(m.day?.next?.finishHref).toBe("/admin/reservations/5/fin-de-visite")
    const demo = buildTodayModel(data({ todayBookings: [booking({ id: 6, isDemo: true })] }), ctx)
    expect(demo.day?.next?.finishHref).toBeNull()
  })
})
