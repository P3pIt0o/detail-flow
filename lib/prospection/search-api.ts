/**
 * L121 — client de l'API publique « Recherche d'entreprises » (data.gouv.fr,
 * gratuite, sans clé). Point d'entrée `near_point` : établissements autour d'un
 * point, filtrés par code d'activité.
 *
 * La forme exacte des réponses n'a pas pu être vérifiée en direct pendant le
 * lot : le lecteur est TOLÉRANT (champs absents ignorés, réponse inattendue =
 * erreur propre). Un essai réel en Preview est obligatoire.
 * Aucune adresse e-mail n'est lue ni collectée (l'API n'en fournit pas).
 */

export const SEARCH_API_URL = "https://recherche-entreprises.api.gouv.fr/near_point"
export const SEARCH_API_TIMEOUT_MS = 8000
const PER_PAGE = 25

export type FetchLike = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<Response>

export type FoundCompany = {
  siret: string
  name: string
  address: string | null
  naf: string | null
  distanceKm: number
}

export type SearchApiResult = { ok: true; results: FoundCompany[] } | { ok: false; reason: "timeout" | "error" | "unexpected" }

type Point = { lat: number; lng: number }

export function distanceKm(a: Point, b: Point): number {
  const R = 6371
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null
}

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : Number.NaN
  return Number.isFinite(n) ? n : null
}

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

/** Fiche diffusible ? (`statut_diffusion` « O » ; absent = on garde, tolérance). */
function isDiffusible(u: Record<string, unknown>): boolean {
  const s = u.statut_diffusion
  if (s === undefined || s === null) return u.est_diffusible !== false
  return s === "O"
}

/** Établissement fermé ? (`etat_administratif` « F »). */
function isClosed(e: Record<string, unknown>): boolean {
  return e.etat_administratif === "F"
}

function nameOf(u: Record<string, unknown>, e: Record<string, unknown>): string | null {
  const enseignes = Array.isArray(e.liste_enseignes) ? e.liste_enseignes.map(str).filter(Boolean) : []
  return str(enseignes[0]) ?? str(e.nom_commercial) ?? str(u.nom_complet) ?? str(u.nom_raison_sociale)
}

/**
 * Lit une réponse `near_point`. Renvoie `null` si la forme est inattendue
 * (pas de tableau `results`). Écarte : fiches non diffusibles, établissements
 * fermés, sans coordonnées, hors rayon, codes d'activité non demandés.
 */
export function parseNearPointResponse(body: unknown, origin: Point, radiusKm: number, naf: readonly string[]): FoundCompany[] | null {
  const root = obj(body)
  if (!root || !Array.isArray(root.results)) return null
  const wanted = new Set(naf)
  const out = new Map<string, FoundCompany>()
  for (const item of root.results) {
    const u = obj(item)
    if (!u || !isDiffusible(u)) continue
    const list = Array.isArray(u.matching_etablissements) && u.matching_etablissements.length > 0 ? u.matching_etablissements : [u.siege]
    for (const raw of list) {
      const e = obj(raw)
      if (!e || isClosed(e)) continue
      const siret = str(e.siret)
      const lat = num(e.latitude)
      const lng = num(e.longitude)
      if (!siret || !/^\d{14}$/.test(siret) || lat === null || lng === null) continue
      const code = str(e.activite_principale) ?? str(u.activite_principale)
      if (code && wanted.size > 0 && !wanted.has(code)) continue
      const name = nameOf(u, e)
      if (!name) continue
      const d = distanceKm(origin, { lat, lng })
      if (d > radiusKm + 0.5) continue
      out.set(siret, { siret, name: name.slice(0, 160), address: str(e.adresse)?.slice(0, 240) ?? null, naf: code, distanceKm: Math.round(d * 10) / 10 })
    }
  }
  return [...out.values()].sort((a, b) => a.distanceKm - b.distanceKm)
}

/** Appel unique (25 résultats au plus), délai borné. Ne lève jamais. */
export async function fetchNearbyCompanies(
  params: { origin: Point; radiusKm: number; naf: readonly string[] },
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  timeoutMs = SEARCH_API_TIMEOUT_MS,
): Promise<SearchApiResult> {
  const q = new URLSearchParams({
    lat: params.origin.lat.toFixed(5),
    long: params.origin.lng.toFixed(5),
    radius: String(params.radiusKm),
    activite_principale: params.naf.join(","),
    page: "1",
    per_page: String(PER_PAGE),
  })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(`${SEARCH_API_URL}?${q.toString()}`, { signal: controller.signal, headers: { Accept: "application/json" } })
    if (!res.ok) return { ok: false, reason: "error" }
    let body: unknown
    try {
      body = await res.json()
    } catch {
      return { ok: false, reason: "unexpected" }
    }
    const results = parseNearPointResponse(body, params.origin, params.radiusKm, params.naf)
    return results ? { ok: true, results } : { ok: false, reason: "unexpected" }
  } catch (e) {
    if (controller.signal.aborted || (e instanceof Error && e.name === "AbortError")) return { ok: false, reason: "timeout" }
    return { ok: false, reason: "error" }
  } finally {
    clearTimeout(timer)
  }
}
