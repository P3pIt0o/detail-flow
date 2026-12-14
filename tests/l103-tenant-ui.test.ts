import { readFileSync } from "node:fs"
import path from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"

const read = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8")

/* ------------- Moteur de disponibilité : entreprise de la session côté pro ------------- */

const calls = vi.hoisted(() => ({ cids: [] as unknown[], requireCompanyId: 0, external: [] as unknown[] }))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/team/staff", () => ({ getTeamContext: async () => null, loadStaffBusy: async () => [] })) // L94 : mode équipe désactivé
vi.mock("@/lib/tenant", () => ({
  requireCompanyId: async () => {
    calls.requireCompanyId += 1
    return 999
  },
}))
vi.mock("@/lib/calendar-sync/store", () => ({
  getExternalBusyForDate: async (cid: number) => {
    calls.external.push(cid)
    return { fullDay: false, ranges: [] }
  },
}))
vi.mock("@/lib/booking/queries", () => {
  const track = <T,>(v: T) => async (...args: unknown[]) => {
    calls.cids.push(args.at(-1))
    return v
  }
  return {
    getSettings: track({ maxVehiclesPerDay: 4, bufferMin: 0, slotIntervalMin: 60, minNoticeHours: 0 }),
    getBusinessHours: track([0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, isOpen: true, openTime: "09:00", closeTime: "11:00", fixedStartTimes: null }))),
    getTimeOff: track([]),
    getActiveBookingsForDate: async (_d: string, cid?: number) => {
      calls.cids.push(cid)
      return []
    },
    countVehiclesForDate: async (_d: string, cid?: number) => {
      calls.cids.push(cid)
      return 0
    },
  }
})

import { getAvailability } from "@/lib/booking/availability"

describe("L103 — getAvailability avec le companyId de la session", () => {
  beforeEach(() => {
    calls.cids = []
    calls.requireCompanyId = 0
    calls.external = []
  })

  it("toutes les lectures utilisent l'entreprise passée, jamais celle de la requête", async () => {
    const r = await getAvailability("2099-01-05", 60, 1, undefined, 7)
    expect(r.slots).toEqual(["09:00", "10:00"])
    expect(calls.cids).toEqual([7, 7, 7, 7, 7])
    expect(calls.external).toEqual([7])
    expect(calls.requireCompanyId).toBe(0)
  })

  it("sans companyId (réservation publique) : comportement inchangé", async () => {
    await getAvailability("2099-01-05", 60, 1)
    expect(calls.cids).toEqual([undefined, undefined, undefined, undefined, undefined])
    expect(calls.external).toEqual([999])
  })
})

/* ------------------------------ Règles du dépôt ------------------------------ */

describe("L103 — entreprise de la session uniquement (agenda et Nouveau RDV)", () => {
  const actions = read("app/admin/(dashboard)/reservations/nouveau/actions.ts")
  const newPage = read("app/admin/(dashboard)/reservations/nouveau/page.tsx")
  const calendarPage = read("app/admin/(dashboard)/calendrier/page.tsx")

  it("actions : companyId de requireCompanyMember, jamais de la saisie", () => {
    expect(actions).toContain("await requireCompanyMember()")
    expect(actions).toContain("companyId: tenant.id")
    const formType = actions.slice(actions.indexOf("export type NewBookingFormInput"), actions.indexOf("const INACTIVE"))
    expect(formType).not.toMatch(/companyId|totalCents|priceCents/)
    expect(actions).not.toMatch(/requireCompanyId|resolvePublicRequestTenant/)
    // Les requêtes sur les tables tenant filtrent par l'entreprise.
    expect(actions).toContain("and(eq(clients.id, clientId), eq(clients.companyId, cid))")
    expect(actions).toContain("where(eq(clients.companyId, cid))")
    expect(actions).toContain("eq(bookings.companyId, cid)")
    // Limite de la formule revue sous verrou.
    expect(actions).toContain('canCreateWithinLimit(cid, "maxCustomers"')
    expect(actions).toMatch(/pg_advisory_xact_lock\(\$\{cid\}, 0\)[\s\S]*clientLimitOk\(tx, cid\)/)
  })

  it("aucun acompte, aucun code promo, aucun paiement en ligne", () => {
    expect(actions).not.toMatch(/promoCode|consumePromoCode|computeDeposit|stripe|payUrl/i)
  })

  it("pages : entreprise de la session, passée à chaque lecture", () => {
    expect(newPage).toContain("await requireCompanyMember()")
    expect(calendarPage).toContain("await requireCompanyMember(ALL_ROLES)") // L94 : ouvert au Collaborateur
    for (const src of [newPage, calendarPage]) {
      expect(src).toContain("const companyId = tenant.id")
      expect(src).not.toMatch(/requireCompanyId|resolvePublicRequestTenant|searchParams.*companyId/)
    }
    expect(calendarPage).toContain("getBookingsBetween(start, end, companyId, scope)") // L94 : portée collaborateur
    expect(calendarPage).toContain("eq(calendarExternalBlocks.companyId, companyId)")
    expect(newPage).toContain("where(eq(clients.companyId, companyId))")
  })
})

