import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import { DayBrief } from "@/components/admin/flow/day-brief"
import { TodayScreen }from "@/components/admin/today/today-screen"
import { buildTodayModel, samePeriod, type TodayBooking, type TodayContext, type TodayData } from "@/lib/admin/today"
import { displayPersonName, firstNameOf } from "@/lib/admin/person-name"
import { parseCalendarDate } from "@/lib/admin/today"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }))
vi.mock("@/app/admin/(dashboard)/actions", () => ({ updateBookingStatus: vi.fn() }))
vi.mock("@/lib/invoice/actions", () => ({ createInvoiceFromBooking: vi.fn() }))
vi.mock("server-only", () => ({}))

/** L117 — accueil « Aujourd'hui » : ordre de la carte principale, semaine, même période, prénom. */

const TODAY = "2026-11-27" // vendredi
const text = (s: string | null | undefined) => (s ?? "").replace(/\s/g, " ")

const data = (over: Partial<TodayData> = {}): TodayData => ({
  today: TODAY,
  settings: {
    businessName: "AutoCare",
    businessPhone: "0600000000",
    businessAddress: "1 rue A, Toulouse",
    billingConfirmed: true,
    mobileEnabled: true,
    workshopEnabled: false,
    workshopAddress: "",
    workshopPostalCode: "",
    workshopCity: "",
    hasBaseLocation: true,
    vatEnabled: false,
  },
  serviceCount: 2,
  vehicleTypeCount: 3,
  openDayCount: 5,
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

const ctx = (over: Partial<TodayContext> = {}): TodayContext => ({
  href: (p) => p,
  intent: null,
  customSiteKey: null,
  distributionMode: null,
  siteTextComplete: true,
  paymentsEnabled: false,
  shareUrl: "https://www.detailflow.fr/reserver",
  siteUrl: "https://www.cleanyzer.fr",
  ...over,
})

const booking = (over: Partial<TodayBooking> = {}): TodayBooking => ({
  id: 1,
  customerName: "DUPONT Marie",
  customerPhone: "0612345678",
  address: "12 rue des Lilas",
  startTime: "09:00",
  status: "confirmed",
  totalCents: 9000,
  depositCents: 0,
  paidOnlineCents: 0,
  isDemo: false,
  locationType: null,
  items: [{ service: "Nettoyage intérieur", brand: "Peugeot", model: "308", type: null }],
  ...over,
})

const html = (d: TodayData, c = ctx()) =>
  renderToStaticMarkup(
    createElement(TodayScreen, { model: buildTodayModel(d, c), firstName: "Yann", tenant: null, statsHref: "/admin/analyse" }),
  ).replace(/&#x27;/g, "'")

describe("carte principale : l'action qui rapporte le plus", () => {
  const all = {
    requests: { newCount: 1, acceptedCount: 0, quoteSentCount: 2, firstActionId: 7, since: "2026-11-24" },
    subscriptionRequests: 1,
    subscriptionSince: "2026-11-26",
    cancellationRequests: 1,
    cancellationSince: null,
    unpaid: { count: 1, cents: 6800, currencies: ["EUR"], firstId: 5, since: "2026-11-15" },
    pendingDeposit: 1,
    pendingDepositSince: "2026-11-25",
    lapsed: { count: 3 },
    leadsDue: 2,
    settings: { ...data().settings, billingConfirmed: false },
  } satisfies Partial<TodayData>
  const none = { newCount: 0, acceptedCount: 0, quoteSentCount: 0, firstActionId: null }
  const noUnpaid = { count: 0, cents: 0, currencies: [], firstId: null }

  it("1. demande spéciale, avec son ancienneté ; non répétée dans « À traiter » ; devis envoyé en dernier", () => {
    const m = buildTodayModel(data(all), ctx())
    expect(m.main).toEqual({
      key: "requests",
      title: "1 demande spéciale attend votre réponse",
      detail: "Depuis 3 jours",
      action: "Répondre",
      href: "/admin/demandes/7",
    })
    expect(m.todo.map((t) => t.key)).toEqual([
      "subscriptions", "cancellations", "unpaid", "deposits", "billing", "relaunch", "leads", "quotes",
    ])
    expect(text(m.todo[2].label)).toBe("1 facture à encaisser · 68,00 €")
    expect(m.todo[2]).toMatchObject({ detail: "Depuis 12 jours", action: "Encaisser", href: "/admin/factures/5" })
    expect(m.todo[0].detail).toBe("Depuis 1 jour")
    expect(m.todo[1].detail).toBeNull()
  })

  it("chaque cas suivant, dans l'ordre", () => {
    const steps: [Partial<TodayData>, string][] = [
      [{ requests: none }, "subscriptions"],
      [{ subscriptionRequests: 0 }, "cancellations"],
      [{ cancellationRequests: 0 }, "unpaid"],
      [{ unpaid: noUnpaid }, "deposits"],
      [{ pendingDeposit: 0 }, "billing"],
      [{ settings: data().settings }, "relaunch"],
    ]
    let d = data(all)
    for (const [over, key] of steps) {
      d = { ...d, ...over }
      expect(buildTodayModel(d, ctx()).main?.key).toBe(key)
    }
    // Prospects et devis envoyés : jamais en carte principale.
    expect(buildTodayModel({ ...d, lapsed: null, requests: { ...none, quoteSentCount: 2 } }, ctx()).main).toBeNull()
  })

  it("montant à encaisser en titre", () => {
    const m = buildTodayModel(data({ unpaid: all.unpaid }), ctx())
    expect(text(m.main?.title)).toBe("68,00 € à encaisser")
    expect(m.main).toMatchObject({ detail: "1 facture · depuis 12 jours", action: "Encaisser" })
  })

  it("date inconnue : aucune ancienneté ; plusieurs devises : aucun total", () => {
    const m = buildTodayModel(data({ unpaid: { count: 2, cents: 100, currencies: ["EUR", "CHF"], firstId: 1 } }), ctx())
    expect(m.main).toMatchObject({ title: "2 factures à encaisser", detail: null })
  })

  it("réservation à confirmer : l'acompte en attente est dit, jamais « Confirmer » ; une seule → sa fiche", () => {
    const one = buildTodayModel(data({ pendingDeposit: 1, pendingDepositId: 42, pendingDepositSince: "2026-11-25" }), ctx())
    expect(one.main).toEqual({
      key: "deposits",
      title: "1 réservation à confirmer",
      detail: "Acompte en attente · depuis 2 jours",
      action: "Vérifier",
      href: "/admin/reservations/42",
    })
    const two = buildTodayModel(data({ pendingDeposit: 2, pendingDepositId: 42 }), ctx())
    expect(two.main).toMatchObject({ detail: "Acompte en attente", href: "/admin/reservations" })
  })

  it("clients à relancer toujours groupés, jamais nommés", () => {
    const m = buildTodayModel(data({ lapsed: { count: 3 } }), ctx())
    expect(m.main).toEqual({
      key: "relaunch",
      title: "3 clients à relancer",
      detail: "Sans visite depuis plus de 60 jours",
      action: "Voir les clients",
      href: "/admin/clients?relance=1",
    })
    expect(buildTodayModel(data({ lapsed: { count: 1 } }), ctx()).main?.title).toBe("1 client à relancer")
  })

  it("compte qui démarre : « Vos premiers pas » à la place de la carte principale", () => {
    const m = buildTodayModel(data({ hasBooking: false, serviceCount: 0, unpaid: all.unpaid }), ctx())
    expect(m.setup).not.toBeNull()
    expect(m.main).toBeNull()
    expect(m.todo.map((t) => t.key)).toEqual(["unpaid"])
  })
})

describe("haut d'écran : aujourd'hui ou prochain rendez-vous", () => {
  const next = { id: 12, date: "2026-12-01", startTime: "09:00", customerName: "DUPONT Marie", services: ["Nettoyage intérieur"] }

  it("rendez-vous aujourd'hui : le prochain en carte, les autres en liste, prénom avant nom", () => {
    const d = data({
      todayBookings: [booking(), booking({ id: 2, startTime: "14:00", customerName: "Paul MARTIN", address: "3 rue B" })],
      nextBooking: next,
    })
    const m = buildTodayModel(d, ctx())
    expect(m.day?.next?.name).toBe("Marie DUPONT")
    expect(m.upcoming).toBeNull()
    expect(m.suggestion).toBeNull()
    const page = html(d)
    expect(page).toContain("Marie DUPONT")
    expect(page).toContain("3 rue B")
    expect(page.match(/Paul MARTIN/g)).toHaveLength(1)
  })

  it("plus tard : date, heure, prestation et client", () => {
    const m = buildTodayModel(data({ nextBooking: next }), ctx())
    expect(m.upcoming).toEqual({
      when: "Mardi 1er déc. à 9 h",
      detail: "Nettoyage intérieur, Marie DUPONT",
      href: "/admin/reservations/12",
    })
    expect(m.suggestion).toBeNull()
    expect(buildTodayModel(data({ nextBooking: { ...next, date: "2026-12-12", startTime: "14:30" } }), ctx()).upcoming?.when).toBe(
      "Samedi 12 déc. à 14 h 30",
    )
  })

  it("aucun à venir : partager le lien ; site sur mesure : « Voir mon site », jamais de partage", () => {
    expect(buildTodayModel(data(), ctx()).suggestion).toEqual({ kind: "share" })
    expect(html(data())).toContain("Aucun rendez-vous à venir")
    const c = ctx({ customSiteKey: "cleanyzer" })
    expect(buildTodayModel(data(), c).suggestion).toEqual({ kind: "site", href: "https://www.cleanyzer.fr" })
    const page = html(data(), c)
    expect(page).toContain("Voir mon site")
    expect(page).not.toMatch(/Partage|Copier mon lien|Intégrer la réservation/)
  })

  it("ordre de l'écran : aujourd'hui, semaine, carte principale, Flow, « À traiter »", () => {
    const d = data({ unpaid: { count: 1, cents: 6800, currencies: ["EUR"], firstId: 5 }, leadsDue: 1 })
    const page = renderToStaticMarkup(
      createElement(TodayScreen, {
        model: buildTodayModel(d, ctx()),
        firstName: "Yann",
        tenant: null,
        statsHref: "/s",
        dayBrief: createElement("p", null, "POINT-DU-JOUR"),
      }),
    )
    const at = ["Bonjour Yann", "Aucun rendez-vous à venir", "Votre semaine", "À faire maintenant", "POINT-DU-JOUR", "À traiter"].map(
      (s) => page.indexOf(s),
    )
    expect(at.every((i) => i >= 0)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
  })
})

describe("bande de la semaine", () => {
  it("7 jours à partir d'aujourd'hui, un point par rendez-vous, lien vers le jour de l'agenda", () => {
    const m = buildTodayModel(data({ week: [{ date: "2026-11-27", count: 2 }, { date: "2026-12-01", count: 3 }] }), ctx())
    expect(m.week?.map((d) => d.date)).toEqual([
      "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03",
    ])
    expect(m.week?.map((d) => d.count)).toEqual([2, 0, 0, 0, 3, 0, 0])
    expect(m.week?.[4]).toMatchObject({ weekday: "mar.", day: "1", href: "/admin/calendrier?date=2026-12-01" })
    expect(m.week?.[0].label).toBe("vendredi 27 novembre : 2 rendez-vous")
  })

  it("date de l'agenda : valide seulement", () => {
    expect(parseCalendarDate("2026-12-01")).toBe("2026-12-01")
    for (const bad of [undefined, "", "2026-13-01", "2026-02-30", "01/12/2026", "2026-12-01T00:00", ["2026-12-01"]]) {
      expect(parseCalendarDate(bad)).toBeNull()
    }
  })

  it("l'agenda s'ouvre en vue « jour » à la date demandée", () => {
    const calendar = readFileSync("components/admin/admin-calendar.tsx", "utf8")
    expect(calendar).toContain('useState<ViewMode>(initialDate ? "day" : "week")')
    expect(readFileSync("app/admin/(dashboard)/calendrier/page.tsx", "utf8")).toContain("parseCalendarDate(")
  })
})

describe("chiffres : même période du mois précédent", () => {
  it.each([
    ["2026-11-27", "2026-11-01", "2026-10-01", "2026-10-27"],
    ["2026-12-01", "2026-12-01", "2026-11-01", "2026-11-01"],
    ["2026-12-31", "2026-12-01", "2026-11-01", "2026-11-30"], // 31 → mois de 30 jours
    ["2026-03-31", "2026-03-01", "2026-02-01", "2026-02-28"], // mois de 28 jours
    ["2028-03-30", "2028-03-01", "2028-02-01", "2028-02-29"],
    ["2026-01-15", "2026-01-01", "2025-12-01", "2025-12-15"],
    ["2026-02-28", "2026-02-01", "2026-01-01", "2026-01-28"],
  ])("%s", (today, monthStart, prevStart, prevEnd) => {
    expect(samePeriod(today)).toEqual({ monthStart, monthEnd: today, prevStart, prevEnd })
  })

  const figures = {
    ...samePeriod(TODAY),
    revenueCents: 42000,
    prevRevenueCents: 98000,
    bookings: 0,
    prevBookings: 12,
    payments: [],
    visits30: 207,
    onlineBookings30: 4,
  }

  it("« 0 € » et libellés courts", () => {
    const m = buildTodayModel(data({ figures }), ctx({ paymentsEnabled: true }))
    // L132 : grand chiffre = ce mois-ci, dessous « … le mois dernier à la même date », aucune plage « 1– ».
    expect(m.figures?.map((f) => [f.caption, text(f.value), text(f.previous)])).toEqual([
      ["facturé ce mois-ci", "420 €", "980 € le mois dernier à la même date"],
      ["encaissé ce mois-ci", "0 €", "0 € le mois dernier à la même date"],
      ["rendez-vous ce mois-ci", "0", "12 le mois dernier à la même date"],
    ])
    expect(buildTodayModel(data({ figures: { ...figures, ...samePeriod("2026-12-01") } }), ctx()).figures?.[0].previous).not.toMatch(
      /1er|1–/,
    )
    expect(buildTodayModel(data({ today: "2026-12-01" }), ctx()).dateLabel).toBe("Mardi 1er décembre")
  })

  it("visites et réservations en ligne", () => {
    expect(text(buildTodayModel(data({ figures }), ctx()).traffic)).toBe("207 visiteurs · 4 réservations sur 30 jours")
    expect(buildTodayModel(data({ figures: { ...figures, visits30: 1, onlineBookings30: 0 } }), ctx()).traffic).toBe(
      "1 visiteur · 0 réservation sur 30 jours",
    )
  })
})

describe("prénom avant nom", () => {
  it.each([
    ["COATANEA Yann", "Yann COATANEA", "Yann"],
    ["Yann COATANEA", "Yann COATANEA", "Yann"],
    ["LE GOFF Anne-Marie", "Anne-Marie LE GOFF", "Anne-Marie"],
    ["Marie Dupont", "Marie Dupont", "Marie"],
    ["Coatanea Yann", "Coatanea Yann", "Coatanea"], // limite connue : indétectable
    ["MARIE DUPONT", "MARIE DUPONT", "MARIE"],
    ["J DUPONT", "J DUPONT", "J"],
    ["  Tom  ", "Tom", "Tom"],
    ["SARL Martin", "SARL Martin", "SARL"], // raison sociale : jamais réordonnée
    ["SCI Les Pins", "SCI Les Pins", "SCI"],
  ])("%s", (raw, shown, first) => {
    expect(displayPersonName(raw)).toBe(shown)
    expect(firstNameOf(raw)).toBe(first)
  })

  it("jamais de prénom inventé", () => {
    expect(firstNameOf("")).toBeNull()
    expect(firstNameOf(null)).toBeNull()
    expect(firstNameOf("yann@x.fr")).toBeNull()
  })
})

describe("après revues", () => {
  it("la page Clients filtre « relance » avec le tenant du membre, et le dit", () => {
    const page = readFileSync("app/admin/(dashboard)/clients/page.tsx", "utf8")
    expect(page).toContain("requireCompanyMember(ALL_ROLES)")
    expect(page).toContain("loadLapsedClients(company.id, { timezone: company.timezone })")
    expect(page).toContain("Voir tous les clients")
    // Comme l'aperçu validé : titre et sous-titre propres à la liste filtrée, bouton d'au moins 44 px.
    expect(page).toContain('lapsedOnly ? "Clients à relancer" : "Clients"')
    expect(page).toContain("et sans rendez-vous à venir.")
    expect(page).toContain('"min-h-11"')
  })

  it("aucun rendez-vous à venir : « Partager mon lien de réservation », comme l'aperçu", () => {
    expect(html(data())).toContain("Partager mon lien de réservation")
  })

  it("tournée Flow : prénom d'abord, nom enregistré inchangé", () => {
    const stops = [{ id: 1, name: "DUPONT Marie", time: "09:00" }]
    const tour = { stops, minutes: 20, approximate: false, differsFromSchedule: false, url: "https://x.fr" }
    const page = renderToStaticMarkup(createElement(DayBrief, { brief: { tour, lowProducts: [], invite: false }, productsHref: "/p" }))
    expect(page).toContain("Marie DUPONT <span")
    expect(page).not.toContain("DUPONT Marie")
    expect(stops[0].name).toBe("DUPONT Marie")
  })
})

describe("en-tête et accueil", () => {
  it("« Intégrer la réservation » masqué dans l'en-tête sur l'accueil seulement", () => {
    const shell = readFileSync("components/admin/admin-shell.tsx", "utf8")
    expect(shell).toMatch(/group-has-\[\[data-today-home\]\]\/shell:hidden">\s*<WidgetActionButton action=\{widgetAction\} \/>/)
  })
})
