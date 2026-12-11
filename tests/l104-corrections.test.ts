import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import { createAdminBooking, prepareAdminBooking, scheduleWarnings, type AdminBookingDeps } from "@/lib/booking/admin-booking"
import { bookingOnlyClients, pickVisitPhotos } from "@/lib/admin/last-service"

const read = (p: string) => readFileSync(p, "utf8")
const line = { vehicleTypeId: 3, serviceId: 10, optionIds: [], brand: "Audi", model: "A3" }
const base = { client: { id: 7 }, lines: [line], date: "2026-12-14", startTime: "10:00", address: "12 rue des Lilas, 01630 Challex" }
const ctx = {
  hours: [{ dayOfWeek: 1, isOpen: true, openTime: "08:00", closeTime: "18:00" }],
  timeOff: [], active: [], bookedCount: 0, bufferMin: 0, maxPerDay: 4,
}

function makeDeps(over: Partial<AdminBookingDeps> = {}) {
  const saved: Record<string, unknown>[] = []
  const deps: AdminBookingDeps = {
    findClient: async () => ({ id: 7, name: "Marc", phone: "0612345678", email: "m@x.fr", address: null }),
    findBookingClient: async (cid, id) => (cid === 1 && id === 55 ? { name: "Léa", phone: "0699999999", email: "lea@x.fr", address: null } : null),
    findDuplicateClient: async () => null,
    canAddClient: vi.fn(async () => false),
    listGabarits: async () => [{ id: 3, name: "Citadine" }],
    location: async () => ({ mobile: true, workshop: true, workshopAddress: "1 rue de l'Atelier, 01630 Challex" }),
    travel: async (_c, address) => ({ ok: true, address, lat: null, lng: null, distanceKm: 5, billedDistanceKm: 5, feeCents: 500 }),
    quote: async (_c, sel) =>
      ({
        lines: sel.map((s) => ({
          uid: s.uid, serviceId: s.serviceId, serviceName: "Lavage", vehicleTypeId: s.vehicleTypeId, vehicleTypeName: "Citadine",
          priceCents: 8000, durationMin: 60, options: [], lineTotalCents: 8000, lineDurationMin: 60,
        })),
        servicesCents: 8000, optionsCents: 0, subtotalCents: 8000, totalDurationMin: 60,
      }) as never,
    schedule: async () => ctx,
    save: async (_c, d) => {
      saved.push(d as unknown as Record<string, unknown>)
      return { id: 99, reference: "DF-20261214-1234" }
    },
    sendConfirmation: async () => {},
    ...over,
  }
  return { deps, saved }
}

describe("atelier + déplacement : le pro choisit le lieu", () => {
  it("à l'atelier : aucune adresse exigée, aucun frais", async () => {
    const { deps, saved } = makeDeps()
    const r = await createAdminBooking(deps, 1, { ...base, address: "", locationType: "workshop", expectedTotalCents: 8000 })
    expect(r.ok).toBe(true)
    expect(saved[0]).toMatchObject({ atWorkshop: true, travelFeeCents: 0, totalCents: 8000 })
  })
  it("chez le client : frais de déplacement", async () => {
    const { deps, saved } = makeDeps()
    await createAdminBooking(deps, 1, { ...base, locationType: "client", expectedTotalCents: 8500 })
    expect(saved[0]).toMatchObject({ atWorkshop: false, travelFeeCents: 500 })
  })
})

describe("client connu seulement par ses réservations", () => {
  it("RDV créé sans nouvelle fiche, sans compter dans la limite du forfait", async () => {
    const { deps, saved } = makeDeps()
    const r = await createAdminBooking(deps, 1, { ...base, client: { bookingId: 55 }, expectedTotalCents: 8500 })
    expect(r.ok).toBe(true)
    expect(saved[0]).toMatchObject({ clientId: null, newClient: null, customerName: "Léa", customerEmail: "lea@x.fr" })
    expect(deps.canAddClient).not.toHaveBeenCalled()
  })
  it("tenant B : réservation du tenant A introuvable", async () => {
    const { deps } = makeDeps()
    expect(await prepareAdminBooking(deps, 2, { ...base, client: { bookingId: 55 } })).toMatchObject({ ok: false })
  })
  it("un client par contact, fiches enregistrées exclues, réservation la plus récente", () => {
    const row = (bookingId: number, date: string, customerEmail: string, customerPhone: string) =>
      ({ bookingId, date, customerName: customerEmail, customerEmail, customerPhone, address: null })
    const out = bookingOnlyClients(
      [{ email: "marc@x.fr", phone: "0611111111" }],
      [row(1, "2026-01-01", "lea@x.fr", "0622222222"), row(2, "2026-02-01", "lea@x.fr", "0622222222"), row(3, "2026-03-01", "marc@x.fr", "")],
    )
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ bookingId: 2, bookingIds: [2, 1] })
  })
})

