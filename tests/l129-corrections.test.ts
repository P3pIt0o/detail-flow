import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: {} }))

import { bucketCents, bucketPercent } from "@/lib/flow/daily/facts"
import { doneItem, smsHeadline } from "@/lib/flow/daily/point"
import { PASSIVE_SOURCE, pointClaim } from "@/lib/flow/daily/service"
import type { DailyPoint } from "@/lib/flow/daily/types"
import { getFlowDailyPack } from "@/lib/flow/packs"
import { detailingPractices } from "@/lib/flow/packs/detailing/daily"
import { sanitizeText } from "@/lib/flow/memory/model"
import questions from "@/lib/flow/packs/detailing/questions-frequentes.json"
import type { DailyFacts } from "@/lib/flow/daily/types"

const facts = (over: Partial<DailyFacts>): DailyFacts => ({
  today: "2026-12-01", weekday: 2, month: 12, visits7: null, bookingClicks7: null, bookings7: 5, bookingsPrev7: 5,
  completed7: 0, completedTotal: 30, reviewCandidates: 0, abandonedPayments30: 0, depositPercent: null,
  regionDepositMedian: null, emptyDay: null, emptyDays7: 0, formerClients: 0, pendingFollowups: 0, followupsSent24h: 0,
  servicePrice: null, longerService: null, surchargeIssues: 0, debriefIssues30: 0, serviceCount: 3, mobile: false,
  stage: "regular", partnersChannel: false, city: "Lyon", businessName: "Ent A", ...over,
})

/** L129 — corrections après relecture (boucle 1). */

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
const pack = getFlowDailyPack()

describe("L129 — médiane régionale : jamais la valeur exacte d'un concurrent", () => {
  it("acompte arrondi à la tranche de 5 points, prix à la tranche de 5 €", () => {
    expect(bucketPercent(33)).toBe(35)
    expect(bucketPercent(32)).toBe(30)
    expect(bucketPercent(1)).toBe(5)
    expect(bucketCents(9340)).toBe(9500)
    expect(bucketCents(9240)).toBe(9000)
    expect(bucketCents(120)).toBe(500)
  })

  it("le texte dit « environ » devant les deux valeurs régionales (acompte, prix)", () => {
    const f = facts({
      abandonedPayments30: 4,
      depositPercent: 50,
      regionDepositMedian: 30,
      servicePrice: { name: "Intérieur", priceEuros: 150, medianEuros: 100 },
    })
    const deposit = pack.topics.abandoned_payments.texts(f).detail
    expect(deposit).toContain("environ 30 %")
    const price = pack.topics.price_check.texts(f).detail
    expect(price).toContain("environ 100 €")
  })
})

describe("L129 — relances : le point ne s'attribue pas un envoi qu'il n'a pas fait", () => {
  it("le texte dit « automatiquement … ces dernières 24 h », pas « vous l'avez autorisé »", () => {
    const t = doneItem("followups", 2, pack)?.text ?? ""
    expect(t).toContain("automatiquement")
    expect(t).toContain("dernières 24 h")
    expect(t).not.toContain("vous l'avez autorisé")
  })
})

describe("L129 — aucun texte affiché ne promet un module absent", () => {
  const PROMISE = /je vous prépare la campagne|je suis le coût|coût d'une réservation|chaque lundi|paniers? abandonnés?|concurrents?|Meta Ads|\bL\d{2,3}\b/i

  it("questions retenues, conseils, fiches et guide publicité", () => {
    const texts = [
      ...pack.questions.map((q) => `${q.question} ${q.answer}`),
      ...detailingPractices.tips.map((t) => JSON.stringify(t)),
      ...detailingPractices.sheets.map((s) => JSON.stringify(s)),
      detailingPractices.ads.title,
      ...detailingPractices.ads.steps,
      detailingPractices.ads.note,
    ]
    for (const t of texts) expect(t).not.toMatch(PROMISE)
  })

  it("une question liée à un module non livré (action « Lxxx ») n'est retenue qu'avec une réponse réécrite", () => {
    const bank = questions.questions as Array<{ rang: number; action?: string; flow_dit: string }>
    const blocked = bank.filter((q) => /\bL\d{2,3}\b/.test(q.action ?? ""))
    expect(blocked.length).toBeGreaterThan(0)
    for (const b of blocked) {
      const kept = pack.questions.find((q) => q.id === `faq-${b.rang}`)
      if (kept) expect(kept.answer).not.toBe(b.flow_dit)
    }
  })
})

describe("L129 — texte libre envoyé à la rédaction", () => {
  it("e-mails et numéros de téléphone retirés", () => {
    const s = sanitizeText("Rappeler Mme X au 06 12 34 56 78 ou x.client@mail.fr demain")
    expect(s).not.toMatch(/06 12|@mail/)
    expect(s).toContain("[retiré]")
  })
})

