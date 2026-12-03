import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  agendaFindings,
  bookingPageFindings,
  buildChange,
  defaultBilanState,
  encouragement,
  fingerprint,
  followupFindings,
  isAnswered,
  pickBilan,
  priceReport,
  reviewFindings,
  simulateGainCents,
  type PriceData,
  type PriceService,
  type PriceVisit,
} from "@/lib/flow/bilans/model"
import { parseRealMinutes } from "@/lib/flow/debrief/model"
import { planDaily } from "@/lib/flow/daily/point"
import { defaultMemory } from "@/lib/flow/memory/model"
import { getFlowBilanPack, getFlowDailyPack } from "@/lib/flow/packs"
import { facts } from "./l129-point-du-jour.test"

/** L141 — constats des bilans : règles pures, montants en centimes, aucun chiffre inventé. */

const NOW = new Date("2026-12-01T09:00:00Z")
const TODAY = "2026-12-01" // mardi

const svc = (id: number, over: Partial<PriceService> = {}): PriceService => ({
  id,
  name: `Prestation ${id}`,
  visible: true,
  basePriceCents: 10000,
  durationMin: 120,
  tariffs: [],
  ...over,
})

let nextId = 1
const visit = (serviceId: number, over: Partial<PriceVisit> = {}, realMin: number | null = null): PriceVisit => ({
  bookingId: nextId++,
  date: "2026-11-20",
  realMin,
  surchargeIssue: false,
  lines: [{ serviceId, vehicleTypeId: null, optionsCents: 0, optionsMin: 0 }],
  ...over,
})

const data = (over: Partial<PriceData> = {}): PriceData => ({
  today: TODAY,
  services: [svc(1)],
  visits: [],
  openWeekdays: [],
  bookedDates: [],
  region: [],
  ...over,
})

const report = (d: PriceData, state = defaultBilanState()) => priceReport(d, state, NOW)

describe("L141 — durée sous-estimée", () => {
  it("6 visites à 2 h 45 pour 2 h prévues : proposer 2 h 45", () => {
    const r = report(data({ visits: Array.from({ length: 6 }, () => visit(1, {}, 165)) }))
    expect(r.findings).toHaveLength(1)
    expect(r.findings[0]).toMatchObject({ key: "duration:1", kind: "duration", count: 6, planned: 120, real: 165, change: { field: "duration", delta: 45 } })
  })

  it("écart sous 15 min, ou moins de 3 visites : aucun constat", () => {
    expect(report(data({ visits: Array.from({ length: 6 }, () => visit(1, {}, 134)) })).findings).toEqual([])
    const two = report(data({ visits: [visit(1, {}, 200), visit(1, {}, 200)] }))
    expect(two.findings).toEqual([])
    expect(two.enough).toBe(false)
  })

  it("durée prévue = grille actuelle du gabarit + options prises ; une grille déjà corrigée ne revient pas", () => {
    const fixed = svc(1, { durationMin: 165 })
    expect(report(data({ services: [fixed], visits: Array.from({ length: 3 }, () => visit(1, {}, 165)) })).findings).toEqual([])
    const withOption = Array.from({ length: 3 }, () => visit(1, { lines: [{ serviceId: 1, vehicleTypeId: null, optionsCents: 2000, optionsMin: 45 }] }, 165))
    expect(report(data({ visits: withOption })).findings).toEqual([])
  })

  it("plusieurs prestations dans la même réservation : le temps réel n'est pas compté", () => {
    const line = (serviceId: number) => ({ serviceId, vehicleTypeId: null, optionsCents: 0, optionsMin: 0 })
    const visits = Array.from({ length: 4 }, () => visit(1, { lines: [line(1), line(2)] }, 400))
    expect(report(data({ services: [svc(1), svc(2)], visits })).findings).toEqual([])
  })
})

describe("L141 — taux horaire faible", () => {
  const services = [svc(1, { basePriceCents: 7600, durationMin: 120 }), svc(2, { basePriceCents: 11000, durationMin: 120 })]
  const visits = [...Array.from({ length: 3 }, () => visit(1, {}, 120)), ...Array.from({ length: 3 }, () => visit(2, {}, 120))]

  it("38 € de l'heure contre 55 € : +34 € sur la prestation de 2 h", () => {
    const f = report(data({ services, visits })).findings.find((x) => x.kind === "rate")
    expect(f).toMatchObject({ key: "rate:1", rateCents: 3800, otherRateCents: 5500, change: { field: "price", delta: 3400 } })
    expect(f?.gainCents).toBe(3 * 3400)
  })

  it("moins de 15 % d'écart, ou aucune autre prestation mesurée : rien", () => {
    const close = [svc(1, { basePriceCents: 9400 }), services[1]]
    expect(report(data({ services: close, visits })).findings).toEqual([])
    expect(report(data({ services, visits: visits.slice(0, 3) })).findings).toEqual([])
  })
})

