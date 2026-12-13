import { describe, expect, it } from "vitest"
import { computeSlotStarts } from "@/lib/booking/slot-times"
import {
  computeTeamSlots,
  freeStaffAt,
  resolveBusy,
  unoccupiedAt,
  type StaffProfile,
  type TeamSlotInput,
} from "@/lib/team/staff-availability"

const staff = (id: number, extra: Partial<StaffProfile> = {}): StaffProfile => ({ id, sortOrder: id, hours: [], timeOff: [], serviceIds: [], ...extra })

const base = (over: Partial<TeamSlotInput> = {}): TeamSlotInput => ({
  staff: [staff(1)],
  busy: [],
  date: "2026-12-14",
  dow: 1,
  companyOpen: 9 * 60,
  companyClose: 17 * 60,
  durationMin: 120,
  step: 60,
  buffer: 0,
  minStartFromNotice: 0,
  blockedRanges: [],
  serviceIds: [],
  ...over,
})

describe("L94 disponibilité par collaborateur", () => {
  it("un seul collaborateur sans horaires propres = exactement le moteur actuel", () => {
    const busy = [{ staffId: 1, start: 10 * 60, end: 12 * 60 }]
    const i = base({ busy })
    const legacy = computeSlotStarts({ open: i.companyOpen, close: i.companyClose, durationMin: 120, step: 60, buffer: 0, minStartFromNotice: 0, busy, blockedRanges: [] })
    expect(computeTeamSlots(i)).toEqual(legacy)
  })

  it("rendez-vous simultanés : créneau gardé tant qu'un collaborateur est libre, retiré quand les deux sont pris", () => {
    const one = base({ staff: [staff(1), staff(2)], busy: [{ staffId: 1, start: 9 * 60, end: 11 * 60 }] })
    expect(computeTeamSlots(one)).toContain("09:00")
    const both = base({ staff: [staff(1), staff(2)], busy: [{ staffId: 1, start: 9 * 60, end: 11 * 60 }, { staffId: 2, start: 9 * 60, end: 11 * 60 }] })
    expect(computeTeamSlots(both)).not.toContain("09:00")
  })

  it("absence journée entière, jour de repos et horaires propres respectés", () => {
    const off = staff(1, { timeOff: [{ startDate: "2026-12-14", endDate: "2026-12-14", startTime: null, endTime: null }] })
    expect(computeTeamSlots(base({ staff: [off] }))).toEqual([])
    const rest = staff(1, { hours: [{ dayOfWeek: 1, isOpen: false, openTime: "00:00", closeTime: "00:00" }] })
    expect(computeTeamSlots(base({ staff: [rest] }))).toEqual([])
    const late = staff(1, { hours: [{ dayOfWeek: 1, isOpen: true, openTime: "13:00", closeTime: "17:00" }] })
    expect(computeTeamSlots(base({ staff: [late] }))[0]).toBe("13:00")
  })

  it("les horaires de l'entreprise restent le plafond", () => {
    const wide = staff(1, { hours: [{ dayOfWeek: 1, isOpen: true, openTime: "06:00", closeTime: "22:00" }] })
    const slots = computeTeamSlots(base({ staff: [wide] }))
    expect(slots[0]).toBe("09:00")
    expect(slots[slots.length - 1]).toBe("15:00")
  })

  it("absence sur plage horaire bloque seulement ce collaborateur", () => {
    const part = staff(1, { timeOff: [{ startDate: "2026-12-14", endDate: "2026-12-14", startTime: "09:00", endTime: "13:00" }] })
    expect(computeTeamSlots(base({ staff: [part] }))[0]).toBe("13:00")
    expect(computeTeamSlots(base({ staff: [part, staff(2)] }))[0]).toBe("09:00")
  })

  it("compétence : aucune ligne = tout ; sinon toutes les prestations du panier requises", () => {
    const only1 = staff(1, { serviceIds: [1] })
    expect(computeTeamSlots(base({ staff: [only1], serviceIds: [2] }))).toEqual([])
    expect(computeTeamSlots(base({ staff: [only1], serviceIds: [1, 2] }))).toEqual([])
    expect(computeTeamSlots(base({ staff: [only1], serviceIds: [1] })).length).toBeGreaterThan(0)
    expect(computeTeamSlots(base({ staff: [staff(1)], serviceIds: [9] })).length).toBeGreaterThan(0)
  })

  it("heures fixes L75, tampon et préavis L73 conservés", () => {
    expect(computeTeamSlots(base({ fixedStarts: ["09:00", "13:00"] }))).toEqual(["09:00", "13:00"])
    expect(computeTeamSlots(base({ fixedStarts: ["09:00", "13:00"], minStartFromNotice: 10 * 60 }))).toEqual(["13:00"])
    const b = base({ buffer: 30, busy: [{ staffId: 1, start: 9 * 60, end: 11 * 60 }] })
    expect(computeTeamSlots(b)).not.toContain("11:00")
    expect(computeTeamSlots(b)).toContain("12:00")
  })

  it("blocages de l'entreprise (agenda du téléphone) valent pour tous", () => {
    const i = base({ staff: [staff(1), staff(2)], blockedRanges: [{ start: 9 * 60, end: 12 * 60 }] })
    expect(computeTeamSlots(i)).not.toContain("09:00")
  })

  it("attribution déterministe : sortOrder puis id, le collaborateur préféré d'abord", () => {
    const i = base({ staff: [staff(3, { sortOrder: 0 }), staff(1, { sortOrder: 1 }), staff(2, { sortOrder: 1 })] })
    expect(freeStaffAt(i, 9 * 60).map((s) => s.id)).toEqual([3, 1, 2])
    expect(freeStaffAt(i, 9 * 60, 2).map((s) => s.id)).toEqual([2, 3, 1])
  })

  it("collaborateur pris exclu de l'attribution", () => {
    const i = base({ staff: [staff(1), staff(2)], busy: [{ staffId: 1, start: 9 * 60, end: 11 * 60 }] })
    expect(freeStaffAt(i, 9 * 60).map((s) => s.id)).toEqual([2])
  })

  const absent = { startDate: "2026-12-14", endDate: "2026-12-14", startTime: null, endTime: null }
  const rdv = (staffId: number | null) => ({ staffId, start: 9 * 60, end: 11 * 60 })

  it("RDV sans attribution : consomme un collaborateur présent, pas le premier s'il est absent", () => {
    const i = base({ staff: [staff(1, { timeOff: [absent] }), staff(2)], busy: [rdv(null)] })
    expect(resolveBusy(i).map((b) => b.staffId)).toEqual([2])
    expect(computeTeamSlots(i)).not.toContain("09:00")
  })

  it("collaborateur désactivé ou retiré : son RDV occupe toujours quelqu'un", () => {
    const i = base({ staff: [staff(1)], busy: [rdv(99)] })
    expect(computeTeamSlots(i)).not.toContain("09:00")
    expect(freeStaffAt(i, 9 * 60)).toEqual([])
  })

  it("RDV non attribué : un collaborateur compétent d'abord ; jamais un collaborateur déjà pris", () => {
    const i = base({ staff: [staff(1, { serviceIds: [2] }), staff(2), staff(3)], busy: [rdv(2), rdv(null)], serviceIds: [1] })
    expect(resolveBusy(i).map((b) => b.staffId)).toEqual([2, 3])
  })

  it("personne de présent sur toute la durée : le RDV occupe quand même quelqu'un", () => {
    const late = staff(1, { hours: [{ dayOfWeek: 1, isOpen: true, openTime: "10:00", closeTime: "17:00" }] })
    expect(computeTeamSlots(base({ staff: [late], busy: [rdv(null)] }))).not.toContain("10:00")
  })

  it("filtre d'un collaborateur : ses créneaux, occupation résolue sur toute l'équipe", () => {
    const i = base({ staff: [staff(1), staff(2)], busy: [rdv(null)], only: 2 })
    expect(computeTeamSlots(i)).toContain("09:00")
    expect(computeTeamSlots({ ...i, only: 1 })).not.toContain("09:00")
  })

  it("déplacement par le gérant : compétent et non occupé, horaires et absences ignorés", () => {
    const i = base({ staff: [staff(1, { timeOff: [absent] }), staff(2, { serviceIds: [5] })], serviceIds: [1] })
    expect(unoccupiedAt(i, 9 * 60).map((s) => s.id)).toEqual([1])
    expect(unoccupiedAt({ ...i, busy: [rdv(1)] }, 10 * 60)).toEqual([])
  })
})
