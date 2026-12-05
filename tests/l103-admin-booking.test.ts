import { describe, expect, it, vi } from "vitest"
import {
  CLIENT_LIMIT,
  createAdminBooking,
  nextRoundTime,
  prepareAdminBooking,
  scheduleWarnings,
  validateAdminBookingInput,
  type AdminBookingDeps,
  type AdminBookingDraft,
  type ScheduleContext,
} from "@/lib/booking/admin-booking"
import type { BookingSelection, Quote, TravelResult } from "@/lib/booking/types"
import type { Promotion } from "@/lib/booking/promotions"

/* ----------------------------- Deux entreprises ----------------------------- */

const A = 1
const B = 2
type Catalog = {
  clients: { id: number; name: string; phone: string | null; email: string | null; address: string | null }[]
  gabarits: { id: number; name: string }[]
  services: { id: number; name: string; priceCents: number; durationMin: number }[]
  options: { id: number; name: string; priceCents: number; durationMin: number }[]
}
const DATA: Record<number, Catalog> = {
  [A]: {
    clients: [{ id: 11, name: "Client A", phone: "06 11 22 33 44", email: "a@exemple.fr", address: "1 rue A" }],
    gabarits: [{ id: 101, name: "Citadine" }],
    services: [{ id: 201, name: "Lavage complet", priceCents: 8000, durationMin: 120 }],
    options: [{ id: 301, name: "Ozone", priceCents: 2000, durationMin: 30 }],
  },
  [B]: {
    clients: [{ id: 12, name: "Client B", phone: "07 00 00 00 00", email: null, address: null }],
    gabarits: [{ id: 102, name: "SUV" }],
    services: [{ id: 202, name: "Céramique", priceCents: 50000, durationMin: 480 }],
    options: [{ id: 302, name: "Jantes", priceCents: 3000, durationMin: 20 }],
  },
}

const OK_TRAVEL: TravelResult = { ok: true, address: "1 rue A", lat: 1, lng: 2, distanceKm: 5, billedDistanceKm: 0, feeCents: 0 }
const EMPTY_SCHEDULE: ScheduleContext = { hours: [{ dayOfWeek: 1, isOpen: true, openTime: "08:00", closeTime: "18:00" }], timeOff: [], active: [], external: { fullDay: false, ranges: [] }, bookedCount: 0, bufferMin: 0, maxPerDay: 4 }

/** Faux moteur de prix : ne connaît que le catalogue de l'entreprise passée (comme buildQuote scopé). */
function fakeQuote(cid: number, selections: BookingSelection[], travel: TravelResult | null): Quote {
  const c = DATA[cid]
  const lines = selections.flatMap((s) => {
    const svc = c.services.find((x) => x.id === s.serviceId)
    const g = c.gabarits.find((x) => x.id === s.vehicleTypeId)
    if (!svc || !g) return []
    const opts = c.options.filter((o) => s.optionIds.includes(o.id)).map((o) => ({ optionId: o.id, optionName: o.name, priceCents: o.priceCents, durationMin: o.durationMin }))
    const optCents = opts.reduce((n, o) => n + o.priceCents, 0)
    const optMin = opts.reduce((n, o) => n + o.durationMin, 0)
    return [{ uid: s.uid, serviceId: svc.id, serviceName: svc.name, vehicleTypeId: g.id, vehicleTypeName: g.name, priceCents: svc.priceCents, durationMin: svc.durationMin, options: opts, lineTotalCents: svc.priceCents + optCents, lineDurationMin: svc.durationMin + optMin }]
  })
  const subtotal = lines.reduce((n, l) => n + l.lineTotalCents, 0)
  const fee = travel?.ok ? travel.feeCents : 0
  return {
    lines,
    servicesCents: lines.reduce((n, l) => n + l.priceCents, 0),
    optionsCents: subtotal - lines.reduce((n, l) => n + l.priceCents, 0),
    travelFeeCents: fee,
    subtotalCents: subtotal,
    eligibleSubtotalCents: subtotal,
    discountCents: 0,
    promo: null,
    totalCents: subtotal + fee,
    depositCents: 0,
    totalDurationMin: lines.reduce((n, l) => n + l.lineDurationMin, 0),
    travel,
  }
}

