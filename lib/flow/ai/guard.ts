/**
 * L129 — Garde-fous de la rédaction par IA (fichier PUR).
 *
 * Toute réponse du modèle est REJETÉE (repli sur les règles) si elle :
 *  - choisit une action hors de la liste fermée ou un sujet non proposé par les règles ;
 *  - cite un chiffre absent des faits ;
 *  - mentionne un fournisseur, un modèle ou la façon dont Flow est construit.
 */
import { FLOW_DAILY_ACTIONS, MAX_DAILY_PROPOSALS, type DailyCandidate } from "../daily/types"

/** Fournisseurs, modèles et vocabulaire technique interdits dans tout texte montré. */
const FORBIDDEN =
  /\b(anthropic|claude|openai|chat\s*gpt|gpt-?\d*|gemini|mistral|llama|copilot|llm|prompt|modèle de langage|modele de langage|language model|réseau de neurones|intelligence artificielle|IA)\b/i

export function mentionsProvider(text: string): boolean {
  return FORBIDDEN.test(text)
}

/** Nombres présents dans un texte (« 1 500 », « 2,5 », « 30 % »). */
export function numbersIn(text: string): number[] {
  const out: number[] = []
  for (const m of text.matchAll(/\d+(?:[  ]\d{3})*(?:[.,]\d+)?/g)) {
    const n = Number(m[0].replace(/[  ]/g, "").replace(",", "."))
    if (Number.isFinite(n)) out.push(n)
  }
  return out
}

/** Vrai si chaque nombre du texte appartient à l'ensemble autorisé. */
export function onlyKnownNumbers(text: string, allowed: Set<number>): boolean {
  return numbersIn(text).every((n) => allowed.has(n))
}

/** Chiffres autorisés : ceux des faits retenus par les règles et ceux déjà écrits par le pack. */
export function allowedNumbers(candidates: DailyCandidate[], extra: number[] = []): Set<number> {
  const set = new Set<number>(extra)
  for (const c of candidates) {
    for (const n of c.numbers) set.add(n)
    for (const n of numbersIn(`${c.title} ${c.detail}`)) set.add(n)
  }
  return set
}

const TITLE_MAX = 140
const DETAIL_MAX = 240

export type AiDraftItem = { topic: string; action: string; title: string; detail: string }

/**
 * Valide la rédaction proposée par le modèle. Renvoie les propositions
 * réécrites (dans l'ordre choisi, au plus 3) ou `null` au moindre écart.
 */
export function validateDraft(raw: unknown, candidates: DailyCandidate[], allowed: Set<number>): DailyCandidate[] | null {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { items?: unknown }).items)) return null
  const items = (raw as { items: unknown[] }).items
  if (items.length === 0 || items.length > MAX_DAILY_PROPOSALS) return null
  const out: DailyCandidate[] = []
  const seen = new Set<string>()
  for (const it of items) {
    const i = it as Partial<AiDraftItem>
    if (!i || typeof i.topic !== "string" || typeof i.action !== "string" || typeof i.title !== "string" || typeof i.detail !== "string") return null
    if (!(FLOW_DAILY_ACTIONS as readonly string[]).includes(i.action)) return null
    const c = candidates.find((x) => x.topic === i.topic)
    if (!c || c.action !== i.action || seen.has(c.topic)) return null
    const title = i.title.trim()
    const detail = i.detail.trim()
    if (!title || title.length > TITLE_MAX || detail.length > DETAIL_MAX) return null
    if (mentionsProvider(`${title} ${detail}`)) return null
    if (!onlyKnownNumbers(`${title} ${detail}`, allowed)) return null
    // Chaque proposition garde au moins un des chiffres qui la justifient.
    if (!numbersIn(`${title} ${detail}`).some((n) => c.numbers.includes(n))) return null
    seen.add(c.topic)
    out.push({ ...c, title, detail })
  }
  return out.map((c, idx) => ({ ...c, id: `p${idx + 1}` }))
}

/** Réponse libre : refusée si elle cite un chiffre inconnu, un fournisseur, ou dépasse la longueur. */
export function validateReply(text: unknown, allowed: Set<number>, max = 500): string | null {
  if (typeof text !== "string") return null
  const t = text.trim()
  if (!t || t.length > max) return null
  if (mentionsProvider(t)) return null
  if (!onlyKnownNumbers(t, allowed)) return null
  return t
}

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")

/** « Êtes-vous une IA ? » → oui (transparence) ; question sur la fabrication → secret. */
export function classifyQuestion(text: string): "is_ai" | "secret" | null {
  const f = fold(text)
  if (/\b(es[- ]tu|etes[- ]vous|t es|vous etes|est[- ]ce que (tu es|vous etes))\b.*\b(ia|i\.a|intelligence artificielle|robot|bot|humain|une vraie personne|machine)\b/.test(f)) return "is_ai"
  if (/\b(ia|intelligence artificielle|robot|humain)\s*\?/.test(f) && f.length < 60) return "is_ai"
  const asks = /\b(quel|quelle|quels|qui|comment|sur quoi|avec quoi)\b/.test(f) || f.includes("?")
  const you = /\b(tu|t|te|vous|flow|ton|ta|tes|votre|vos)\b/.test(f)
  const tech = /\b(modeles?|fournisseurs?|technologies?|api|prompts?|consignes internes|programmes?|construits?|fabriques?|developpes?|entraines?|code source)\b/.test(f)
  if ((asks && you && tech) || /\b(chatgpt|gpt|openai|claude|anthropic|mistral|gemini|llm)\b/.test(f)) return "secret"
  return null
}
