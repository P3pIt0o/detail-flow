import { describe, expect, it, vi } from "vitest"
import { defaultMemory } from "@/lib/flow/memory/model"
import { planDaily } from "@/lib/flow/daily/point"
import { getFlowDailyPack } from "@/lib/flow/packs"
import { aiConfigured, maxDailyTurns, flowModel, modelCaller, type FetchLike } from "@/lib/flow/ai/client"
import { classifyQuestion, mentionsProvider } from "@/lib/flow/ai/guard"
import { draftWithAi, handleFreeText } from "@/lib/flow/ai/flow-ai"
import { systemPrompt, dailyPrompt } from "@/lib/flow/ai/prompts"
import type { DailyFacts } from "@/lib/flow/daily/types"

/** L129 — IA simulée : liste fermée, chiffres vérifiés, secret de fabrication, sans clé → règles. */

const NOW = new Date("2026-12-01T08:00:00Z")
const pack = getFlowDailyPack()
const mem = { ...defaultMemory(), enabled: true, activatedAt: "2026-11-01T07:00:00.000Z" }
const f: DailyFacts = {
  today: "2026-12-01", weekday: 2, month: 12, visits7: 40, bookingClicks7: 6, bookings7: 1, bookingsPrev7: 2, completed7: 0, completedTotal: 30,
  reviewCandidates: 0, abandonedPayments30: 4, depositPercent: 50, regionDepositMedian: 30, emptyDay: null, emptyDays7: 0, formerClients: 0,
  pendingFollowups: 0, followupsSent24h: 0, servicePrice: null, longerService: null, surchargeIssues: 0, debriefIssues30: 0, serviceCount: 3,
  mobile: false, stage: "regular", partnersChannel: false, city: null, businessName: "Ent A",
}
const candidates = planDaily(f, mem, { reviews: false, followups: false }, pack, NOW).all
const reply = (o: unknown) => async () => JSON.stringify(o)

describe("L129 — rédaction du point du jour", () => {
  it("réponse conforme : propositions réécrites, sujets et actions conservés", async () => {
    const out = await draftWithAi(
      { brain: "", candidates },
      reply({ items: [{ topic: "low_conversion", action: "open_screen", title: "40 visites, 1 seule réservation.", detail: "6 clics sur Réserver : on regarde vos créneaux ?" }] }),
      pack,
    )
    expect(out).toHaveLength(1)
    expect(out![0]).toMatchObject({ id: "low_conversion", topic: "low_conversion", href: "/admin/parametres?tab=hours" })
  })

  it("action hors liste → rejet (repli sur les règles)", async () => {
    const out = await draftWithAi(
      { brain: "", candidates },
      reply({ items: [{ topic: "abandoned_payments", action: "change_deposit", title: "4 paiements abandonnés.", detail: "Je baisse votre acompte à 30 %." }] }),
      pack,
    )
    expect(out).toBeNull()
  })

  it("chiffre inventé → rejet", async () => {
    const out = await draftWithAi(
      { brain: "", candidates },
      reply({ items: [{ topic: "abandoned_payments", action: "open_screen", title: "4 paiements abandonnés.", detail: "Passez à 20 % d'acompte." }] }),
      pack,
    )
    expect(out).toBeNull()
  })

  it("mention d'un fournisseur ou d'un modèle → rejet", async () => {
    const out = await draftWithAi(
      { brain: "", candidates },
      reply({ items: [{ topic: "abandoned_payments", action: "open_screen", title: "4 paiements abandonnés.", detail: "Analyse faite par Claude." }] }),
      pack,
    )
    expect(out).toBeNull()
    expect(mentionsProvider("Je suis une IA")).toBe(true)
    expect(mentionsProvider("J'ai préparé le message")).toBe(false)
  })

  it("réponse illisible ou appel en échec → null ; sans clé, aucun appel", async () => {
    expect(await draftWithAi({ brain: "", candidates }, async () => "pas de json", pack)).toBeNull()
    expect(await draftWithAi({ brain: "", candidates }, async () => null, pack)).toBeNull()
    expect(await draftWithAi({ brain: "", candidates }, null, pack)).toBeNull()
    const fetchImpl = vi.fn()
    expect(modelCaller({}, fetchImpl as unknown as FetchLike)).toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(aiConfigured({})).toBe(false)
  })

  it("le modèle ne reçoit aucun nom de client, e-mail ni téléphone", () => {
    const p = dailyPrompt({ brain: "## Notes\n[retiré]", candidates })
    expect(p).not.toMatch(/@|\d{2} \d{2} \d{2} \d{2}/)
    expect(systemPrompt(pack)).toContain("tu réponds oui")
  })

  it("appel réel simulé : en-têtes serveur, modèle léger par défaut, texte extrait", async () => {
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      expect(body.model).toBe("claude-haiku-5-5")
      expect((init.headers as Record<string, string>)["x-api-key"]).toBe("k")
      return { ok: true, json: async () => ({ content: [{ type: "text", text: "bonjour" }] }) }
    })
    const ask = modelCaller({ ANTHROPIC_API_KEY: "k" }, fetchImpl as unknown as FetchLike)
    expect(await ask!("s", "u")).toBe("bonjour")
    const failing = modelCaller({ ANTHROPIC_API_KEY: "k" }, (async () => ({ ok: false, json: async () => ({}) })) as unknown as FetchLike)
    expect(await failing!("s", "u")).toBeNull()
  })

  it("réglages : limite d'échanges (défaut 10) et modèle", () => {
    expect(maxDailyTurns({})).toBe(10)
    expect(maxDailyTurns({ FLOW_MAX_DAILY_TURNS: "3" })).toBe(3)
    expect(maxDailyTurns({ FLOW_MAX_DAILY_TURNS: "x" })).toBe(10)
    expect(flowModel({ FLOW_MODEL: "autre-modele" })).toBe("autre-modele")
  })
})