describe("L103 — agenda conforme à l'aperçu", () => {
  const calendar = read("components/admin/admin-calendar.tsx")

  it("Jour / 7 jours / Mois ; « 15 jours » retirée", () => {
    expect(calendar).toContain('{ key: "day", label: "Jour" }')
    expect(calendar).toContain('{ key: "week", label: "7 jours" }')
    expect(calendar).toContain('{ key: "month", label: "Mois" }')
    expect(calendar).not.toContain("15 jours")
    expect(calendar).not.toContain("fortnight")
  })

  it("créneau libre « + 09:00 » → Nouveau RDV prérempli ; semaine en colonnes sur ordinateur", () => {
    expect(calendar).toContain("href={slotHref(date, e.time)}")
    expect(calendar).toContain("href={slotHref(iso, t)}")
    expect(calendar).toContain("+ {e.time}")
    expect(calendar).toContain("hidden grid-cols-7 gap-2 lg:grid")
    expect(calendar).toContain("<MyAvailability text={agenda.myAvailability} />")
  })

  it("revue : « Mes disponibilités » au-dessus du titre, pleine largeur sur téléphone ; navigation bornée", () => {
    expect(calendar.indexOf("<MyAvailability text={agenda.myAvailability} />")).toBeLessThan(calendar.indexOf("<h1"))
    expect(calendar.match(/<MyAvailability /g)).toHaveLength(1)
    expect(read("components/admin/my-availability.tsx")).toContain("w-full sm:h-9 sm:w-auto")
    expect(calendar).toContain('aria-label="Précédent" disabled={atStart}')
    expect(calendar).toContain('aria-label="Suivant" disabled={atEnd}')
    expect(calendar).not.toContain("CA {formatPrice")
  })

  it("revue : Nouveau RDV propose les créneaux libres du jour (plus « Autre heure »), pas toutes les demi-heures", () => {
    const form = read("components/admin/new-booking-form.tsx")
    expect(form).toContain("timeChoices(freeSlots ?? [], startTime)")
    expect(form).toContain("freeSlotsAction(date)")
    expect(form).not.toContain("halfHours")
    expect(form).toContain("Autre heure")
    const actions = read("app/admin/(dashboard)/reservations/nouveau/actions.ts")
    const fn = actions.slice(actions.indexOf("export async function freeSlotsAction"), actions.indexOf("export async function createNewBookingAction"))
    expect(fn.indexOf("await requireCompanyMember()")).toBeLessThan(fn.indexOf("isValidIsoDate(date)"))
    expect(fn.indexOf("isValidIsoDate(date)")).toBeLessThan(fn.indexOf("getSettings(cid)"))
    expect(fn).toContain("getBookingsBetween(date, date, cid)")
    expect(fn).toContain("getExternalBusyForDate(cid, date)")
  })

  it("captures marketing : aucun créneau ni « Mes disponibilités » (pas de données d'agenda)", () => {
    expect(read("app/marketing/capture/[scene]/scenes.tsx")).not.toContain("AgendaProvider")
  })
})
