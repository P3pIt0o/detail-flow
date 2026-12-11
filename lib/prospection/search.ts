import "server-only"

/**
 * L121 — « Trouver des pros près de chez moi ».
 * Ordre : cache 24 h de l'entreprise → point de départ (coordonnées
 * enregistrées, sinon géocodage de l'adresse) → limite d'appels (30 / heure)
 * → API Recherche d'entreprises. Ne lève jamais.
 */
import { geocodeAddress } from "@/lib/booking/travel"
import { fetchNearbyCompanies, type FetchLike, type FoundCompany } from "./search-api"
import { SEARCHES_PER_HOUR, TARGETS, isProspectTarget, isSearchRadius, type ProspectTarget, type SearchRadius } from "./targets"
import {
  findCachedResultBySiret,
  findCachedSearch,
  getCompanyOrigin,
  insertProspect,
  listProspectSirets,
  reserveSearchSlot,
  saveSearchResults,
} from "./store"

export type SearchDeps = {
  fetchImpl?: FetchLike
  geocode?: (address: string) => Promise<{ lat: number; lng: number } | null>
  now?: Date
}

export type SearchHit = FoundCompany & { inList: boolean }
export type SearchOutcome =
  | { ok: true; results: SearchHit[]; cached: boolean; note: string | null }
  | { ok: false; reason: "invalid" | "no_origin" | "rate_limited" | "unavailable" }

export const SEARCH_ERROR_LABELS: Record<"invalid" | "no_origin" | "rate_limited" | "unavailable", string> = {
  invalid: "Choix invalide.",
  no_origin: "Ajoutez l'adresse de votre entreprise dans les paramètres (onglet Déplacements) pour chercher autour de vous.",
  rate_limited: "Vous avez fait beaucoup de recherches en peu de temps. Réessayez dans une heure.",
  unavailable: "L'annuaire des entreprises ne répond pas pour le moment. Réessayez plus tard.",
}

export function searchKey(target: ProspectTarget, radius: SearchRadius): string {
  return `${target}:${radius}`
}

function withFlags(results: FoundCompany[], sirets: Set<string>): SearchHit[] {
  return results.map((r) => ({ ...r, inList: sirets.has(r.siret) }))
}

export async function searchPros(companyId: number, target: unknown, radius: unknown, deps: SearchDeps = {}): Promise<SearchOutcome> {
  if (!isProspectTarget(target) || !isSearchRadius(radius)) return { ok: false, reason: "invalid" }
  const now = deps.now ?? new Date()
  const def = TARGETS[target]
  const key = searchKey(target, radius)
  try {
    const cached = await findCachedSearch(companyId, key, now)
    if (cached) return { ok: true, results: withFlags(cached.results, await listProspectSirets(companyId)), cached: true, note: def.note ?? null }

    const origin = await getCompanyOrigin(companyId)
    let point = origin.lat !== null && origin.lng !== null ? { lat: origin.lat, lng: origin.lng } : null
    if (!point && origin.address) point = await (deps.geocode ?? geocodeAddress)(origin.address).catch(() => null)
    if (!point) return { ok: false, reason: "no_origin" }

    const slot = await reserveSearchSlot(companyId, key, now, SEARCHES_PER_HOUR)
    if (!slot) return { ok: false, reason: "rate_limited" }

    const api = await fetchNearbyCompanies({ origin: point, radiusKm: radius, naf: def.naf }, deps.fetchImpl)
    if (!api.ok) {
      console.error("[prospection] search_failed", { companyId, reason: api.reason })
      return { ok: false, reason: "unavailable" }
    }
    const results = def.nameFilter ? api.results.filter((r) => def.nameFilter!.test(r.name)) : api.results
    await saveSearchResults(companyId, slot, results)
    return { ok: true, results: withFlags(results, await listProspectSirets(companyId)), cached: false, note: def.note ?? null }
  } catch (e) {
    void e
    console.error("[prospection] search_error", { companyId })
    return { ok: false, reason: "unavailable" }
  }
}

/**
 * « Ajouter à ma liste » : les données viennent d'une recherche RÉCENTE de
 * l'entreprise (jamais du navigateur, jamais d'une autre entreprise).
 */
export async function addFromSearch(companyId: number, siret: unknown, now: Date = new Date()): Promise<{ ok: true; id: number } | { ok: false; reason: "not_found" | "duplicate" }> {
  if (typeof siret !== "string" || !/^\d{14}$/.test(siret)) return { ok: false, reason: "not_found" }
  const hit = await findCachedResultBySiret(companyId, siret, now)
  if (!hit) return { ok: false, reason: "not_found" }
  const target = hit.queryKey.split(":")[0]
  const id = await insertProspect(companyId, {
    name: hit.result.name,
    target: isProspectTarget(target) ? target : null,
    siret: hit.result.siret,
    address: hit.result.address,
  })
  return id ? { ok: true, id } : { ok: false, reason: "duplicate" }
}