function makeDeps(over: Partial<AdminBookingDeps> = {}) {
  const saved: { cid: number; draft: AdminBookingDraft }[] = []
  const sent: number[] = []
  const deps: AdminBookingDeps = {
    findClient: async (cid, id) => DATA[cid].clients.find((c) => c.id === id) ?? null,
    findDuplicateClient: async (cid, phone) => DATA[cid].clients.find((c) => (c.phone ?? "").replace(/\D/g, "") === phone.replace(/\D/g, "")) ?? null,
    canAddClient: async () => true,
    catalog: async (cid) => ({
      gabaritIds: DATA[cid].gabarits.map((g) => g.id),
      serviceIds: DATA[cid].services.map((s) => s.id),
      optionIds: DATA[cid].options.map((o) => o.id),
    }),
    location: async () => ({ mobile: true, workshop: false, workshopAddress: null }),
    travel: async () => OK_TRAVEL,
    quote: async (cid, sel, travel) => fakeQuote(cid, sel, travel),
    promotions: async () => ({ ok: true, promotions: [], equivalences: [] }),
    schedule: async () => EMPTY_SCHEDULE,
    save: async (cid, draft) => {
      saved.push({ cid, draft })
      return { id: 900, reference: "DF-20261130-1234" }
    },
    sendConfirmation: async (id) => {
      sent.push(id)
    },
    ...over,
  }
  return { deps, saved, sent }
}

const base = {
  client: { id: 11 },
  vehicle: { vehicleTypeId: 101, brand: "Peugeot", model: "208" },
  serviceId: 201,
  optionIds: [301],
  date: "2026-11-30",
  startTime: "09:00",
  address: "1 rue A, Lyon",
  sendEmail: false,
  confirmWarnings: false,
}

/* --------------------------------- Saisie --------------------------------- */

describe("L103 — saisie du Nouveau RDV", () => {
  it("accepte une saisie complète et ignore toute clé inconnue (dont companyId)", () => {
    const r = validateAdminBookingInput({ ...base, companyId: B, totalCents: 1 })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).not.toHaveProperty("companyId")
      expect(r.value).not.toHaveProperty("totalCents")
      expect(r.value.vehicle).toEqual({ vehicleTypeId: 101, brand: "Peugeot", model: "208" })
    }
  })

  it.each([
    [{ client: { name: "A", phone: "0611223344" } }, "Indiquez le nom de la personne."],
    [{ client: { name: "Jean", phone: "12" } }, "Indiquez le téléphone de la personne."],
    [{ client: { name: "Jean", phone: "0611223344", email: "pas-un-mail" } }, "L'adresse e-mail n'est pas valide : corrigez-la ou laissez-la vide."],
    [{ client: { id: -1 } }, "Cette fiche client est introuvable : rechargez la page."],
    [{ vehicle: { vehicleTypeId: 101, brand: " ", model: "208" } }, "Indiquez la marque et le modèle du véhicule."],
    [{ vehicle: { vehicleTypeId: "x", brand: "P", model: "208" } }, "Choisissez le gabarit du véhicule."],
    [{ serviceId: 0 }, "Choisissez une prestation."],
    [{ optionIds: [301, "x"] }, "Une option choisie n'est plus disponible : rechargez la page."],
    [{ date: "2026-02-30" }, "Date invalide : choisissez un jour dans le calendrier."],
    [{ startTime: "25:00" }, "Heure invalide : choisissez une heure de début."],
  ])("refuse %j", (patch, error) => {
    expect(validateAdminBookingInput({ ...base, ...patch })).toEqual({ ok: false, error })
  })

  it("prochaine demi-heure", () => {
    expect(nextRoundTime("09:10")).toBe("09:30")
    expect(nextRoundTime("09:30")).toBe("10:00")
    expect(nextRoundTime("23:50")).toBe("23:30")
  })
})

