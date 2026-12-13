import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, describe, expect, it, vi } from "vitest"

const holder = vi.hoisted(() => ({ db: null as unknown, dayCalls: [] as unknown[][] }))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({
  db: new Proxy({}, { get: (_t, p) => (holder.db as Record<string | symbol, unknown>)[p] }),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }))
vi.mock("@/lib/admin", () => ({ requireCompanyMember: async () => ({ tenant: { id: 1, timezone: "Europe/Paris", status: "ACTIVE" } }) }))
vi.mock("@/lib/booking/queries", () => ({
  BLOCKING_STATUSES: ["pending_deposit", "confirmed", "completed"],
  getSettings: async () => ({ maxVehiclesPerDay: 4, bufferMin: 0, slotIntervalMin: 60, minNoticeHours: 0 }),
  getBusinessHours: async () => [],
  getTimeOff: async () => [],
  getServices: async () => [],
  getOptions: async () => [],
  getVehicleTypes: async () => [],
  countVehiclesForDate: async () => 0,
}))
vi.mock("@/lib/calendar-sync/store", () => ({ getExternalBusyForDate: async () => ({ fullDay: false, ranges: [] }) }))
vi.mock("@/lib/admin/queries", () => ({
  getBookingsBetween: async (...args: unknown[]) => {
    holder.dayCalls.push(args)
    return [
      { date: "2099-01-05", startTime: "10:00", endTime: "11:30", customerName: "Paul D.", status: "confirmed" },
      { date: "2099-01-05", startTime: "14:00", endTime: "15:00", customerName: "Annulé", status: "cancelled" },
    ]
  },
}))

import { clientVehicleChoices, getPastItemRows, homeAddress, type PastItemRow } from "@/lib/admin/last-service"
import { freeSlotsAction } from "@/app/admin/(dashboard)/reservations/nouveau/actions"
import { BookingContactActions } from "@/components/admin/booking-contact-actions"
import { ClientProfileView } from "@/components/admin/client-profile-view"
import { NewBookingForm, matchClients, nextServiceId } from "@/components/admin/new-booking-form"
import type { ClientProfile } from "@/lib/admin/client-profile"
import { prepareAdminBooking, type AdminBookingDeps } from "@/lib/booking/admin-booking"

const render = (el: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, "&")

const row = (over: Partial<PastItemRow>): PastItemRow => ({
  bookingId: 1,
  date: "2026-11-01",
  status: "completed",
  customerEmail: "julie@x.fr",
  customerPhone: "06 11 22 33 44",
  serviceId: 5,
  serviceName: "Lavage complet",
  type: "SUV",
  brand: "Peugeot",
  model: "3008",
  plate: null,
  ...over,
})
const julie = { id: 7, email: "julie@x.fr", phone: "06 11 22 33 44" }
const choices = (rows: PastItemRow[], active = [5, 6]) => clientVehicleChoices([julie], rows, new Set(active))[7] ?? []

describe("L104 — véhicules du client et dernière prestation", () => {
  it("un véhicule par plaque ou marque + modèle, dernière prestation terminée", () => {
    const out = choices([
      row({ bookingId: 1, date: "2026-09-01", serviceId: 6, serviceName: "Ancien" }),
      row({ bookingId: 2, date: "2026-11-12", brand: "peugeot " }),
      row({ bookingId: 3, date: "2026-12-20", status: "confirmed", serviceId: 6, serviceName: "À venir" }),
      row({ bookingId: 4, date: "2026-10-01", brand: "Renault", model: "Clio", type: "Citadine" }),
    ])
    expect(out.map((v) => v.model)).toEqual(["3008", "Clio"])
    expect(out[0].last).toEqual({ serviceId: 5, serviceName: "Lavage complet", date: "2026-11-12" })
  })

  it("annulées ignorées ; prestation retirée du catalogue non proposée", () => {
    expect(choices([row({ status: "cancelled" })])).toEqual([])
    expect(choices([row({})], [6])[0].last).toBeNull()
  })

  it("même téléphone mais e-mail différent : pas rapproché", () => {
    expect(choices([row({ customerEmail: "autre@x.fr" })])).toEqual([])
    expect(choices([row({ customerEmail: "" })])).toHaveLength(1)
  })

  it("sans marque, modèle ni plaque : aucun véhicule proposé", () => {
    expect(choices([row({ brand: null, model: " " })])).toEqual([])
  })

  it("l'adresse de l'atelier n'est pas celle du client", () => {
    expect(homeAddress("1 rue Atelier", "1 rue Atelier")).toBeNull()
    expect(homeAddress("2 rue Client", "1 rue Atelier")).toBe("2 rue Client")
    expect(homeAddress(null, null)).toBeNull()
  })
})

