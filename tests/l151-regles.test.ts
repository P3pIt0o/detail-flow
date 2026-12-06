import { describe, expect, it, vi } from "vitest"

/** L151 — règles anti-répétition, automatisations, avis, « Cette semaine » : fichiers purs, sans base. */
vi.mock("server-only", () => ({}))

import { buildFlowHome, type FlowHomeInput } from "@/lib/flow/home"
import {
  buildWeekPlan,
  frontBlocked,
  frontEvent,
  frontKey,
  isAutomated,
  pickFront,
  proposalType,
  withoutAutomated,
  withoutReviewed,
  type FlowContext,
  type FlowPlanAction,
} from "@/lib/flow/plan"
import { getFlowPack } from "@/lib/flow/packs"
import { defaultProfile, isActionSnoozed, laterDays, normalizeStoredProfile, rememberAction, type FlowActionMemory } from "@/lib/flow/types"
import { buildWeekDone } from "@/lib/flow/week-done"

const pack = getFlowPack()
const DAY = 86_400_000
const T0 = new Date("2026-12-01T10:00:00Z")
const at = (days: number) => new Date(T0.getTime() + days * DAY)

const ctx = (over: Partial<FlowContext> = {}): FlowContext => ({
  businessName: "Éclat Auto",
  city: "Lyon",
  openDayCount: 5,
  serviceCount: 3,
  recentClients: ["Marc D.", "Sophie L.", "Karim B."],
  recentClientNames: ["Marc Dupont", "Sophie Lenoir", "Karim Benali"],
  hasPastClients: true,
  emptyDay: { date: "2026-12-03", label: "Mercredi" },
  unpaidCount: 0,
  paymentsReady: true,
  ...over,
})
const profile = (actions: FlowActionMemory = {}) => ({ ...defaultProfile(), answeredAt: T0.toISOString(), actions })

const action = (key: FlowPlanAction["key"]): FlowPlanAction => ({
  key,
  domain: "suggestions",
  allowed: true,
  title: `titre ${key}`,
  why: `pourquoi ${key}`,
  cta: "Ouvrir",
  href: "/admin/factures",
  message: null,
  mapsUrl: null,
})
const input = (over: Partial<FlowHomeInput> = {}): FlowHomeInput => ({
  canAct: true,
  plan: [],
  proposal: null,
  checkinCount: 0,
  instagram: { connected: false, lastPostAt: null },
  now: T0,
  ...over,
})
const shown = (type: string, days: number, ev?: string): FlowActionMemory => ({ [frontKey(type)]: { state: "done", at: at(days).toISOString(), ...(ev ? { ev } : {}) } })

describe("L151 — « Pas maintenant » : 3, 7 puis 14 jours", () => {
  it("l'échelle des délais", () => {
    expect([undefined, 1, 2, 3, 9].map(laterDays)).toEqual([3, 3, 7, 14, 14])
  })

  it("écartée : absente le lendemain, de retour à J+3 ; 2e report J+7 ; 3e J+14", () => {
    let mem = rememberAction({}, "review_requests", "later", T0)
    const keys = (d: number) => buildWeekPlan(profile(mem), ctx(), pack, at(d)).map((a) => a.key)
    expect(keys(1)).not.toContain("review_requests")
    expect(keys(2.9)).not.toContain("review_requests")
    expect(keys(3)).toContain("review_requests")
    mem = rememberAction(mem, "review_requests", "later", at(3))
    expect(mem.review_requests.n).toBe(2)
    expect(isActionSnoozed(mem, "review_requests", at(3 + 6.9))).toBe(true)
    expect(isActionSnoozed(mem, "review_requests", at(3 + 7))).toBe(false)
    mem = rememberAction(mem, "review_requests", "later", at(10))
    expect(mem.review_requests.n).toBe(3)
    expect(isActionSnoozed(mem, "review_requests", at(10 + 13.9))).toBe(true)
    expect(isActionSnoozed(mem, "review_requests", at(10 + 14))).toBe(false)
    mem = rememberAction(mem, "review_requests", "later", at(24))
    expect(mem.review_requests.n).toBe(4)
    expect(isActionSnoozed(mem, "review_requests", at(24 + 13.9))).toBe(true)
  })

  it("« faite » remet le compteur à zéro ; « pas pour moi » reste 14 jours", () => {
    let mem = rememberAction({}, "share_work", "later", T0)
    mem = rememberAction(mem, "share_work", "later", at(3))
    mem = rememberAction(mem, "share_work", "done", at(10))
    expect(mem.share_work.n).toBeUndefined()
    mem = rememberAction(mem, "share_work", "later", at(20))
    expect(mem.share_work.n).toBe(1)
    const dismissed = rememberAction({}, "share_work", "dismissed", T0)
    expect(isActionSnoozed(dismissed, "share_work", at(13.9))).toBe(true)
    expect(isActionSnoozed(dismissed, "share_work", at(14))).toBe(false)
  })

  it("une entrée stockée sans `n` est relue valide (vaut 0)", () => {
    const p = normalizeStoredProfile({ actions: { share_work: { state: "later", at: T0.toISOString() } } })
    expect(p.actions.share_work).toEqual({ state: "later", at: T0.toISOString() })
    expect(isActionSnoozed(p.actions, "share_work", at(2.9))).toBe(true)
    expect(isActionSnoozed(p.actions, "share_work", at(3))).toBe(false)
  })

  it("`n` et `ev` invalides sont ignorés à la relecture, jamais d'erreur", () => {
    const p = normalizeStoredProfile({
      actions: { a: { state: "later", at: T0.toISOString(), n: -2, ev: 5 }, b: { state: "done", at: T0.toISOString(), n: 2, ev: "due:1" } },
    })
    expect(p.actions.a).toEqual({ state: "later", at: T0.toISOString() })
    expect(p.actions.b).toEqual({ state: "done", at: T0.toISOString(), n: 2, ev: "due:1" })
  })
})