/* ------------------------------ Avertissements ------------------------------ */

describe("L103 — avertissements (jamais bloquants)", () => {
  const s = { date: "2026-11-30", startTime: "09:00", durationMin: 120, vehicleCount: 1 }

  it("rien à signaler", () => {
    expect(scheduleWarnings(EMPTY_SCHEDULE, s)).toEqual([])
  })

  it("fermé, hors horaires, congés, chevauchement, synchro, capacité", () => {
    expect(scheduleWarnings({ ...EMPTY_SCHEDULE, hours: [] }, s)).toEqual(["Votre agenda est fermé le lundi."])
    expect(scheduleWarnings(EMPTY_SCHEDULE, { ...s, startTime: "17:00" })).toEqual(["Ce créneau est hors de vos horaires (08:00 – 18:00)."])
    expect(scheduleWarnings({ ...EMPTY_SCHEDULE, timeOff: [{ startDate: "2026-11-30", endDate: "2026-11-30", startTime: null, endTime: null }] }, s)).toEqual([
      "Ce jour est marqué en congé ou indisponible.",
    ])
    expect(scheduleWarnings({ ...EMPTY_SCHEDULE, timeOff: [{ startDate: "2026-11-30", endDate: "2026-11-30", startTime: "10:00", endTime: "12:00" }] }, s)).toEqual([
      "Ce créneau chevauche une indisponibilité (10:00 – 12:00).",
    ])
    expect(scheduleWarnings({ ...EMPTY_SCHEDULE, active: [{ startTime: "10:30", endTime: "11:00", customerName: "Paul" }] }, s)).toEqual([
      "Ce créneau chevauche le RDV de Paul (10:30 – 11:00).",
    ])
    expect(scheduleWarnings({ ...EMPTY_SCHEDULE, external: { fullDay: false, ranges: [{ start: 600, end: 660 }] } }, s)).toEqual([
      "Ce créneau chevauche un événement de l'agenda de votre téléphone.",
    ])
    expect(scheduleWarnings({ ...EMPTY_SCHEDULE, bookedCount: 4 }, s)).toEqual(["Cette journée compterait plus de 4 véhicules, votre maximum par jour."])
  })

  it("tampon entre deux RDV", () => {
    const ctx = { ...EMPTY_SCHEDULE, bufferMin: 30, active: [{ startTime: "11:15", endTime: "12:00" }] }
    expect(scheduleWarnings(ctx, s)).toEqual(["Ce créneau chevauche un autre RDV (11:15 – 12:00)."])
  })
})

/* ---------------------------------- Prix ---------------------------------- */