describe("L104 — tenants", () => {
  beforeAll(async () => {
    const pg = new PGlite()
    await pg.exec(`
      CREATE TABLE bookings (id int PRIMARY KEY, "companyId" int, date date, status text, "customerEmail" text, "customerPhone" text);
      CREATE TABLE booking_items (id serial, "bookingId" int, "serviceId" int, "serviceName" text, "vehicleTypeName" text, "vehicleBrand" text, "vehicleModel" text, "vehiclePlate" text);
      INSERT INTO bookings VALUES (1, 1, '2026-11-01', 'completed', 'julie@x.fr', '1'), (2, 2, '2026-11-02', 'completed', 'julie@x.fr', '1'), (3, 1, '2026-11-03', 'cancelled', 'julie@x.fr', '1');
      INSERT INTO booking_items("bookingId", "serviceId", "serviceName", "vehicleTypeName", "vehicleBrand", "vehicleModel") VALUES
        (1, 5, 'Lavage', 'SUV', 'MarqueA', 'A'), (2, 5, 'Lavage', 'SUV', 'MarqueB', 'B'), (3, 5, 'Lavage', 'SUV', 'Annulee', 'C');
    `)
    holder.db = drizzle(pg)
  })

  it("chaque entreprise ne lit que ses réservations non annulées", async () => {
    expect((await getPastItemRows(1)).map((r) => r.brand)).toEqual(["MarqueA"])
    expect((await getPastItemRows(2)).map((r) => r.brand)).toEqual(["MarqueB"])
  })

  it("RDV du jour : entreprise de la session, annulés écartés", async () => {
    const day = await freeSlotsAction("2099-01-05")
    expect(holder.dayCalls).toEqual([["2099-01-05", "2099-01-05", 1]])
    expect(day?.booked).toEqual([{ startTime: "10:00", endTime: "11:30", customerName: "Paul D." }])
  })
})

describe("L104 — plaque du véhicule choisi", () => {
  const input = (plate?: unknown) => ({
    client: { id: 7 },
    vehicle: { vehicleTypeId: 3, brand: "Peugeot", model: "3008", plate },
    serviceId: 5,
    optionIds: [],
    date: "2099-01-05",
    startTime: "09:00",
    address: "12 rue des Lilas, Lyon",
  })
  const deps = {
    findClient: async () => ({ ...julie, name: "Julie Martin", address: null }),
    catalog: async () => ({ gabaritIds: [3], serviceIds: [5], optionIds: [] }),
    location: async () => ({ mobile: true, workshop: false, workshopAddress: null }),
    travel: async () => ({ ok: true, address: "12 rue des Lilas, Lyon", lat: null, lng: null, distanceKm: 0, billedDistanceKm: 0, feeCents: 0 }),
    quote: async () => ({ lines: [{ uid: "v1", serviceId: 5, serviceName: "Lavage", vehicleTypeId: 3, vehicleTypeName: "SUV", priceCents: 5000, durationMin: 60, options: [], lineTotalCents: 5000, lineDurationMin: 60 }], servicesCents: 5000, optionsCents: 0, travelFeeCents: 0, subtotalCents: 5000, eligibleSubtotalCents: 5000, discountCents: 0, promo: null, totalCents: 5000, depositCents: 0, totalDurationMin: 60 }),
    promotions: async () => ({ ok: true, promotions: [], equivalences: [] }),
    schedule: async () => ({ hours: [], timeOff: [], active: [], external: { fullDay: false, ranges: [] }, bookedCount: 0, bufferMin: 0, maxPerDay: 4 }),
  } as unknown as AdminBookingDeps
  const linePlate = async (plate?: unknown) => {
    const r = await prepareAdminBooking(deps, 1, input(plate))
    if (!r.ok) throw new Error(r.error)
    return r.draft.item.vehiclePlate
  }

  it("reprise dans la ligne du RDV, bornée à 20 caractères, absente si non fournie", async () => {
    expect(await linePlate(" AB-123-CD ")).toBe("AB-123-CD")
    expect(await linePlate("X".repeat(50))).toBe("X".repeat(20))
    for (const none of [undefined, "", 42]) expect(await linePlate(none)).toBeNull()
  })
})

describe("L104 — boutons de contact", () => {
  it("masqués sans donnée exploitable", () => {
    expect(render(createElement(BookingContactActions, { phone: "", address: "", email: null }))).toBe("")
    const html = render(createElement(BookingContactActions, { phone: "06 11 22 33 44", address: null }))
    expect(html).toContain('href="sms:+33611223344"')
    expect(html).not.toContain("Itinéraire")
    expect(html).not.toContain("WhatsApp")
  })
})