describe("L141 — prestation très demandée", () => {
  // Mardi et jeudi ouverts ; 3 semaines complètes avant le 01/12 : du 09/11 au 29/11.
  const days = ["2026-11-10", "2026-11-12", "2026-11-17", "2026-11-19", "2026-11-24", "2026-11-26"]
  const visits = ["2026-11-10", "2026-11-17", "2026-11-24"].map((date) => visit(1, { date }))

  it("chaque jour ouvert réservé et la prestation chaque semaine : +5 % arrondi à l'euro", () => {
    const f = report(data({ services: [svc(1, { basePriceCents: 8900 })], visits, openWeekdays: [2, 4], bookedDates: days })).findings[0]
    expect(f).toMatchObject({ key: "demand:1", kind: "demand", change: { field: "price", delta: 400 }, gainCents: 1200 })
  })

  it("un jour ouvert vide, ou une semaine sans la prestation : rien", () => {
    expect(report(data({ visits, openWeekdays: [2, 4], bookedDates: days.slice(1) })).findings).toEqual([])
    expect(report(data({ visits: visits.slice(1), openWeekdays: [2, 4], bookedDates: days })).findings).toEqual([])
  })
})

describe("L141 — comparaison régionale et option manquante", () => {
  it("sans médiane (moins de 5 entreprises) : aucune comparaison", () => {
    expect(report(data({ region: [] })).findings).toEqual([])
  })

  it("médiane et écart seulement, aucun montant à appliquer", () => {
    const f = report(data({ region: [{ typeKey: "interior", serviceName: "Intérieur", mineCents: 8000, medianCents: 10000 }] })).findings[0]
    expect(f).toMatchObject({ kind: "region", mineCents: 8000, medianCents: 10000, change: null, gainCents: null })
  })

  it("3 débriefs avec souci à supplément sans option facturée ; aucun montant inventé", () => {
    const dirty = (optionsCents: number) => visit(1, { surchargeIssue: true, lines: [{ serviceId: 1, vehicleTypeId: null, optionsCents, optionsMin: 0 }] })
    expect(report(data({ visits: [dirty(0), dirty(0), dirty(3000)] })).findings).toEqual([])
    const f = report(data({ visits: [dirty(0), dirty(0), dirty(0)] })).findings[0]
    expect(f).toMatchObject({ key: "option", kind: "option", count: 3, change: null, gainCents: null, href: "/admin/prestations" })
  })
})

describe("L141 — classement, simulation, mémoire de 30 jours", () => {
  const services = [svc(1, { basePriceCents: 7600 }), svc(2, { basePriceCents: 11000 }), svc(3, { basePriceCents: 11000, durationMin: 60 })]
  const visits = [
    ...Array.from({ length: 3 }, () => visit(1, {}, 120)),
    ...Array.from({ length: 3 }, () => visit(2, {}, 120)),
    ...Array.from({ length: 3 }, () => visit(3, {}, 120)),
  ]
  const region = [{ typeKey: "interior", serviceName: "Intérieur", mineCents: 8000, medianCents: 10000 }]

  it("au plus 3 constats, du plus rentable au moins rentable, sans gain en dernier", () => {
    const f = report(data({ services, visits, region })).findings
    expect(f).toHaveLength(3)
    expect(f[0].kind).toBe("rate")
    expect(f.slice(1).every((x) => x.gainCents == null)).toBe(true)
  })

  it("un constat accepté ou refusé n'est pas reproposé avant 30 jours", () => {
    const state = { ...defaultBilanState(), answers: { "rate:1": { answer: "refused" as const, at: "2026-11-15T09:00:00.000Z" } } }
    expect(report(data({ services, visits }), state).findings.map((x) => x.key)).not.toContain("rate:1")
    expect(isAnswered(state, "rate:1", new Date("2026-12-16T09:00:00Z"))).toBe(false)
  })

  it("simulation en centimes : 30 derniers jours, gabarit choisi seulement", () => {
    const line = (vehicleTypeId: number | null) => ({ serviceId: 1, vehicleTypeId, optionsCents: 0, optionsMin: 0 })
    const v = [visit(1, { lines: [line(7)] }), visit(1, { lines: [line(8), line(8)] }), visit(1, { date: "2026-10-01" })]
    expect(simulateGainCents(v, 1, 1550, "all", TODAY)).toBe(3 * 1550)
    expect(simulateGainCents(v, 1, 1550, 8, TODAY)).toBe(2 * 1550)
  })

  it("écart appliqué à la base et aux tarifs ; une base à 0 reste à 0 ; l'empreinte suit la grille", () => {
    const s = svc(1, { basePriceCents: 0, tariffs: [{ vehicleTypeId: 7, name: "Citadine", priceCents: 8000, durationMin: 90 }] })
    expect(buildChange(s, "price", 500, "all")).toEqual({ before: { base: null, tariffs: [{ vehicleTypeId: 7, value: 8000 }] }, after: { base: null, tariffs: [{ vehicleTypeId: 7, value: 8500 }] } })
    expect(buildChange(svc(1), "duration", 15, "all")?.after.base).toBe(135)
    expect(buildChange(s, "price", 500, 99)).toBeNull()
    expect(fingerprint(s, "price", 500)).not.toBe(fingerprint({ ...s, basePriceCents: 100 }, "price", 500))
    expect(fingerprint(s, "price", 500)).not.toBe(fingerprint(s, "price", 600))
  })
})

