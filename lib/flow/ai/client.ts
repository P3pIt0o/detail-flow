/**
 * L129 — Appel du modèle de rédaction de Flow, CÔTÉ SERVEUR uniquement, par
 * `fetch` (aucune dépendance). Sans clé : aucun appel, Flow suit ses règles.
 * La clé n'est jamais lue ailleurs, jamais envoyée au navigateur ni journalisée.
 */

export type FetchLike = (url: string, init: RequestInit) => Promise<Pick<Response, "ok" | "json">>

export type AiEnv = Record<string, string | undefined>

export const DEFAULT_FLOW_MODEL = "claude-haiku-5-5"
export const DEFAULT_MAX_DAILY_TURNS = 10
const ENDPOINT = "https://api.anthropic.com/v1/messages"
const TIMEOUT_MS = 15_000

export function aiConfigured(env: AiEnv = process.env): boolean {
  return Boolean(env.ANTHROPIC_API_KEY?.trim())
}

/** Échanges libres par jour et par entreprise (FLOW_MAX_DAILY_TURNS, défaut 10, 0 = aucun). */
export function maxDailyTurns(env: AiEnv = process.env): number {
  const n = Number.parseInt(env.FLOW_MAX_DAILY_TURNS ?? "", 10)
  return Number.isInteger(n) && n >= 0 ? Math.min(n, 100) : DEFAULT_MAX_DAILY_TURNS
}

export function flowModel(env: AiEnv = process.env): string {
  const m = env.FLOW_MODEL?.trim()
  return m && /^[\w.-]{3,80}$/.test(m) ? m : DEFAULT_FLOW_MODEL
}

export type AskModel = (system: string, user: string) => Promise<string | null>

/** Fabrique la fonction d'appel ; `null` sans clé. Ne lève jamais : toute erreur → `null`. */
export function modelCaller(env: AiEnv = process.env, fetchImpl: FetchLike = fetch as unknown as FetchLike): AskModel | null {
  const key = env.ANTHROPIC_API_KEY?.trim()
  if (!key) return null
  const model = flowModel(env)
  return async (system, user) => {
    try {
      const res = await fetchImpl(ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model, max_tokens: 700, system, messages: [{ role: "user", content: user }] }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (!res.ok) {
        // Code HTTP seul (jamais le corps) : rend visible un nom de modèle ou une clé invalides.
        console.error("[flow] redaction_refusee", { status: (res as { status?: number }).status ?? null })
        return null
      }
      const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> }
      const text = (data.content ?? [])
        .filter((c) => c?.type === "text" && typeof c.text === "string")
        .map((c) => c.text)
        .join("")
      return text.trim() || null
    } catch {
      console.error("[flow] redaction_indisponible")
      return null
    }
  }
}

/** Extrait le premier objet JSON d'une réponse texte (null si absent ou invalide). */
export function parseJsonObject(text: string | null): unknown {
  if (!text) return null
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}
