import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ db: {} }))

import { bucketCents, bucketPercent } from "@/lib/flow/daily/facts"
import { doneItem } from "@/lib/flow/daily/point"
import { getFlowDailyPack } from "@/lib/flow/packs"
import { detailingPractices } from "@/lib/flow/packs/detailing/daily"
import { sanitizeText } from "@/lib/flow/memory/model"
import questions from "@/lib/flow/packs/detailing/questions-frequentes.json"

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
  it("les notifications clients passent AVANT le point du jour", () => {
    const src = read("app/api/cron/notifications/route.ts")
    expect(src.indexOf("processDueNotifications(now)")).toBeGreaterThan(-1)
    expect(src.indexOf("processDueNotifications(now)")).toBeLessThan(src.indexOf("runFlowDailyPass(now)"))
  })

  it("l'affichage d'une page crée le point en mode passif (sans envoi ni modèle)", () => {
    expect(read("lib/flow/daily/service.ts")).toMatch(/loadDailyView[\s\S]*passive: true/)
  })
})
