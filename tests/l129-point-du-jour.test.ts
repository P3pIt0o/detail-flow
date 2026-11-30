import { describe, expect, it } from "vitest"
import { answerTopic, defaultMemory, markAsked, type FlowMemory } from "@/lib/flow/memory/model"
import { assemblePoint, doneItem, pickQuestion, planDaily, smsHeadline } from "@/lib/flow/daily/point"
import { FLOW_DAILY_ACTIONS, type DailyFacts } from "@/lib/flow/daily/types"
import { getFlowDailyPack, getFlowDebriefPack } from "@/lib/flow/packs"
import { debriefFollowUp, parseDebrief } from "@/lib/flow/debrief/model"
import { numbersIn } from "@/lib/flow/ai/guard"

/** L129 — point du jour par règles : chiffres cités, liste fermée, mémoire, autonomie, question du jour. */

const NOW = new Date("2026-12-01T08:00:00Z")
const pack = getFlowDailyPack()
const NO_AUTO = { reviews: false, followups: false }

export function facts(over: Partial<DailyFacts> = {}): DailyFacts {
  return {
    today: "2026-12-01",
    weekday: 2,
    month: 12,
    visits7: null,
    bookingClicks7: null,
    bookings7: 5,
    bookingsPrev7: 5,
    completed7: 0,
    completedTotal: 30,
    reviewCandidates: 0,
    abandonedPayments30: 0,
    depositPercent: null,
    regionDepositMedian: null,
    emptyDay: null,
    emptyDays7: 0,
    formerClients: 0,
    pendingFollowups: 0,
    followupsSent24h: 0,
    servicePrice: null,
    longerService: null,
    surchargeIssues: 0,
    debriefIssues30: 0,
    serviceCount: 3,
    mobile: false,
    stage: "regular",
    partnersChannel: false,
    city: "Lyon",
    businessName: "Ent A",
    ...over,
  }
}

const mem = (over: Partial<FlowMemory> = {}): FlowMemory => ({ ...defaultMemory(), enabled: true, activatedAt: "2026-11-01T07:00:00.000Z", ...over })

describe("L129 — propositions tirées des chiffres", () => {
  it("sans chiffre utile : aucune proposition, point « calme », pas de SMS", () => {
    const plan = planDaily(facts(), mem(), NO_AUTO, pack, NOW)
    expect(plan.all).toEqual([])
    const point = assemblePoint({ day: "2026-12-01", memory: mem(), proposals: plan.proposals, done: [], question: null, pack })
    expect(point.quiet).toBe(true)
    expect(smsHeadline(point)).toBeNull()
  })

  it("chaque proposition cite son chiffre et vient de la liste fermée ; au plus 3", () => {
    const f = facts({
      abandonedPayments30: 4,
      depositPercent: 50,
      regionDepositMedian: 30,
      visits7: 40,
      bookings7: 1,
      bookingClicks7: 6,
      emptyDay: { date: "2026-12-02", label: "Mercredi" },
      formerClients: 5,
      completed7: 3,
    })
    const plan = planDaily(f, mem(), NO_AUTO, pack, NOW)
    expect(plan.proposals).toHaveLength(3)
    for (const p of plan.all) {
      expect(FLOW_DAILY_ACTIONS).toContain(p.action)
      expect(p.numbers.length).toBeGreaterThan(0)
      expect(numbersIn(`${p.title} ${p.detail}`).some((n) => p.numbers.includes(n))).toBe(true)
    }
    expect(plan.proposals[0].topic).toBe("abandoned_payments")
    expect(plan.proposals[0].detail).toContain("50 %")
    expect(plan.proposals[0].detail).toContain("(environ 30 %)")
    expect(plan.proposals.map((p) => p.id)).toEqual(plan.proposals.map((p) => p.topic))
  })

  it("« Oui » sur l'acompte ou les horaires ouvre l'écran : aucune modification de réglage", () => {
    const plan = planDaily(facts({ abandonedPayments30: 3, depositPercent: 40 }), mem(), NO_AUTO, pack, NOW)
    expect(plan.proposals[0]).toMatchObject({ action: "open_screen", href: "/admin/parametres?tab=deposit" })
  })

  it("« Jamais » respecté, « Pas maintenant » espacé", () => {
    const f = facts({ emptyDay: { date: "2026-12-02", label: "Mercredi" }, formerClients: 5 })
    expect(planDaily(f, mem(), NO_AUTO, pack, NOW).proposals.map((p) => p.topic)).toEqual(["empty_day"])
    const never = answerTopic(mem(), "empty_day", "never", NOW)
    expect(planDaily(f, never, NO_AUTO, pack, new Date("2027-06-01")).proposals).toEqual([])
    const later = answerTopic(mem(), "empty_day", "later", NOW)
    expect(planDaily(f, later, NO_AUTO, pack, new Date("2026-12-05T08:00:00Z")).proposals).toEqual([])
    expect(planDaily(f, later, NO_AUTO, pack, new Date("2026-12-08T08:00:00Z")).proposals).toHaveLength(1)
  })

  it("consigne libre « plus de pub » appliquée aux propositions", () => {
    const f = facts({ emptyDays7: 4, bookings7: 1, bookingsPrev7: 0 })
    expect(planDaily(f, mem(), NO_AUTO, pack, NOW).all.map((p) => p.topic)).toContain("ads")
    const m = mem({ rules: [{ id: "r", text: "plus de pub", kind: "no_topic", topic: "ads", at: NOW.toISOString() }] })
    expect(planDaily(f, m, NO_AUTO, pack, NOW).all.map((p) => p.topic)).not.toContain("ads")
  })

  it("autorisé = fait seul et rapporté ; sinon proposé et attend « Oui »", () => {
    const f = facts({ reviewCandidates: 2 })
    const proposed = planDaily(f, mem(), NO_AUTO, pack, NOW)
    expect(proposed.proposals.map((p) => p.topic)).toEqual(["review_requests"])
    expect(proposed.auto).toEqual([])
    const auto = planDaily(f, mem(), { reviews: true, followups: false }, pack, NOW)
    expect(auto.proposals).toEqual([])
    expect(auto.auto.map((p) => p.topic)).toEqual(["review_requests"])
    expect(doneItem("review_requests", 2, pack)?.text).toContain("2 clients")
    expect(doneItem("review_requests", 0, pack)).toBeNull()
  })

  it("comparaison de prix seulement quand la médiane existe et que les chiffres faiblissent", () => {
    const price = { name: "Intérieur", priceEuros: 150, medianEuros: 100 }
    expect(planDaily(facts({ servicePrice: price }), mem(), NO_AUTO, pack, NOW).all).toEqual([])
    const weak = planDaily(facts({ servicePrice: price, abandonedPayments30: 1 }), mem(), NO_AUTO, pack, NOW)
    expect(weak.all.map((p) => p.topic)).toEqual(["price_check"])
    expect(weak.all[0].detail).toContain("100 €")
  })
})