describe("L103 — prix calculé par le moteur existant", () => {
  it("prestation + option + déplacement, aucun acompte, statut confirmé", async () => {
    const { deps } = makeDeps({ travel: async () => ({ ...OK_TRAVEL, feeCents: 1500 }) })
    const r = await prepareAdminBooking(deps, A, base)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.preview).toMatchObject({ normalCents: 10000, travelFeeCents: 1500, discountCents: 0, totalCents: 11500, totalDurationMin: 150, endTime: "11:30", warnings: [] })
    expect(r.draft).toMatchObject({ status: "confirmed", depositCents: 0, totalCents: 11500, servicesCents: 8000, optionsCents: 2000, customerName: "Client A", customerEmail: "a@exemple.fr" })
    expect(r.draft.item).toMatchObject({ serviceId: 201, vehicleTypeId: 101, vehicleBrand: "Peugeot", vehicleModel: "208" })
  })

  it("offre automatique appliquée (priceBooking), jamais de code promo", async () => {
    const promo: Promotion = {
      id: 1,
      name: "Lavage + ozone",
      active: true,
      priority: 1,
      stackable: false,
      stackableWithPromoCode: false,
      kind: "service_option",
      trigger: { serviceId: 201, optionId: 301, appliesTo: "both" },
      tiers: [{ minQuantity: 1, value: { type: "percent", bps: 1000 } }],
    }
    const { deps } = makeDeps({ promotions: async () => ({ ok: true, promotions: [promo], equivalences: [] }) })
    const r = await prepareAdminBooking(deps, A, base)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.preview).toMatchObject({ normalCents: 10000, discountCents: 1000, totalCents: 9000, applied: [{ name: "Lavage + ozone", discountCents: 1000 }] })
    expect(r.draft.promotion?.discountCents).toBe(1000)
  })

  it("promotions indisponibles : refus plutôt qu'un autre montant", async () => {
    const { deps } = makeDeps({ promotions: async () => ({ ok: false }) })
    expect(await prepareAdminBooking(deps, A, base)).toEqual({ ok: false, error: "Le calcul du prix est momentanément indisponible : réessayez dans un instant." })
  })

  it("hors zone : RDV possible, déplacement à 0 € et avertissement", async () => {
    const { deps } = makeDeps({ travel: async () => ({ ...OK_TRAVEL, ok: false, error: "out_of_range", feeCents: 900 }) })
    const r = await prepareAdminBooking(deps, A, base)
    expect(r.ok && r.preview.travelFeeCents).toBe(0)
    expect(r.ok && r.preview.warnings).toEqual(["Adresse hors de votre zone : aucun frais de déplacement ne sera compté."])
  })

  it("atelier seul : adresse de l'atelier, sans déplacement", async () => {
    const travel = vi.fn(async () => OK_TRAVEL)
    const { deps } = makeDeps({ travel, location: async () => ({ mobile: false, workshop: true, workshopAddress: "Atelier, 69000 Lyon" }) })
    const r = await prepareAdminBooking(deps, A, { ...base, address: "" })
    expect(r.ok && r.draft.travel.address).toBe("Atelier, 69000 Lyon")
    expect(r.ok && r.draft.atWorkshop).toBe(true)
    expect(travel).not.toHaveBeenCalled()
  })

  it("adresse manquante en déplacement", async () => {
    const { deps } = makeDeps()
    expect(await prepareAdminBooking(deps, A, { ...base, address: "" })).toEqual({ ok: false, error: "Indiquez l'adresse du RDV." })
  })
})

/* ----------------------------- Tenant B ≠ tenant A ----------------------------- */

describe("L103 — isolation : l'entreprise B n'utilise pas les données de A", () => {
  const UNAVAILABLE = "Cette prestation n'est plus disponible : rechargez la page."

  it("fiche client de A refusée pour B", async () => {
    const { deps, saved } = makeDeps()
    const r = await createAdminBooking(deps, B, { ...base, client: { id: 11 }, vehicle: { ...base.vehicle, vehicleTypeId: 102 }, serviceId: 202, optionIds: [] })
    expect(r).toEqual({ ok: false, error: "Cette fiche client est introuvable : rechargez la page." })
    expect(saved).toEqual([])
  })

  it("gabarit, prestation ou option de A refusés pour B", async () => {
    const { deps, saved } = makeDeps()
    const b = { ...base, client: { id: 12 }, vehicle: { ...base.vehicle, vehicleTypeId: 102 }, serviceId: 202, optionIds: [] as number[] }
    expect(await createAdminBooking(deps, B, { ...b, vehicle: { ...b.vehicle, vehicleTypeId: 101 } })).toEqual({ ok: false, error: "Gabarit inconnu : choisissez-en un dans la liste." })
    expect(await createAdminBooking(deps, B, { ...b, serviceId: 201 })).toEqual({ ok: false, error: UNAVAILABLE })
    expect(await createAdminBooking(deps, B, { ...b, optionIds: [301] })).toEqual({ ok: false, error: UNAVAILABLE })
    expect(saved).toEqual([])
    // Témoin : la même saisie avec les données de B passe, et est enregistrée chez B.
    expect((await createAdminBooking(deps, B, { ...b, address: "2 rue B, Lyon" })).ok).toBe(true)
    expect(saved.map((s) => s.cid)).toEqual([B])
  })

  it("moteur de prix qui ignore une option : refus (aucun prix différent de la saisie)", async () => {
    const { deps } = makeDeps({ catalog: async () => ({ gabaritIds: [101], serviceIds: [201], optionIds: [301, 999] }) })
    expect(await prepareAdminBooking(deps, A, { ...base, optionIds: [301, 999] })).toEqual({ ok: false, error: UNAVAILABLE })
  })
})

