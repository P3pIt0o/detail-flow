import { describe, expect, it, vi } from "vitest"
import {
  CLIENT_LIMIT,
  createAdminBooking,
  missingForBooking,
  nextRoundTime,
  prepareAdminBooking,
  scheduleWarnings,
  validateAdminBookingInput,
  type AdminBookingDeps,
} from "@/lib/booking/admin-booking"

const line = { vehicleTypeId: 3, serviceId: 10, optionIds: [], brand: "Audi", model: "A3", plate: "AB-123-CD" }
const base = { client: { id: 7 }, lines: [line], date: "2026-12-14", startTime: "10:00", address: "12 rue des Lilas, 01630 Challex", expectedTotalCents: 8500 }

function makeDeps(over: Partial<AdminBookingDeps> = {}): AdminBookingDeps & { saved: unknown[] } {
  const saved: unknown[] = []
  const deps: AdminBookingDeps = {
    findClient: async (cid, id) => (cid === 1 && id === 7 ? { id: 7, name: "Marc", phone: "0612345678", email: "m@x.fr", address: null } : null),
    findBookingClient: async (cid, id) => (cid === 1 && id === 55 ? { name: "Léa", phone: "0699999999", email: "lea@x.fr", address: null } : null),
    findDuplicateClient: async () => null,
    canAddClient: async () => true,
    listGabarits: async () => [{ id: 3, name: "Citadine" }],
    location: async () => ({ mobile: true, workshop: false, workshopAddress: null }),
    travel: async (_c, address) => ({ ok: true, address, lat: null, lng: null, distanceKm: 5, billedDistanceKm: 5, feeCents: 500 }),
    quote: async (_c, sel) =>
      ({
        lines: sel.map((s) => ({
          uid: s.uid, serviceId: s.serviceId, serviceName: "Lavage", vehicleTypeId: s.vehicleTypeId, vehicleTypeName: "Citadine",
          priceCents: 8000, durationMin: 60, options: [], lineTotalCents: 8000, lineDurationMin: 60,
        })),
        servicesCents: 8000 * sel.length, optionsCents: 0, subtotalCents: 8000 * sel.length, totalDurationMin: 60 * sel.length,
      }) as never,
    schedule: async () => ({
      hours: [{ dayOfWeek: 1, isOpen: true, openTime: "08:00", closeTime: "18:00" }],
      timeOff: [], active: [], bookedCount: 0, bufferMin: 0, maxPerDay: 4,
    }),
    save: async (_c, d) => { saved.push(d); return { id: 99, reference: "DF-20261214-1234" } },
    sendConfirmation: vi.fn(async () => {}),
    ...over,
  }
  return Object.assign(deps, { saved })
}

describe("validateAdminBookingInput", () => {
  it("ignore companyId et les champs inconnus", () => {
    const r = validateAdminBookingInput({ ...base, companyId: 999, evil: 1, lines: [{ ...line, companyId: 5, priceCents: 1 }] })
    expect(r.ok).toBe(true)
    expect(JSON.stringify(r)).not.toContain("999")
    expect(JSON.stringify(r)).not.toContain("priceCents")
  })
  it("refuse date, heure, lignes invalides", () => {
    expect(validateAdminBookingInput({ ...base, date: "2026-02-30" }).ok).toBe(false)
    expect(validateAdminBookingInput({ ...base, startTime: "25:00" }).ok).toBe(false)
    expect(validateAdminBookingInput({ ...base, lines: [] }).ok).toBe(false)
    expect(validateAdminBookingInput({ ...base, lines: Array(31).fill(line) }).ok).toBe(false)
    expect(validateAdminBookingInput({ ...base, lines: [{ ...line, brand: "" }] }).ok).toBe(false)
    expect(validateAdminBookingInput({ ...base, lines: [{ ...line, vehicleTypeId: undefined }] }).ok).toBe(false)
  })
  it("nouvelle fiche : nom, téléphone, e-mail contrôlés", () => {
    expect(validateAdminBookingInput({ ...base, client: { name: "A", phone: "0612345678" } }).ok).toBe(false)
    expect(validateAdminBookingInput({ ...base, client: { name: "Anne", phone: "" } }).ok).toBe(false)
    expect(validateAdminBookingInput({ ...base, client: { name: "Anne", phone: "0612345678", email: "pas-un-mail" } }).ok).toBe(false)
    expect(validateAdminBookingInput({ ...base, client: { name: "Anne", phone: "0612345678", email: "" } }).ok).toBe(true)
  })
})