describe("L129 — cron et affichage", () => {
  it("la route cron des notifications a maxDuration = 60 (comme les autres crons)", () => {
    const src = read("app/api/cron/notifications/route.ts")
    expect(src).toMatch(/export const maxDuration = 60\b/)
  })

  it("les notifications clients passent AVANT le point du jour", () => {
    const src = read("app/api/cron/notifications/route.ts")
    expect(src.indexOf("processDueNotifications(now)")).toBeGreaterThan(-1)
    expect(src.indexOf("processDueNotifications(now)")).toBeLessThan(src.indexOf("runFlowDailyPass(now)"))
  })

  it("l'affichage d'une page crée le point en mode passif (sans envoi ni modèle)", () => {
    expect(read("lib/flow/daily/service.ts")).toMatch(/loadDailyView[\s\S]*passive: true/)
  })
})

describe("L129 — un affichage avant le cron ne prive pas le point de ses envois ni de sa rédaction", () => {
  const point = (answered: boolean) =>
    ({
      day: "2026-11-30",
      proposals: [{ id: "p1", topic: "review_requests", answer: answered ? "yes" : null }],
      done: [],
    }) as unknown as DailyPoint

  it("aucun point : l'affichage comme le cron le créent", () => {
    expect(pointClaim(null, true)).toBe("claim")
    expect(pointClaim(null, false)).toBe("claim")
  })

  it("point provisoire (créé par un affichage) : le cron le reprend", () => {
    expect(pointClaim({ point: point(false), source: PASSIVE_SOURCE }, false)).toBe("promote")
  })

  it("point provisoire : un nouvel affichage ne le reprend pas", () => {
    expect(pointClaim({ point: point(false), source: PASSIVE_SOURCE }, true)).toBe("existing")
  })

  it("point provisoire auquel le pro a déjà répondu : le cron garde sa version", () => {
    expect(pointClaim({ point: point(true), source: PASSIVE_SOURCE }, false)).toBe("existing")
  })

  it("point déjà fait par le cron (règles ou rédigé) : jamais refait", () => {
    expect(pointClaim({ point: point(false), source: "rules" }, false)).toBe("existing")
    expect(pointClaim({ point: point(false), source: "ai" }, false)).toBe("existing")
    expect(pointClaim({ point: point(false), source: "rules" }, true)).toBe("existing")
  })

  it("le mode passif s'arrête avant toute écriture de mémoire, tout envoi et tout appel au modèle", () => {
    const src = read("lib/flow/daily/service.ts")
    const body = src.slice(src.indexOf("export async function ensureDailyPoint"), src.indexOf("export type DailyView"))
    const stop = body.indexOf("if (o.passive) return")
    expect(stop).toBeGreaterThan(-1)
    for (const call of ["sendReviewRequests(", "saveMemory(", "draftWithAi(", "writePoint("]) {
      expect(body.indexOf(call)).toBeGreaterThan(stop)
    }
  })
})

describe("L129 — SMS : rien à annoncer si le pro a déjà répondu au point", () => {
  const p = (answers: (string | null)[], over: Partial<DailyPoint> = {}) =>
    ({
      day: "2026-11-30",
      proposals: answers.map((answer, i) => ({ id: `p${i}`, topic: "review_requests", title: `Proposition ${i}`, answer })),
      done: [],
      calibration: null,
      quiet: false,
      ...over,
    }) as unknown as DailyPoint

  it("toutes les propositions déjà répondues dans l'admin : pas de SMS", () => {
    expect(smsHeadline(p(["yes", "later"]))).toBeNull()
    expect(smsHeadline(p(["no"], { done: [{ topic: "review_requests", text: "Fait" }] as DailyPoint["done"], calibration: "Question" }))).toBeNull()
  })

  it("réponse partielle : le SMS annonce la première proposition encore en attente", () => {
    expect(smsHeadline(p(["yes", null]))).toBe("Proposition 1")
  })

  it("aucune réponse : comportement inchangé", () => {
    expect(smsHeadline(p([null, null]))).toBe("Proposition 0")
  })
})

describe("L129 — banques JSON : la copie du pack est celle de la fiche, aux seules retouches de relecture près (D10)", () => {
  const fiche = (name: string) => read(`docs/lots/L129-medias/${name}`)
  const pack = (name: string) => JSON.parse(read(`lib/flow/packs/detailing/${name}`))

  it("conseils-techniques.json : identique", () => {
    expect(pack("conseils-techniques.json")).toEqual(JSON.parse(fiche("conseils-techniques.json")))
  })

  it("questions-frequentes.json : seule la question « cartes cadeaux » (module absent) est retirée", () => {
    const src = JSON.parse(fiche("questions-frequentes.json"))
    const expected = { ...src, questions: src.questions.filter((q: { rang: number }) => q.rang !== 27) }
    expect(src.questions.find((q: { rang: number }) => q.rang === 27)?.action).toBe("cartes cadeaux")
    expect(pack("questions-frequentes.json")).toEqual(expected)
  })

  it("referentiel-prestations.json : seul le prix cité « 15 à 30 € » est retiré", () => {
    const src = fiche("referentiel-prestations.json")
    const before = "poils d'animaux (souvent 15 à 30 € cités)"
    expect(src).toContain(before)
    expect(pack("referentiel-prestations.json")).toEqual(JSON.parse(src.replace(before, "poils d'animaux")))
  })
})