/* -------------------------------- Création -------------------------------- */

describe("L103 — création", () => {
  it("avertissement non confirmé : rien n'est enregistré ; confirmé : enregistré", async () => {
    const { deps, saved } = makeDeps({ schedule: async () => ({ ...EMPTY_SCHEDULE, hours: [] }) })
    const r = await createAdminBooking(deps, A, base)
    expect(r).toEqual({ ok: false, error: "Vérifiez les avertissements puis confirmez.", warnings: ["Votre agenda est fermé le lundi."] })
    expect(saved).toEqual([])
    expect(await createAdminBooking(deps, A, { ...base, confirmWarnings: true })).toEqual({ ok: true, bookingId: 900, reference: "DF-20261130-1234" })
    expect(saved).toHaveLength(1)
  })

  it("nouveau client : limite de fiches de la formule contrôlée côté serveur", async () => {
    const { deps, saved } = makeDeps({ canAddClient: async () => false })
    const r = await createAdminBooking(deps, A, { ...base, client: { name: "Nouveau", phone: "0600000001", email: "" } })
    expect(r).toEqual({ ok: false, error: CLIENT_LIMIT })
    expect(saved).toEqual([])
    // Client existant : aucune limite (rien n'est créé).
    expect((await createAdminBooking(deps, A, base)).ok).toBe(true)
  })

  it("nouveau client déjà connu (même téléphone) : fiche existante proposée", async () => {
    const { deps, saved } = makeDeps()
    const r = await createAdminBooking(deps, A, { ...base, client: { name: "Doublon", phone: "06.11.22.33.44", email: "" } })
    expect(r).toMatchObject({ ok: false, error: "Cette fiche client existe déjà : Client A. Choisissez sa fiche." })
    expect(saved).toEqual([])
  })

  it("nouveau client enregistré avec le RDV", async () => {
    const { deps, saved } = makeDeps()
    const r = await createAdminBooking(deps, A, { ...base, client: { name: "Marie Neuve", phone: "0600000001", email: "Marie@Exemple.fr" } })
    expect(r.ok).toBe(true)
    expect(saved[0].draft.newClient).toEqual({ name: "Marie Neuve", phone: "0600000001", email: "marie@exemple.fr", address: "1 rue A, Lyon" })
    expect(saved[0].draft.clientId).toBeNull()
  })

  it("e-mail de confirmation seulement si demandé et si une adresse existe ; un échec n'annule pas le RDV", async () => {
    const a = makeDeps()
    await createAdminBooking(a.deps, A, base)
    expect(a.sent).toEqual([])
    await createAdminBooking(a.deps, A, { ...base, sendEmail: true })
    expect(a.sent).toEqual([900])

    const b = makeDeps()
    await createAdminBooking(b.deps, B, { ...base, client: { id: 12 }, vehicle: { ...base.vehicle, vehicleTypeId: 102 }, serviceId: 202, optionIds: [], sendEmail: true })
    expect(b.sent).toEqual([]) // aucune adresse e-mail

    const c = makeDeps({ sendConfirmation: async () => Promise.reject(new Error("smtp")) })
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    expect((await createAdminBooking(c.deps, A, { ...base, sendEmail: true })).ok).toBe(true)
    spy.mockRestore()
  })

  it("refus revu sous verrou par l'enregistrement", async () => {
    const { deps } = makeDeps({ save: async () => ({ error: CLIENT_LIMIT }) })
    expect(await createAdminBooking(deps, A, base)).toEqual({ ok: false, error: CLIENT_LIMIT })
  })
})