describe("création", () => {
  it("acompte 0, statut confirmé, prix = moteur de réservation", async () => {
    const deps = makeDeps()
    const r = await createAdminBooking(deps, 1, base)
    expect(r).toMatchObject({ ok: true, bookingId: 99 })
    const d = deps.saved[0] as { depositCents: number; status: string; totalCents: number; discountCents: number }
    expect(d.depositCents).toBe(0)
    expect(d.status).toBe("confirmed")
    expect(d.discountCents).toBe(0)
    expect(d.totalCents).toBe(8000 + 500)
  })
  it("créneau hors horaires : avertissement puis « Créer quand même »", async () => {
    const deps = makeDeps()
    const night = { ...base, startTime: "20:00" }
    const r1 = await createAdminBooking(deps, 1, night)
    expect(r1.ok).toBe(false)
    expect(deps.saved).toHaveLength(0)
    const r2 = await createAdminBooking(deps, 1, { ...night, confirmWarnings: true, confirmedWarnings: r1.ok ? [] : r1.warnings })
    expect(r2.ok).toBe(true)
    expect(deps.saved).toHaveLength(1)
  })
  it("doublon client refusé, limite du forfait refusée", async () => {
    const dup = makeDeps({ findDuplicateClient: async () => ({ id: 2, name: "Anne", phone: "0612345678", email: null }) })
    const fresh = { ...base, client: { name: "Anne", phone: "0612345678", email: "" } }
    const r = await createAdminBooking(dup, 1, fresh)
    expect(r.ok).toBe(false)
    expect(dup.saved).toHaveLength(0)
    const full = makeDeps({ canAddClient: async () => false })
    expect(await createAdminBooking(full, 1, fresh)).toMatchObject({ ok: false, error: CLIENT_LIMIT })
  })
  it("prestation inconnue (ignorée par le moteur) ou sur devis : refus", async () => {
    const missing = makeDeps({ quote: async () => ({ lines: [], servicesCents: 0, optionsCents: 0, subtotalCents: 0, totalDurationMin: 0 }) as never })
    expect((await createAdminBooking(missing, 1, base)).ok).toBe(false)
    const base0 = makeDeps()
    const onQuote = makeDeps({ quote: async (c, s, t) => {
      const q = await base0.quote(c, s, t)
      return { ...q, lines: q.lines.map((l) => ({ ...l, priceCents: 0 })) }
    } })
    expect((await createAdminBooking(onQuote, 1, base)).ok).toBe(false)
  })
  it("e-mail en échec : le RDV reste créé", async () => {
    const deps = makeDeps({ sendConfirmation: async () => { throw new Error("smtp") } })
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const r = await createAdminBooking(deps, 1, { ...base, sendEmail: true })
    spy.mockRestore()
    expect(r.ok).toBe(true)
  })
  it("e-mail envoyé seulement si demandé et connu", async () => {
    const deps = makeDeps()
    await createAdminBooking(deps, 1, base)
    expect(deps.sendConfirmation).not.toHaveBeenCalled()
    await createAdminBooking(deps, 1, { ...base, sendEmail: true })
    expect(deps.sendConfirmation).toHaveBeenCalledTimes(1)
  })
})

describe("tenant B ne voit pas le tenant A", () => {
  it("client d'un autre tenant introuvable même avec son identifiant", async () => {
    const deps = makeDeps()
    expect(await prepareAdminBooking(deps, 2, base)).toMatchObject({ ok: false })
    expect(deps.saved).toHaveLength(0)
  })
  it("gabarit d'un autre tenant refusé", async () => {
    const deps = makeDeps()
    const r = await prepareAdminBooking(deps, 1, { ...base, lines: [{ ...line, vehicleTypeId: 999 }] })
    expect(r.ok).toBe(false)
  })
  it("le companyId passé aux dépendances est toujours celui de la session", async () => {
    const seen: number[] = []
    const deps = makeDeps({
      findClient: async (c) => { seen.push(c); return null },
      listGabarits: async (c) => { seen.push(c); return [] },
    })
    await prepareAdminBooking(deps, 1, { ...base, companyId: 2 })
    expect(new Set(seen)).toEqual(new Set([1]))
  })
})

describe("avertissements et formulaire", () => {
  const ctx = {
    hours: [{ dayOfWeek: 1, isOpen: true, openTime: "08:00", closeTime: "18:00" }],
    timeOff: [{ startDate: "2026-12-14", endDate: "2026-12-14", startTime: "12:00", endTime: "13:00" }],
    active: [{ startTime: "09:00", endTime: "10:30", customerName: "Léa" }],
    bookedCount: 3,
    bufferMin: 0,
    maxPerDay: 4,
  }
  it("chevauchements, indisponibilité, capacité, jour fermé", () => {
    const w = scheduleWarnings(ctx, { date: "2026-12-14", startTime: "10:00", durationMin: 180, lineCount: 2 })
    expect(w.join(" ")).toContain("RDV de Léa")
    expect(w.join(" ")).toContain("indisponibilité")
    expect(w.join(" ")).toContain("maximum par jour")
    expect(scheduleWarnings(ctx, { date: "2026-12-13", startTime: "10:00", durationMin: 60, lineCount: 1 })[0]).toContain("fermé le dimanche")
  })
  it("heure ronde suivante", () => {
    expect(nextRoundTime("09:10")).toBe("09:30")
    expect(nextRoundTime("23:50")).toBe("23:30")
  })
  it("raison affichée quand le bouton est grisé", () => {
    expect(missingForBooking({ client: null, lines: [], date: "", startTime: "" })).toBe("Choisissez une fiche client.")
    const ok = { client: { kind: "existing" as const }, lines: [{ brand: "Audi", model: "A3", gabaritId: 3, serviceId: 10 }], date: "2026-12-14", startTime: "10:00" }
    expect(missingForBooking(ok)).toBeNull()
    expect(missingForBooking({ ...ok, lines: [{ ...ok.lines[0], serviceId: undefined }] })).toContain("prestation")
  })
})
