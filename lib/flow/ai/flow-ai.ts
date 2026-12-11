/**
 * L129 — Rédaction du point du jour et réponses libres (orchestration PURE :
 * l'appel au modèle est injecté). Toute réponse non conforme → règles.
 */
import { addRule, parseRule, sanitizeText, type FlowMemory } from "../memory/model"
import type { DailyCandidate, FlowDailyPack } from "../daily/types"
import { parseJsonObject, type AskModel } from "./client"
import { allowedNumbers, classifyQuestion, validateDraft, validateReply } from "./guard"
import { chatPrompt, dailyPrompt, systemPrompt } from "./prompts"

/**
 * Réécrit les propositions du jour avec le modèle. `null` si aucune clé, si
 * l'appel échoue ou si la réponse est rejetée (action hors liste, chiffre
 * inventé, mention d'un fournisseur) : l'appelant garde alors les règles.
 */
export async function draftWithAi(
  input: { brain: string; candidates: DailyCandidate[] },
  ask: AskModel | null,
  pack: FlowDailyPack,
): Promise<DailyCandidate[] | null> {
  if (!ask || input.candidates.length === 0) return null
  const raw = parseJsonObject(await ask(systemPrompt(pack), dailyPrompt({ brain: sanitizeText(input.brain), candidates: input.candidates })))
  return validateDraft(raw, input.candidates, allowedNumbers(input.candidates))
}

export type FreeTextResult = { reply: string; memory: FlowMemory; usedAi: boolean }

/**
 * Message libre du pro : « êtes-vous une IA ? » → oui ; question sur la
 * fabrication → secret ; consigne reconnue par règles → mémorisée ; sinon le
 * modèle répond (si clé) et la consigne utile est gardée, sinon notée telle quelle.
 */
export async function handleFreeText(
  input: { text: string; memory: FlowMemory; brain: string; now: Date; newId: () => string; knownNumbers?: number[] },
  ask: AskModel | null,
  pack: FlowDailyPack,
): Promise<FreeTextResult> {
  const text = input.text.trim().slice(0, 500)
  const m = input.memory
  if (text.length < 3) return { reply: pack.answers.tooShort, memory: m, usedAi: false }
  const kind = classifyQuestion(text)
  if (kind === "is_ai") return { reply: pack.answers.isAi, memory: m, usedAi: false }
  if (kind === "secret") return { reply: pack.answers.secret, memory: m, usedAi: false }

  const rule = parseRule(text, pack.topicWords)
  if (!rule) return { reply: pack.answers.tooShort, memory: m, usedAi: false }
  if (rule.kind !== "note") {
    return { reply: pack.answers.ruleSaved(rule.text), memory: addRule(m, rule, input.now, input.newId()), usedAi: false }
  }
  if (ask) {
    const raw = parseJsonObject(await ask(systemPrompt(pack), chatPrompt({ brain: sanitizeText(input.brain), message: sanitizeText(text) }))) as {
      reply?: unknown
      remember?: unknown
    } | null
    const allowed = new Set<number>([...(input.knownNumbers ?? []), ...numbersOf(text), ...numbersOf(input.brain)])
    const reply = raw ? validateReply(raw.reply, allowed) : null
    if (reply) {
      const remember = typeof raw?.remember === "string" ? validateReply(raw.remember, allowed, 200) : null
      const next = remember ? addRule(m, { text: sanitizeText(remember), kind: "note" }, input.now, input.newId()) : m
      return { reply, memory: next, usedAi: true }
    }
  }
  return { reply: pack.answers.noted, memory: addRule(m, rule, input.now, input.newId()), usedAi: false }
}

function numbersOf(s: string): number[] {
  return (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map((x) => Number(x.replace(",", "."))).filter(Number.isFinite)
}
