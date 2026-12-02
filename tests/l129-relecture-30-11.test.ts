import { describe, expect, it } from "vitest"
import { addRule, defaultMemory, isTopicBlocked, parseRule, smsAllowedOn } from "@/lib/flow/memory/model"
import { planDaily } from "@/lib/flow/daily/point"
import { getFlowDailyPack, getFlowDebriefPack } from "@/lib/flow/packs"
import type { DailyFacts } from "@/lib/flow/daily/types"

/** L129 — un test par bug remonté à la relecture du 30/11 (HEAD d8d1a017). */

const facts = (over: Partial<DailyFacts> = {}): DailyFacts => ({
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
})

const NOW = new Date("2026-12-01T08:00:00Z")
const pack = getFlowDailyPack()
const words = pack.topicWords
const mem = { ...defaultMemory(), enabled: true, activatedAt: "2026-11-01T07:00:00.000Z" }
const rule = (text: string) => addRule(defaultMemory(), parseRule(text, words)!, NOW, "r")

describe("consignes : une demande positive n'est jamais un refus", () => {
  it.each([
    "Je veux plus d'avis",
    "Comment avoir plus d'avis ?",
    "plus de publicité",
    "plus de garages",
    "Je n'ai pas assez d'avis",
    "Je ne veux pas rater d'avis",
  ])("« %s » reste une note", (text) => {
    expect(parseRule(text, words)).toMatchObject({ kind: "note" })
  })

  it.each([
    ["Je ne veux plus de pub", "ads"],
    ["Pas de relance", "followups"],
    ["Arrêtez les demandes d'avis", "review_requests"],
    ["Pas de publication Instagram", "share_work"],
  ])("« %s » écarte %s", (text, topic) => {
    expect(parseRule(text, words)).toMatchObject({ kind: "no_topic", topic })
    expect(isTopicBlocked(rule(text), topic, NOW)).toBe(true)
  })
})

describe("consignes SMS : arrêt total et week-end appliqués", () => {
  it.each(["Je ne veux plus de SMS", "Pas de SMS", "Ne m'envoyez plus de SMS"])("« %s » : aucun jour", (text) => {
    const m = rule(text)
    expect([0, 1, 2, 3, 4, 5, 6].filter((d) => smsAllowedOn(m, d))).toEqual([])
  })

  it("« pas de SMS le week-end » : ni samedi ni dimanche", () => {
    const m = rule("pas de SMS le week-end")
    expect([0, 1, 2, 3, 4, 5, 6].filter((d) => smsAllowedOn(m, d))).toEqual([1, 2, 3, 4, 5])
  })
})

describe("propositions", () => {
  it("l'identifiant désigne le sujet : un point remplacé ne change pas le sens d'un « Oui »", () => {
    const f = facts({ abandonedPayments30: 3, reviewCandidates: 2 })
    const before = planDaily(f, mem, { reviews: false, followups: false }, pack, NOW)
    const after = planDaily(facts({ reviewCandidates: 2 }), mem, { reviews: false, followups: false }, pack, NOW)
    expect(before.proposals.map((p) => p.id)).toEqual(["abandoned_payments", "review_requests"])
    expect(after.proposals.map((p) => p.id)).toEqual(["review_requests"])
  })

  it("relances envoyées automatiquement annoncées même s'il n'en reste aucune en attente", () => {
    const plan = planDaily(facts({ pendingFollowups: 0, followupsSent24h: 2 }), mem, { reviews: false, followups: true }, pack, NOW)
    expect(plan.auto.map((c) => c.topic)).toEqual(["followups"])
    expect(plan.proposals).toEqual([])
  })

  it("relances envoyées seules : pas annoncées si le pro a répondu « Jamais » aux relances", () => {
    const never = { ...mem, topics: { followups: { state: "never" as const, at: NOW.toISOString(), laterCount: 0, until: null } } }
    const plan = planDaily(facts({ pendingFollowups: 0, followupsSent24h: 2 }), never,{ reviews: false, followups: true }, pack, NOW)
    expect(plan.auto).toEqual([])
  })

  it("durée : le nombre est un nombre de visites, pas un multiple", () => {
    const t = pack.topics.duration.texts(facts({ longerService: { name: "Intérieur", count: 2 } }))
    expect(t.title).toBe("Intérieur : plus longue que prévu 2 fois ces 30 derniers jours.")
  })

  it("« complet » n'attrape ni « Intérieur complet » ni « Extérieur complet »", () => {
    const full = pack.serviceTypes.find((t) => t.key === "full")!
    expect(full.exclude).toEqual(expect.arrayContaining(["intérieur", "extérieur", "interieur", "exterieur"]))
  })

  it("le conseil du débrief est présenté comme une pratique, pas une consigne", () => {
    expect(getFlowDebriefPack().tipPrefix).toBe("Ce que font beaucoup de detailers : ")
  })
})
