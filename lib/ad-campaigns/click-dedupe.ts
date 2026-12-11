/**
 * L100 — dédoublonnage du compteur public d'ouvertures du lien de campagne.
 * Une même adresse (IP) + un même code ne compte qu'une fois par fenêtre de 30 minutes.
 * Mémoire du processus : protection de base (best effort en serverless), jamais de donnée stockée en base.
 * L'IP n'est conservée qu'en mémoire, sous forme d'une clé courte, et expire avec la fenêtre.
 */

export const CLICK_DEDUPE_WINDOW_MS = 30 * 60 * 1000
const MAX_ENTRIES = 5000

const seen = new Map<string, number>()

/** Renvoie true si cette ouverture doit être comptée, false si c'est un doublon dans la fenêtre. */
export function shouldCountCampaignClick(
  companyId: number,
  ip: string,
  code: unknown,
  now = Date.now(),
): boolean {
  if (typeof code !== "string") return false
  const key = `${companyId}|${ip.slice(0, 64)}|${code.trim().slice(0, 64)}`
  const last = seen.get(key)
  if (last !== undefined && now - last < CLICK_DEDUPE_WINDOW_MS) return false

  if (seen.size >= MAX_ENTRIES) {
    for (const [k, t] of seen) if (now - t >= CLICK_DEDUPE_WINDOW_MS) seen.delete(k)
    if (seen.size >= MAX_ENTRIES) seen.clear()
  }
  seen.set(key, now)
  return true
}

/** Clé de dédoublonnage tirée des en-têtes de la requête (lue ici, jamais stockée ni journalisée). */
export function dedupeSourceFromHeaders(headers: Headers): string {
  return (headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "unknown"
}

/** Pour les tests uniquement. */
export function resetCampaignClickDedupe() {
  seen.clear()
}