describe("L129 — question du jour et calibrage", () => {
  it("une question fréquente qui colle à la situation, jamais deux fois", () => {
    const m = mem({ activatedAt: "2026-12-01T07:00:00.000Z" })
    const q1 = pickQuestion(facts({ stage: "starting" }), m, 1, pack)
    expect(q1?.id).toBe("faq-1")
    const q2 = pickQuestion(facts({ stage: "starting" }), markAsked(m, "faq-1"), 1, pack)
    expect(q2?.id).not.toBe("faq-1")
    expect(pickQuestion(facts({ month: 6, completedTotal: 30 }), mem(), null, pack)).toBeNull()
  })

  it("aucune réponse retenue ne promet une fonction absente (cartes cadeaux, campagne suivie…)", () => {
    for (const q of pack.questions) {
      expect(q.answer).not.toMatch(/cartes? cadeaux|je suis le coût|chaque lundi|je calcule|modèle d'accord|…/i)
    }
    expect(pack.questions.length).toBeGreaterThanOrEqual(8)
  })

  it("semaine de calibrage : une question de plus, et le point n'est pas « calme »", () => {
    const m = mem({ activatedAt: "2026-12-01T07:00:00.000Z" })
    const p = assemblePoint({ day: "2026-12-01", memory: m, proposals: [], done: [], question: null, pack })
    expect(p.calibrationDay).toBe(1)
    expect(p.calibration).toBe(pack.calibration[0])
    expect(p.quiet).toBe(false)
    expect(smsHeadline(p)).toBe(pack.calibration[0])
  })
})

describe("L129 — débrief", () => {
  const dp = getFlowDebriefPack()
  const keys = dp.issues.map((i) => i.key)

  it("valide les choix et refuse toute valeur inconnue", () => {
    expect(parseDebrief({ duration: "longer", issues: ["hair"], note: " ok " }, keys)).toEqual({ ok: true, value: { duration: "longer", issues: ["hair"], note: "ok" } })
    expect(parseDebrief({ duration: "vite", issues: [] }, keys).ok).toBe(false)
    expect(parseDebrief({ duration: "as_planned", issues: ["inconnu"] }, keys).ok).toBe(false)
  })

  it("conseil seulement s'il colle au souci ; supplément et durée proposés, jamais appliqués", () => {
    const none = debriefFollowUp({ duration: "as_planned", issues: [], note: null }, dp)
    expect(none).toEqual({ tip: null, suggestions: [] })
    const hair = debriefFollowUp({ duration: "longer", issues: ["hair"], note: null }, dp)
    expect(hair.tip?.title).toMatch(/Poils/)
    expect(hair.suggestions.map((s) => s.kind)).toEqual(["surcharge", "duration"])
    expect(hair.suggestions.every((s) => s.href === "/admin/prestations")).toBe(true)
  })
})
