import { readFileSync } from "node:fs"
import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

/** L94, boucle 4 — écrans du Collaborateur, rendez-vous annulés, colonnes par collaborateur. */
const s = vi.hoisted(() => ({ role: "EMPLOYEE", agenda: "none" as unknown, team: null as unknown, computed: 0, input: null as unknown }))

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("@/lib/admin", () => ({
  ALL_ROLES: ["OWNER", "ADMIN", "EMPLOYEE"],
  requireCompanyMember: async () => ({ tenant: { id: 1, timezone: "Europe/Paris" }, role: s.role, isSuperAdmin: false, user: { id: "ua" } }),
}))
vi.mock("@/lib/db", () => ({ db: { select: () => ({ from: () => ({ where: async () => [] }) }) }, pool: {} }))
vi.mock("@/lib/auth", () => ({ auth: {} }))
vi.mock("@/lib/team/staff", () => ({ getTeamContext: async () => s.team, listStaff: async () => [], ownAgenda: async () => s.agenda }))
vi.mock("@/lib/admin/queries", () => ({
  getBookingsBetween: async () => [],
  getMergedClients: async () => [
    { key: "a", clientId: 3, anchorBookingId: null, name: "Camille", email: null, phone: null, bookingsCount: 1, reservedCents: 33300, lastDate: null, source: "both" },
    { key: "b", clientId: null, anchorBookingId: 100, name: "Dominique", email: null, phone: null, bookingsCount: 1, reservedCents: 44400, lastDate: null, source: "booking" },
  ],
}))
vi.mock("@/lib/booking/queries", () => ({
  getSettings: async () => ({ minNoticeHours: 0, vacationMode: true }),
  getBusinessHours: async () => [],
  getTimeOff: async () => [],
  getServices: async () => [],
}))
vi.mock("@/lib/admin/agenda-slots", async (orig) => ({
  ...(await orig<typeof import("@/lib/admin/agenda-slots")>()),
  computeAgendaDays: (i: unknown) => {
    s.computed++
    s.input = i
    return {}
  },
}))
vi.mock("@/lib/campaigns/store", () => ({ canUseCampaignFeature: async () => true }))
vi.mock("@/lib/admin/today-query", () => ({ loadLapsedClients: async () => [] }))
vi.mock("@/components/ui/dialog", () => {
  const Box = ({ children }: { children?: ReactNode }) => createElement("div", null, children)
  return { Dialog: Box, DialogContent: Box, DialogHeader: Box, DialogTitle: Box, DialogDescription: Box }
})
vi.mock("@/app/admin/(dashboard)/actions", () => ({ updateBookingStatus: async () => ({ ok: true }) }))
vi.mock("@/app/admin/(dashboard)/equipe/actions", () =>
  Object.fromEntries(
    ["addStaff", "changeBookingStaff", "linkStaffAccount", "addStaffTimeOff", "removeStaffTimeOff", "saveStaffHours", "saveStaffServices", "setStaffActive"].map((n) => [`${n}Action`, async () => null]),
  ),
)
vi.mock("@/components/admin/invoice-button", () => ({ InvoiceButton: () => null }))
vi.mock("@/components/admin/my-availability", () => ({ MyAvailability: () => createElement("div", null, "Mes disponibilités") }))

import CalendrierPage from "@/app/admin/(dashboard)/calendrier/page"
import ClientsPage from "@/app/admin/(dashboard)/clients/page"
import { AdminCalendar, AgendaProvider } from "@/components/admin/admin-calendar"
import { BookingDetailDialog } from "@/components/admin/booking-detail-dialog"
import { absenceLabel, BookingStaffForm, staffSummary, TeamStaffPanel } from "@/components/admin/team-staff-panel"

const render = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/[  ]/g, " ")

beforeEach(() => {
  s.role = "EMPLOYEE"
  s.agenda = null
  s.team = null
  s.computed = 0
})