describe("L141 — autres bilans", () => {
  it("page de réservation : seulement les prestations visibles, au plus 3", () => {
    const f = bookingPageFindings({
      services: [
        { name: "A", visible: true, hasImage: false, hasDescription: false, hasPrice: false },
        { name: "B", visible: false, hasImage: false, hasDescription: false, hasPrice: false },
      ],
      depositType: "none",
    })
    expect(f.map((x) => x.key)).toEqual(["photos", "description", "price"])
    expect(f[0].count).toBe(1)
    expect(bookingPageFindings({ services: [], depositType: "percent" })).toEqual([])
  })

  it("avis, relances et agenda : rien sans chiffre", () => {
    expect(reviewFindings(0)).toEqual([])
    expect(reviewFindings(4)[0]).toMatchObject({ count: 4 })
    expect(followupFindings(0)).toEqual([])
    expect(followupFindings(2)[0]).toMatchObject({ count: 2, href: "/admin/clients" })
    // Mardi (2) toujours vide sur 4 semaines, jeudi (4) réservé au moins une fois.
    expect(agendaFindings(TODAY, [2, 4], ["2026-11-12"]).map((x) => x.weekday)).toEqual([2])
    expect(agendaFindings(TODAY, [2, 4], [])).toEqual([])
  })

  it("encouragement : chiffres réels seulement", () => {
    expect(encouragement({ clients: 10, returning: 4, completed: 20 })).toEqual({ kind: "returning", returning: 4, clients: 10 })
    expect(encouragement({ clients: 4, returning: 2, completed: 6 })).toEqual({ kind: "completed", completed: 6 })
    expect(encouragement({ clients: 0, returning: 0, completed: 0 })).toBeNull()
  })

  it("un bilan à la fois : coupé, vide ou vu récemment → suivant", () => {
    const counts = { prices: 1, booking_page: 2, reviews: 0, agenda: 0, followups: 1 }
    expect(pickBilan(defaultBilanState(), counts, NOW)).toBe("prices")
    expect(pickBilan({ ...defaultBilanState(), muted: ["prices"] }, counts, NOW)).toBe("booking_page")
    const seen = { ...defaultBilanState(), seen: { prices: "2026-11-10T09:00:00.000Z", booking_page: "2026-11-28T09:00:00.000Z" } }
    expect(pickBilan(seen, counts, NOW)).toBe("followups")
  })
})

describe("L141 — fenêtre : coupure visible (maquette validée)", () => {
  it("lien « Ne plus me proposer ce bilan » par bilan, branché sur la coupure serveur", () => {
    const src = readFileSync(join(process.cwd(), "components/flow/bilan-sheet.tsx"), "utf8")
    expect(src).toContain("Ne plus me proposer ce bilan")
    expect(src).toContain("muteBilanAction(open, true)")
    // Maquette : croix de fermeture, « Appliquer la hausse ? », autre bilan proposé même si « Mes prix » est dû.
    expect(src).toContain('aria-label="Fermer"')
    expect(src).toContain("Appliquer la hausse ?")
    expect(src).toContain("prices: 0")
    expect(getFlowBilanPack().encouragement({ kind: "returning", returning: 4, clients: 10 })).toBe("Votre taux de retour : 4 clients sur 10 reviennent.")
  })
})

describe("L141 — débrief : minutes réelles", () => {
  it("facultatif ; entier de 1 à 1440", () => {
    for (const empty of [undefined, null, ""]) expect(parseRealMinutes(empty)).toEqual({ ok: true, value: null })
    expect(parseRealMinutes("165")).toEqual({ ok: true, value: 165 })
    expect(parseRealMinutes(1440)).toEqual({ ok: true, value: 1440 })
    for (const bad of [0, -5, 1441, 12.5, "abc", {}, "1e3"]) expect(parseRealMinutes(bad).ok).toBe(false)
  })
})

describe("L141 — point du jour : « Vérifier mes prix » une fois par mois", () => {
  const plan = (over: Parameters<typeof facts>[0]) =>
    planDaily(facts(over), { ...defaultMemory(), enabled: true }, { reviews: false, followups: false }, getFlowDailyPack(), NOW).all

  it("proposé seulement quand il est dû, et ouvre la fenêtre", () => {
    expect(plan({ priceCheckDue: false })).toEqual([])
    expect(plan({ priceCheckDue: true, serviceCount: 0 })).toEqual([])
    const [p] = plan({ priceCheckDue: true })
    expect(p).toMatchObject({ topic: "price_check", href: "/admin/flow?bilan=prix", numbers: [3] })
    expect(p.title).toContain("Vérifier mes prix")
  })
})