describe("L129 — échanges libres", () => {
  const base = { memory: mem, brain: "", now: NOW, newId: () => "r1" }

  it("« Êtes-vous une IA ? » → oui ; question sur la fabrication → secret", async () => {
    const ask = vi.fn()
    expect((await handleFreeText({ ...base, text: "Est-ce que tu es une IA ?" }, ask, pack)).reply).toBe(pack.answers.isAi)
    expect((await handleFreeText({ ...base, text: "Quel modèle tu utilises ?" }, ask, pack)).reply).toBe(pack.answers.secret)
    expect((await handleFreeText({ ...base, text: "tu tournes sur ChatGPT ?" }, ask, pack)).reply).toBe(pack.answers.secret)
    expect(ask).not.toHaveBeenCalled()
    expect(classifyQuestion("comment ça marche la relance ?")).toBeNull()
  })

  it("consigne reconnue par règles, mémorisée sans appel au modèle", async () => {
    const ask = vi.fn()
    const r = await handleFreeText({ ...base, text: "pas de SMS le dimanche" }, ask, pack)
    expect(r.reply).toMatch(/C'est noté/)
    expect(r.memory.rules[0]).toMatchObject({ kind: "no_sms_day", day: 0 })
    expect(ask).not.toHaveBeenCalled()
  })

  it("sans clé : la demande est notée telle quelle", async () => {
    const r = await handleFreeText({ ...base, text: "Je veux plus de clients pros" }, null, pack)
    expect(r.reply).toBe(pack.answers.noted)
    expect(r.memory.rules[0]).toMatchObject({ kind: "note", text: "Je veux plus de clients pros" })
  })

  it("avec le modèle : réponse vérifiée ; réponse non conforme → repli", async () => {
    const ok = await handleFreeText({ ...base, text: "Je veux plus de clients pros" }, reply({ reply: "Bonne idée : je vous proposerai des pros.", remember: "Veut des clients pros" }), pack)
    expect(ok.usedAi).toBe(true)
    expect(ok.memory.rules[0].text).toBe("Veut des clients pros")
    const bad = await handleFreeText({ ...base, text: "Je veux plus de clients pros" }, reply({ reply: "Selon Claude, 42 % des pros…", remember: null }), pack)
    expect(bad.usedAi).toBe(false)
    expect(bad.reply).toBe(pack.answers.noted)
  })
})