describe("L94 — calendrier d'un Collaborateur sans agenda", () => {
  const page = async () => ((await CalendrierPage({ searchParams: Promise.resolve({}) })) as { props: { children: { props: Record<string, unknown> } } }).props.children.props

  it("aucun agenda créé : ni créneaux « + heure » ni « Mes disponibilités »", async () => {
    expect(await page()).toMatchObject({ ownOnly: true, employee: true, phoneSync: false })
    expect(s.computed).toBe(0)
  })

  it("gérant : créneaux calculés", async () => {
    s.role = "OWNER"
    expect(await page()).toMatchObject({ ownOnly: false, employee: false, phoneSync: true })
    expect(s.computed).toBe(1)
  })

  it("gérant en équipe : les créneaux sont calculés avec les collaborateurs", async () => {
    s.role = "OWNER"
    s.team = [{ id: 1 }, { id: 2 }]
    await page()
    expect(s.input).toMatchObject({ team: { staff: s.team, only: null } })
  })
})

describe("L94 — liste Clients", () => {
  const page = async () => render((await ClientsPage({ searchParams: Promise.resolve({}) })) as never)

  it("Collaborateur : ni montants, ni ajout, ni modification, ni campagnes, ni lien vers une fiche fermée", async () => {
    const html = await page()
    expect(html).toContain("Camille")
    expect(html).toContain("Dominique")
    expect(html).toContain('href="/admin/clients/3"')
    for (const t of ["€", "Montant réservé", "Ajouter un client", "Modifier", "Campagnes", "/admin/clients/reservation/"]) expect(html).not.toContain(t)
  })

  it("Collaborateur : aucun montant n'est envoyé au navigateur", async () => {
    const tree = JSON.stringify(await ClientsPage({ searchParams: Promise.resolve({}) }))
    expect(tree).toContain("Camille")
    expect(tree).not.toMatch(/reservedCents|33300|44400/)
  })

  it("gérant : inchangée", async () => {
    s.role = "OWNER"
    const html = await page()
    for (const t of ["333", "Montant réservé", "Ajouter un client", "Modifier", "Campagnes", "/admin/clients/reservation/100"]) expect(html).toContain(t)
  })
})

const booking = (over: Record<string, unknown> = {}) => ({
  id: 100, reference: "DF-1", customerName: "Camille", status: "confirmed", date: "2030-01-07",
  startTime: "10:00", endTime: "11:00", totalDurationMin: 60, vehicles: 1, totalCents: 12000, staffId: 1, ...over,
})
const team = [{ id: 1, name: "Ana" }, { id: 2, name: "Bob" }]
const calendar = (bookings: unknown[], props: Record<string, unknown> = {}) =>
  render(
    createElement(
      AgendaProvider,
      {
        value: { today: "2030-01-07", from: "2029-10-01", to: "2030-04-30", days: {}, myAvailability: null },
        children: createElement(AdminCalendar, { bookings, staff: team, initialDate: "2030-01-07", ...props } as never),
      },
    ),
  )

describe("L94 — agenda en colonnes", () => {
  it("noms en tête de colonne, filtre au téléphone, nom sur les cartes du téléphone", () => {
    const html = calendar([booking()])
    expect(html).toContain("Tous les collaborateurs")
    expect(html).toContain("Camille — Ana")
    expect(html).not.toContain("Sans attribution")
  })

  it("colonnes alignées par heure ; « Relier à mon téléphone » seulement si demandé", () => {
    const html = calendar([booking(), booking({ id: 102, startTime: "14:00", endTime: "15:00", staffId: 2 })])
    expect(html).toContain("grid-template-columns:4.5rem repeat(2")
    expect(html).toContain(">14:00</span>")
    expect(html).not.toContain("Relier à mon téléphone")
  })

  it("rendez-vous sans colonne : « Sans attribution »", () => {
    expect(calendar([booking({ staffId: null })])).toContain("Sans attribution")
  })

  it("totaux en euros : gérant seulement, en vue jour comme en vue 7 jours", () => {
    for (const initialDate of ["2030-01-07", null]) {
      expect(calendar([booking()], { initialDate })).toContain("120")
      expect(calendar([booking()], { initialDate, employee: true })).not.toContain("Total du jour")
    }
    // Vue 7 jours, ordinateur : le total sans libellé disparaît aussi (seuls les prix des rendez-vous restent).
    const count = (html: string) => html.match(/120(,00)?\s€/g)?.length ?? 0
    expect(count(calendar([booking()], { initialDate: null, employee: true }))).toBe(count(calendar([booking()], { initialDate: null })) - 2)
  })

  it("rendez-vous annulé : listé à part, jamais dans les colonnes", () => {
    const html = calendar([booking(), booking({ id: 101, status: "cancelled", staffId: null, customerName: "Sacha" })])
    expect(html).not.toContain("Sans attribution")
    expect(html).toContain("Annulés")
    expect(html.match(/Sacha/g)!.length).toBeGreaterThanOrEqual(2) // liste du téléphone + bloc « Annulés »
  })
})