describe("L151 — un type de proposition en tête au plus une fois par semaine", () => {
  const plan = [action("review_requests"), action("share_work"), action("pricing_check")]

  it("familles de propositions", () => {
    expect(["review_requests", "empty_day", "pricing_check", "partners_outreach", "companies_outreach", "prospect_followup", "linkedin_post", "share_work", "word_of_mouth"].map(proposalType)).toEqual([
      "reviews", "followups", "pricing", "prospecting", "prospecting", "prospecting", "prospecting", "instagram", "word_of_mouth",
    ])
  })

  it("jamais deux jours de suite, de retour à J+7 ; le jour même il reste en tête", () => {
    const mem = shown("reviews", 0)
    expect(pickFront(plan, mem, at(0)).front?.key).toBe("review_requests")
    expect(pickFront(plan, mem, at(1)).front?.key).toBe("share_work")
    expect(pickFront(plan, mem, at(6)).front?.key).toBe("share_work")
    expect(pickFront(plan, mem, at(7)).front?.key).toBe("review_requests")
  })

  it("le type passé reste dans « Ensuite » ; tout passé : aucune tête", () => {
    const r = pickFront(plan, { ...shown("reviews", 0), ...shown("instagram", 0), ...shown("pricing", 0) }, at(2))
    expect(r.front).toBeNull()
    expect(r.rest).toHaveLength(3)
    expect(pickFront(plan, shown("reviews", 0), at(1)).rest.map((a) => a.key)).toContain("review_requests")
  })

  it("exception : événement nouveau (relance de prospect due, nouveau client)", () => {
    expect(frontBlocked(shown("prospecting", 0, "due:1"), "prospect_followup", "due:1", at(2))).toBe(true)
    expect(frontBlocked(shown("prospecting", 0, "due:1"), "prospect_followup", "due:2", at(2))).toBe(false)
    const a = ctx()
    const b = ctx({ recentClientNames: ["Léa Martin", "Marc Dupont", "Sophie Lenoir"] })
    expect(frontEvent("review_requests", a)).not.toBe(frontEvent("review_requests", b))
    expect(frontEvent("review_requests", a)).toBe(frontEvent("review_requests", ctx()))
    const mem = shown("reviews", 0, frontEvent("review_requests", a))
    expect(frontBlocked(mem, "review_requests", frontEvent("review_requests", a), at(2))).toBe(true)
    expect(frontBlocked(mem, "review_requests", frontEvent("review_requests", b), at(2))).toBe(false)
    expect(frontEvent("share_work", a)).toBe("")
  })

  it("accueil : le type bloqué passe après les autres ; rien de neuf → « Rien de nouveau aujourd'hui »", () => {
    const base = input({ plan, memory: shown("reviews", 0), now: at(1) })
    const h = buildFlowHome(base, pack)
    expect(h.front?.key).toBe("plan:share_work")
    expect(h.items.map((i) => i.key)).toEqual(["plan:share_work", "plan:pricing_check", "plan:review_requests"])
    const none = buildFlowHome(input({ plan: [action("review_requests")], memory: shown("reviews", 0), now: at(1) }), pack)
    expect(none.front).toBeNull()
    expect(none.say).toBe("Rien de nouveau aujourd'hui")
    expect(none.later).toHaveLength(1)
  })
})

