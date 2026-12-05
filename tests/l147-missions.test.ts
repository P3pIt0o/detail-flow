import { describe, expect, it } from "vitest"
import { buildMission, isTreated, nextCircleOf, pickMission, stepsDone, type MissionCounts } from "@/lib/flow/agent/missions"
import { getAgentPack } from "@/lib/flow/agent/pack"

/** L147 — mission « garages » : 6 étapes dans l'ordre, jamais une impasse. */
const pack = getAgentPack()
const garages = pack.angles.find((a) => a.key === "repair_shops")!
const base: MissionCounts = { found: 0, noEmail: 0, waiting: 0, contacted: 0, followupsPending: 0, awaitingRelaunch: 0, repliedUnanswered: 0, interestedOpen: 0, clients: 0, usable: false }
const mission = (counts: Partial<MissionCounts> | null, mode: "off" | "ask" | "auto" = "auto", withNext = true) =>
  buildMission({
    angle: garages,
    counts: counts ? { ...base, ...counts } : null,
    mode,
    nextCircle: withNext ? nextCircleOf(garages, pack, new Set(["repair_shops"])) : null,
    catalog: [],
    pack,
  })

describe("L147 — compteurs dans les étapes", () => {
  it("affiche les vrais nombres, rien quand c'est zéro", () => {
    const d = (c: Partial<MissionCounts>) => mission({ ...c }).steps.map((s) => s.detail)
    expect(d({ found: 18, contacted: 6, awaitingRelaunch: 3, interestedOpen: 2 })).toEqual(["18 trouvés", "6 contactés", "3 relances prévues", null, "2 intéressés", null])
    expect(d({ found: 1 })).toEqual(["1 trouvé", null, null, null, null, null])
  })
})

describe("L147 — missions", () => {
  it("six étapes dans l'ordre, et une étape suivante à chaque état", () => {
    const states: Array<Partial<MissionCounts> | null> = [
      null,
      { found: 5, usable: true },
      { found: 5, contacted: 5, awaitingRelaunch: 5 },
      { found: 5, contacted: 5, followupsPending: 2 },
      { found: 5, contacted: 5, repliedUnanswered: 1 },
      { found: 5, contacted: 5, interestedOpen: 1 },
      { found: 5, contacted: 5, clients: 1 },
      { found: 5, contacted: 5 },
    ]
    for (const s of states) {
      const m = mission(s)
      expect(m.steps.map((x) => x.key)).toEqual(["find", "contact", "relaunch", "answers", "proposal", "partner"])
      expect(m.next.length).toBeGreaterThan(10)
    }
    expect(mission(null).steps[0].state).toBe("current")
    expect(mission({ found: 5, usable: true }).steps[1].state).toBe("current")
    expect(mission({ found: 5, contacted: 5, followupsPending: 2 }).steps[2].state).toBe("current")
  })

  it("une seule relance : une fois partie, plus rien à relancer ; la mission avance", () => {
    const afterRelaunch = { found: 4, contacted: 4, awaitingRelaunch: 0, followupsPending: 0 }
    expect(stepsDone({ ...base, ...afterRelaunch })[2]).toBe(true)
    expect(mission(afterRelaunch).next).not.toMatch(/relanc/i)
    // Le texte dit « une seule fois ».
    expect(pack.mission.steps("garages").relaunch.next).toContain("une seule fois")
  })

  it("intéressés : proposition prête, tarif lu dans le catalogue, jamais inventé", () => {
    const without = mission({ found: 3, contacted: 3, interestedOpen: 1 })
    expect(without.proposal).toContain(garages.pitch!)
    expect(without.proposal).not.toMatch(/€/)
    const priced = buildMission({
      angle: garages,
      counts: { ...base, found: 3, contacted: 3, interestedOpen: 1 },
      mode: "auto",
      nextCircle: null,
      catalog: [{ name: "Préparation complète", priceCents: 12000, fromPrice: true } as never],
      pack,
    })
    expect(priced.proposal).toContain("à partir de 120 €")
    expect(mission({ found: 3, contacted: 3 }).proposal).toBeNull()
  })

  it("cercle traité : Flow le dit et propose un AUTRE cercle, jamais le même", () => {
    const done = { found: 18, contacted: 15, noEmail: 3 }
    expect(isTreated({ ...base, ...done })).toBe(true)
    const m = mission(done)
    expect(m.treated).toBe(true)
    expect(m.nextCircle).toBeTruthy()
    expect(m.nextCircle).not.toBe(garages.tryLabel)
    expect(m.next).toContain("traités")
    expect(m.next).toContain(m.nextCircle!)
  })

  it("cercle épuisé sans suite : phrase franche, pas d'impasse muette", () => {
    const m = mission({ found: 18, contacted: 18 }, "auto", false)
    expect(m.treated).toBe(true)
    expect(m.nextCircle).toBeNull()
    expect(m.next).toContain("pas d'autre cercle")
  })

  it("un cercle déjà essayé n'est pas reproposé", () => {
    const tried = new Set(pack.angles.flatMap((a) => (a.category ? [a.category] : [])))
    expect(nextCircleOf(garages, pack, tried)).toBeNull()
    expect(nextCircleOf(garages, pack, new Set(["repair_shops"]))!.category).not.toBe("repair_shops")
  })

  it("prospects sans e-mail comptés et signalés avec leur nombre", () => {
    const m = mission({ found: 12, noEmail: 12 })
    expect(m.noEmail).toBe(12)
    expect(m.noEmailNote).toContain("12 prospects n'ont pas d'adresse e-mail")
    expect(mission({ found: 3 }).noEmailNote).toBeNull()
  })

  it("mode « je valide » : l'attente est signalée avec l'action ; pas en « Flow s'en occupe »", () => {
    const m = mission({ found: 5, waiting: 5 }, "ask")
    expect(m.waitingApproval).toBe(true)
    expect(m.waitingNote).toContain("5 e-mails attendent votre accord")
    expect(mission({ found: 5, waiting: 5 }, "auto").waitingApproval).toBe(false)
    expect(mission({ found: 5, usable: true }, "off").offNote).toContain("désactivée")
  })

  it("choix de la mission : cercle ouvert d'abord, sinon le dernier traité, sinon celui du plan", () => {
    const rentals = pack.angles.find((a) => a.key === "rentals")!
    const treated = { ...base, found: 5, contacted: 5 }
    const open = { ...base, found: 4, usable: true }
    expect(pickMission([{ angle: garages, counts: treated }, { angle: rentals, counts: open }], null)!.angle.key).toBe("rentals")
    expect(pickMission([{ angle: garages, counts: treated }], rentals)!.angle.key).toBe("repair_shops")
    expect(pickMission([], rentals)!.counts).toBeNull()
    expect(pickMission([], null)).toBeNull()
  })

  it("textes sans emoji ni mention d'IA", () => {
    const all = JSON.stringify([pack.mission.steps("garages"), pack.mission.noEmail(2, "garages"), pack.mission.waitingApproval(2), pack.mission.prospectingOff, pack.mission.treated("garages", null), pack.mission.answerLabels])
    expect(all).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(all).not.toMatch(/\b(IA|intelligence artificielle|ChatGPT|Claude)\b/)
  })
})