describe("L94 — fenêtre d'un rendez-vous", () => {
  const dialog = (over: Record<string, unknown>) =>
    render(createElement(BookingDetailDialog, { booking: booking(), open: true, onOpenChange: () => {}, ...over } as never))

  it("annulé : pas de changement de collaborateur", () => {
    expect(dialog({ staff: team })).toContain("Changer")
    expect(dialog({ staff: team, booking: booking({ status: "cancelled" }) })).not.toContain("Changer")
  })

  it("Collaborateur : « Terminé »", () => {
    expect(dialog({ employee: true })).toContain(">Terminé</button>")
  })
})

describe("L94 — page Équipe", () => {
  const ana = { id: 1, name: "Ana", userId: null, active: true, hours: [{ dayOfWeek: 1, isOpen: true, openTime: "09:00", closeTime: "17:00" }], timeOff: [{ id: 1, startDate: "2030-01-07", endDate: "2030-01-08", startTime: null, endTime: null }], serviceIds: [5] }

  it("résumé replié : horaires, absences en français, prestations", () => {
    expect(absenceLabel(ana.timeOff[0])).toBe("du 7 janv. 2030 au 8 janv. 2030 · journée entière")
    expect(staffSummary(ana, [{ id: 5, name: "Lavage" }])).toBe("horaires lun 09:00–17:00 · absences : 7–8 janv. 2030 · prestations : Lavage")
  })

  it("résumé : jours consécutifs identiques regroupés, période courte, année omise si c'est l'année en cours", () => {
    const y = new Date().getFullYear()
    const day = (dayOfWeek: number, isOpen = true) => ({ dayOfWeek, isOpen, openTime: "09:00", closeTime: "17:00" })
    const off = (startDate: string, endDate: string, startTime: string | null = null, endTime: string | null = null) => ({ id: 1, startDate, endDate, startTime, endTime })
    const s = {
      ...ana,
      hours: [1, 2, 3, 4, 5].map((d) => day(d)).concat(day(0, false)),
      timeOff: [off(`${y}-12-24`, `${y}-12-31`), off(`${y}-03-30`, `${y}-04-02`), off(`${y}-05-05`, `${y}-05-05`, "10:00", "12:00"), off("2030-12-30", "2031-01-02")],
      serviceIds: [],
    }
    expect(staffSummary(s, []).replace(/[  ]/g, " ")).toBe(
      "horaires lun–ven 09:00–17:00, dim repos · absences : 24–31 déc. ; 30 mars – 2 avr. ; 5 mai 10:00–12:00 ; 30 déc. 2030 – 2 janv. 2031 · prestations : toutes",
    )
  })

  it("champs d'horaires et d'absence libellés", () => {
    const html = render(createElement(TeamStaffPanel, { staff: [ana], services: [], accounts: [] }))
    for (const t of ['aria-label="Lundi : début"', 'aria-label="Lundi : fin"', ">Du<", ">Au<", ">De<", ">À<"]) expect(html).toContain(t)
  })

  it("libellés de l'aperçu validé et droits du Collaborateur", () => {
    expect(render(createElement(TeamStaffPanel, { staff: [], services: [], accounts: [] }))).toContain("Ajouter un collaborateur au planning")
    expect(render(createElement(BookingStaffForm, { bookingId: 1, staff: team, currentId: 1 }))).toContain("Changer de collaborateur")
    const page = readFileSync("app/admin/(dashboard)/equipe/page.tsx", "utf8").replace(/\s+/g, " ")
    expect(page).toContain("ils voient leur agenda, leurs rendez-vous et les fiches clients.")
    expect(page).toContain("Ils peuvent terminer et encaisser leurs rendez-vous, sans accéder aux réglages ni aux autres factures. Sans agenda créé, cela vaut pour tous les rendez-vous.")
  })

  it("« Lier un compte » visible sans déplier", () => {
    const html = render(createElement(TeamStaffPanel, { staff: [ana], services: [], accounts: [{ userId: "u1", name: "Léo" }] }))
    expect(html.indexOf("Lier un compte")).toBeGreaterThan(-1)
    expect(html.indexOf("Lier un compte")).toBeLessThan(html.indexOf("<details"))
  })
})