describe("avertissements ajoutés", () => {
  const s = { date: "2026-12-14", startTime: "10:00", durationMin: 60, lineCount: 1 }
  it("agenda du téléphone occupé (plage ou journée)", () => {
    const busy = { ...ctx, external: { fullDay: false, ranges: [{ start: 630, end: 690 }] } }
    expect(scheduleWarnings(busy, s).join(" ")).toContain("agenda du téléphone")
    expect(scheduleWarnings({ ...ctx, external: { fullDay: true, ranges: [] } }, s)).toHaveLength(1)
    expect(scheduleWarnings({ ...ctx, external: { fullDay: false, ranges: [{ start: 660, end: 700 }] } }, s)).toEqual([])
  })
  it("date passée", () => {
    expect(scheduleWarnings({ ...ctx, today: "2026-12-15" }, s).join(" ")).toContain("déjà passée")
    expect(scheduleWarnings({ ...ctx, today: "2026-12-14" }, s)).toEqual([])
  })
})

describe("seconde relecture", () => {
  const ph = (kind: string, n: number) => Array.from({ length: n }, (_, i) => ({ kind, pathname: `${kind}-${i}` }))
  it("dernière visite : des « après » restent visibles, et un côté absent est complété", () => {
    expect(pickVisitPhotos([...ph("before", 6), ...ph("after", 3)]).map((p) => p.pathname)).toEqual(["before-0", "before-1", "after-0", "after-1"])
    expect(pickVisitPhotos([...ph("before", 6), ...ph("after", 1)]).map((p) => p.pathname)).toEqual(["before-0", "before-1", "before-2", "after-0"])
    expect(pickVisitPhotos(ph("after", 6))).toHaveLength(4)
    expect(pickVisitPhotos([])).toEqual([])
  })
  it("fiche client : véhicules avant l'historique sur téléphone", () => {
    expect(read("components/admin/client-profile-view.tsx")).toContain("order-first space-y-6 lg:order-none")
  })
  it("barre du bas : total dès le chargement, bouton pleine largeur, raison dessous", () => {
    const form = read("components/admin/new-booking-form.tsx")
    expect(form).toContain('preview ? formatPrice(preview.totalCents) : "—"')
    const button = form.indexOf('"Créer le RDV"}')
    expect(form.slice(button - 400, button)).toContain("w-full")
    expect(form.indexOf("{missing}</p>")).toBeGreaterThan(button)
  })
})

describe("écrans", () => {
  const form = read("components/admin/new-booking-form.tsx")
  it("aucune heure par défaut, heure hors grille toujours visible", () => {
    expect(form).not.toContain("defaultTime")
    expect(form).toContain('useState(initial.time ?? "")')
    expect(form).toContain("!slots.includes(time)")
  })
  it("fiche client initiale pré-remplie ; choix suivants masqués avant la fiche ; plaque affichée", () => {
    expect(form).toContain("start ? linesFor(start, gabarits, services)")
    expect(form).toContain("start ? addressFor(start)")
    expect(form).toContain("Les choix suivants apparaissent après la fiche client.")
    expect(form).toContain('v.plate].filter(Boolean).join(" · ")')
  })
  it("agenda : ajout en vue Mois ; fiche client : barre fixe, aussi sans fiche enregistrée", () => {
    expect(read("components/admin/admin-calendar.tsx")).toContain("Nouveau RDV le ")
    const view = read("components/admin/client-profile-view.tsx")
    expect(view).toContain("fixed inset-x-0 bottom-16")
    expect(view).toContain("nouveau?booking=")
  })
})