describe("L151 — « Automatique » et « Arrêté » ne sont jamais proposés", () => {
  const plan = [action("review_requests"), action("empty_day"), action("share_work"), action("partners_outreach"), action("companies_outreach"), action("prospect_followup"), action("pricing_check")]
  const keys = (m: Parameters<typeof withoutAutomated>[1]) => withoutAutomated(plan, m).map((a) => a.key)

  it("auto et off retirent les actions liées ; ask les garde", () => {
    for (const mode of ["auto", "off"] as const) {
      expect(keys({ reviews: mode })).not.toContain("review_requests")
      expect(keys({ followups: mode })).not.toContain("empty_day")
      expect(keys({ instagram: mode })).not.toContain("share_work")
      // Prospection « off » = réglage par défaut : la proposition reste (chemin pour l'autoriser).
      expect(keys({ prospecting: mode })).toEqual(mode === "auto" ? ["review_requests", "empty_day", "share_work", "pricing_check"] : plan.map((a) => a.key))
    }
    expect(keys({ reviews: "ask", followups: "ask", instagram: "ask", prospecting: "ask" })).toHaveLength(plan.length)
  })

  it("modes illisibles : rien n'est retiré", () => {
    expect(keys(null)).toHaveLength(plan.length)
    expect(keys(undefined)).toHaveLength(plan.length)
    expect(isAutomated("pricing_check", { reviews: "off" })).toBe(false)
  })

  it("accueil : la ligne Instagram suit le mode ; les actions du plan aussi", () => {
    const old = new Date(T0.getTime() - 30 * DAY)
    const ig = { connected: true, lastPostAt: old }
    expect(buildFlowHome(input({ instagram: ig }), pack).items.map((i) => i.key)).toContain("instagram")
    expect(buildFlowHome(input({ instagram: ig, modes: { instagram: "auto" } }), pack).items).toEqual([])
    expect(buildFlowHome(input({ plan, modes: { reviews: "auto", prospecting: "off" } }), pack).items.map((i) => i.key)).not.toContain("plan:review_requests")
  })
})

describe("L151 — avis : seulement aux clients sans demande", () => {
  it("les clients déjà sollicités sont retirés, sans casse ni espaces", () => {
    const out = withoutReviewed(ctx(), new Set(["marc dupont"]))
    expect(out.recentClientNames).toEqual(["Sophie Lenoir", "Karim Benali"])
    expect(out.recentClients).toEqual(["Sophie L.", "Karim B."])
    expect(buildWeekPlan(profile(), out, pack, T0).map((a) => a.key)).toContain("review_requests")
  })

  it("tous déjà demandés → aucune proposition d'avis", () => {
    const out = withoutReviewed(ctx(), new Set(["marc dupont", "sophie lenoir", "karim benali"]))
    expect(buildWeekPlan(profile(), out, pack, T0).map((a) => a.key)).not.toContain("review_requests")
    expect(withoutReviewed(ctx(), new Set())).toEqual(ctx())
  })
})

describe("L151 — « Cette semaine, Flow a travaillé pour vous »", () => {
  const t = pack.home.weekDone
  it("absent si rien n'a été fait, ou si les comptes sont illisibles", () => {
    expect(buildWeekDone({ reviews: 0, followups: 0, emails: 0, rain: 0, posts: 0 }, t)).toBeNull()
    expect(buildWeekDone(null, t)).toBeNull()
    expect(buildWeekDone({ reviews: Number.NaN, followups: -3, emails: "5" }, t)).toBeNull()
  })

  it("vraies actions seulement, au singulier et au pluriel, sans chiffre estimé", () => {
    const v = buildWeekDone({ reviews: 1, followups: 3, emails: 0, rain: 1, posts: 2 }, t)
    expect(v?.title).toBe("Cette semaine, Flow a travaillé pour vous")
    expect(v?.lines).toEqual(["1 demande d'avis envoyée", "3 clients relancés", "1 rendez-vous décalé à cause de la pluie", "2 publications Instagram"])
    expect(v?.tiles.map((x) => x.key)).toEqual(["reviews", "followups", "rain"])
    expect(JSON.stringify(v)).not.toMatch(/€|environ|estim/)
  })
})