const profile = (over: Partial<ClientProfile> = {}): ClientProfile => ({
  companyId: 1,
  clientId: 7,
  anchorBookingId: null,
  name: "Julie Martin",
  email: null,
  phone: null,
  address: "12 rue des Lilas, 69000 Lyon",
  notes: null,
  customerType: null,
  hasManualRecord: true,
  source: "both",
  stats: { bookingsCount: 1, completedCount: 1, lastCompletedDay: null, daysSinceLastCompleted: null, reservedCents: 0, collectedNetCents: 0 },
  vehicles: [],
  invoices: [],
  photos: [],
  timeline: [
    { key: "bk-done-11", day: "2026-11-12", sortTs: 2, kind: "completed", label: "Prestation terminée", status: "completed", amountCents: null, vehicle: "Peugeot 3008", href: "/admin/reservations/11" },
  ],
  needsReview: false,
  ...over,
})
const view = (p: ClientProfile) => render(createElement(ClientProfileView, { profile: p, tenantParam: "a", tenantSlug: "a" }))

describe("L104 — fiche client", () => {
  it("« Dernière visite » avec « Voir », Itinéraire et « Prendre rendez-vous »", () => {
    const html = view(profile())
    expect(html).toContain("Dernière visite")
    expect(html).toContain("Peugeot 3008")
    expect(html).toContain("Itinéraire")
    expect(html).toContain('href="/admin/reservations/nouveau?client=7&tenant=a"')
  })
  it("sans visite terminée : pas d'encadré ; fiche virtuelle : ?booking=", () => {
    const html = view(profile({ clientId: null, anchorBookingId: 11, hasManualRecord: false, timeline: [] }))
    expect(html).not.toContain("Dernière visite")
    expect(html).toContain('href="/admin/reservations/nouveau?booking=11&tenant=a"')
  })
})

describe("L104 — Nouveau RDV", () => {
  it("recherche par nom, téléphone ou véhicule (marque, modèle, plaque)", () => {
    const clients = [
      { id: 7, name: "Julie Martin", phone: "06 11", email: null, address: null },
      { id: 8, name: "Marc Petit", phone: "07 22", email: null, address: null },
    ]
    const vehicles = { 8: [{ type: "SUV", brand: "Peugeot", model: "3008", plate: "AB-123-CD", last: null }] }
    for (const q of ["peugeot 30", "ab123cd", "AB-123", "marc", "0722"]) {
      expect(matchClients(clients, vehicles, q).map((c) => c.id)).toEqual([8])
    }
    expect(matchClients(clients, vehicles, "").map((c) => c.id)).toEqual([7, 8])
    expect(matchClients(clients, vehicles, "zzz")).toEqual([])
  })

  it("un véhicule cherché ne remonte pas les numéros ; 06… trouve +33 6…", () => {
    const clients = [
      { id: 1, name: "Sans rapport", phone: "06 30 20 80 00", email: null, address: null },
      { id: 2, name: "Lea", phone: "+33 6 12 34 56 78", email: null, address: null },
    ]
    const vehicles = { 2: [{ type: "SUV", brand: "Peugeot", model: "3008", plate: "", last: null }] }
    expect(matchClients(clients, vehicles, "Peugeot 30").map((c) => c.id)).toEqual([2])
    expect(matchClients(clients, vehicles, "06 12").map((c) => c.id)).toEqual([2])
  })

  it("la prestation proposée part avec son véhicule ; celle choisie à la main reste", () => {
    const car = (serviceId: number) => ({ type: "SUV", brand: "P", model: "1", plate: "", last: { serviceId, serviceName: "x", date: "2026-01-01" } })
    expect(nextServiceId(5, car(5), null)).toBeNull()
    expect(nextServiceId(5, car(5), car(6))).toBe(6)
    expect(nextServiceId(9, car(5), car(6))).toBe(9)
    expect(nextServiceId(9, null, car(6))).toBe(9)
    expect(nextServiceId(null, null, car(6))).toBe(6)
  })

  it("véhicule unique choisi d'office, avec la prestation de sa dernière visite", () => {
    const html = render(
      createElement(NewBookingForm, {
        clients: [{ id: 7, name: "Julie Martin", phone: "06", email: null, address: null }],
        vehicles: { 7: [{ type: "SUV", brand: "Peugeot", model: "3008", plate: "", last: { serviceId: 5, serviceName: "Lavage complet", date: "2026-11-12" } }] },
        gabarits: [{ id: 2, name: "Citadine" }, { id: 3, name: "SUV" }],
        services: [{ id: 5, name: "Lavage complet", durationMin: 60 }],
        options: [],
        location: { mobile: true, workshop: false, workshopAddress: null },
        defaultDate: "2099-01-05",
        defaultTime: "09:00",
        defaultClientId: 7,
      }),
    )
    expect(html).toContain('value="Peugeot"')
    expect(html).toContain('value="3008"')
    expect(html).toContain('<option value="3" selected="">SUV</option>')
    expect(html).toContain('<option value="5" selected="">Lavage complet</option>')
    expect(html).toContain("Dernière fois sur ce véhicule")
    expect(html).toContain("Autre véhicule")
  })
})
