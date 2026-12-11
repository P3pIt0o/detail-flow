import { describe, expect, it } from "vitest"
import {
  addRule,
  answerTopic,
  calibrationDay,
  defaultMemory,
  isTopicBlocked,
  normalizeMemory,
  parseRule,
  removeRule,
  renderBrain,
  restoreTopic,
  sanitizeText,
  smsAllowedOn,
  summarizeMemory,
} from "@/lib/flow/memory/model"
import { getFlowDailyPack } from "@/lib/flow/packs"

/** L129 — mémoire de Flow : « Pas maintenant » espacé, « Jamais » respecté, consignes, cerveau. */

const NOW = new Date("2026-12-01T08:00:00Z")
const day = (n: number) => new Date(NOW.getTime() + n * 86_400_000)
const words = getFlowDailyPack().topicWords
const labels = { profile: "Profil", rules: "Règles", never: "Refusé", worked: "Marché", notes: "Notes", topic: (k: string) => `T:${k}` }

describe("L129 — réponses aux propositions", () => {
  it("« Pas maintenant » écarte 7 jours, puis 14, puis 28", () => {
    let m = answerTopic(defaultMemory(), "ads", "later", NOW)
    expect(isTopicBlocked(m, "ads", day(6))).toBe(true)
    expect(isTopicBlocked(m, "ads", day(7))).toBe(false)
    m = answerTopic(m, "ads", "later", day(7))
    expect(isTopicBlocked(m, "ads", day(7 + 13))).toBe(true)
    expect(isTopicBlocked(m, "ads", day(7 + 14))).toBe(false)
    m = answerTopic(m, "ads", "later", day(21))
    expect(isTopicBlocked(m, "ads", day(21 + 27))).toBe(true)
    expect(isTopicBlocked(m, "ads", day(21 + 28))).toBe(false)
    m = answerTopic(m, "ads", "later", day(49))
    expect(m.topics.ads.laterCount).toBe(4)
    expect(isTopicBlocked(m, "ads", day(49 + 27))).toBe(true)
  })

  it("« Jamais » est définitif, retirable dans la mémoire", () => {
    const m = answerTopic(defaultMemory(), "ads", "never", NOW)
    expect(isTopicBlocked(m, "ads", day(3650))).toBe(true)
    const back = restoreTopic(m, "ads")
    expect(isTopicBlocked(back, "ads", NOW)).toBe(false)
  })

  it("« Oui » ne bloque pas le sujet", () => {
    expect(isTopicBlocked(answerTopic(defaultMemory(), "ads", "yes", NOW), "ads", NOW)).toBe(false)
  })
})

describe("L129 — consignes en texte libre (sans IA)", () => {
  it("« pas de SMS le dimanche » est reconnu et appliqué", () => {
    const r = parseRule("Pas de SMS le dimanche", words)
    expect(r).toMatchObject({ kind: "no_sms_day", day: 0 })
    const m = addRule(defaultMemory(), r!, NOW, "r1")
    expect(smsAllowedOn(m, 0)).toBe(false)
    expect(smsAllowedOn(m, 1)).toBe(true)
    expect(smsAllowedOn(removeRule(m, "r1"), 0)).toBe(true)
  })

  it("« plus de pub » écarte le sujet publicité ; une phrase quelconque reste une note", () => {
    const r = parseRule("Je ne veux plus de pub", words)
    expect(r).toMatchObject({ kind: "no_topic", topic: "ads" })
    const m = addRule(defaultMemory(), r!, NOW, "r1")
    expect(isTopicBlocked(m, "ads", NOW)).toBe(true)
    expect(isTopicBlocked(restoreTopic({ ...m, topics: { ads: { state: "never", at: NOW.toISOString(), laterCount: 0, until: null } } }, "ads"), "ads", NOW)).toBe(false)
    expect(parseRule("Je préfère travailler le matin", words)).toMatchObject({ kind: "note" })
  })

  it("e-mails et téléphones sont retirés, doublons ignorés", () => {
    expect(sanitizeText("écrire à jean@exemple.fr ou 06 12 34 56 78")).toBe("écrire à [retiré] ou [retiré]")
    const r = parseRule("pas de sms le dimanche", words)!
    const m = addRule(addRule(defaultMemory(), r, NOW, "a"), r, NOW, "b")
    expect(m.rules).toHaveLength(1)
  })
})

describe("L129 — calibrage, résumé et cerveau", () => {
  it("semaine de calibrage : jours 1 à 7 après l'activation", () => {
    const m = { ...defaultMemory(), enabled: true, activatedAt: "2026-12-01T07:00:00.000Z" }
    expect(calibrationDay(m, "2026-12-01")).toBe(1)
    expect(calibrationDay(m, "2026-12-07")).toBe(7)
    expect(calibrationDay(m, "2026-12-08")).toBeNull()
    expect(calibrationDay({ ...m, enabled: false }, "2026-12-02")).toBeNull()
  })

  it("le résumé hebdomadaire garde toutes les consignes et oublie les vieux résultats", () => {
    let m = addRule(defaultMemory(), parseRule("pas de SMS le dimanche", words)!, NOW, "r1")
    m = { ...m, outcomes: [{ key: "x", at: day(-100).toISOString(), text: "ancien" }, { key: "y", at: day(-1).toISOString(), text: "récent" }] }
    const s = summarizeMemory(m, NOW)
    expect(s.rules).toHaveLength(1)
    expect(s.outcomes.map((o) => o.text)).toEqual(["récent"])
    expect(summarizeMemory(s, day(3))).toBe(s)
  })

  it("le cerveau Markdown liste règles et refus, sans e-mail ni téléphone", () => {
    let m = addRule(defaultMemory(), parseRule("pas de SMS le dimanche", words)!, NOW, "r1")
    m = answerTopic(m, "ads", "never", NOW)
    m = { ...m, notes: "client fidèle: paul@ex.fr" }
    const md = renderBrain(m, "Je démarre", labels)
    expect(md).toContain("## Règles")
    expect(md).toContain("- pas de SMS le dimanche")
    expect(md).toContain("- T:ads")
    expect(md).not.toContain("paul@ex.fr")
  })

  it("une ligne stockée invalide ne casse rien", () => {
    const m = normalizeMemory({ rules: [{ id: 1 }, { id: "a", text: "x", kind: "no_sms_day" }], topics: { a: { state: "?" } }, briefTime: "99:00" } as never)
    expect(m.rules).toEqual([])
    expect(m.topics).toEqual({})
    expect(m.briefTime).toBe("08:00")
  })
})
