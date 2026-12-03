/**
 * L126 — Flow trouve des prospects pros autour du pro (code générique, sans mot
 * du métier : catégories et requêtes viennent du pack).
 *
 * Recherche « Text Search » de Google Places API (New) côté serveur UNIQUEMENT
 * (clé jamais renvoyée au navigateur), fetch injectable (tests sans réseau),
 * délai borné. Une place du quota quotidien est réservée AVANT l'appel : un échec
 * Google compte. Rien n'est envoyé à personne : les prospects sont seulement
 * ajoutés au CRM du tenant.
 */

import { distanceKm, type FetchLike, type Point } from "./tour"

export const PROSPECT_RADII_KM = [10, 20, 30, 50] as const
export const DEFAULT_RADIUS_KM = 20
export const MAX_RADIUS_KM = 50
/** Relance proposée N jours après « Contacté » (fiche). */
export const PROSPECT_FOLLOW_UP_DAYS = 3
/** Liste « Mes prospects Flow » : les plus récents. */
export const PROSPECT_LIST_LIMIT = 50
const RESULTS_CAP = 20

/** Statuts du CRM existant que le pro peut choisir depuis Flow. */
export const PROSPECT_STATUSES = ["CONTACTED", "APPOINTMENT_BOOKED", "CLIENT", "LOST"] as const
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number]
export function isProspectStatus(v: unknown): v is ProspectStatus {
  return typeof v === "string" && (PROSPECT_STATUSES as readonly string[]).includes(v)
}

export const PROSPECT_ERRORS = {
  disabled: "La recherche de prospects n'est pas encore activée.",
  quota: (max: number) => `Vous avez fait vos ${max} recherches du jour. Revenez demain.`,
  noAddress: "Ajoutez votre adresse de départ pour chercher autour de vous.",
  notReady: "Flow est en cours d'installation. Réessayez dans quelques minutes.",
  failed: "La recherche n'a pas abouti. Réessayez un peu plus tard.",
  denied: "Flow n'est pas disponible avec votre formule.",
  notAllowed: "Vous avez retiré l'autorisation « Prospection » à Flow. Réactivez-la dans vos réponses au questionnaire.",
  unknownCategory: "Choisissez un type d'entreprise.",
  notFound: "Prospect introuvable.",
} as const

/** Rayon borné 1–50 km ; valeur absente ou invalide → 20 km. */
export function clampRadiusKm(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : Number.NaN
  if (!Number.isFinite(n)) return DEFAULT_RADIUS_KM
  return Math.min(MAX_RADIUS_KM, Math.max(1, Math.round(n)))
}

/** Résultats par recherche (FLOW_PLACES_MAX_RESULTS, défaut 20, plafonné à 20). */
export function placesMaxResults(env: Record<string, string | undefined> = process.env): number {
  const n = Number.parseInt(env.FLOW_PLACES_MAX_RESULTS ?? "", 10)
  return Number.isInteger(n) && n >= 1 ? Math.min(n, RESULTS_CAP) : RESULTS_CAP
}

/** Recherches par jour et par entreprise (FLOW_PLACES_MAX_PER_DAY, défaut 3, 0 = désactivé). */
export function placesMaxPerDay(env: Record<string, string | undefined> = process.env): number {
  const n = Number.parseInt(env.FLOW_PLACES_MAX_PER_DAY ?? "", 10)
  return Number.isInteger(n) && n >= 0 ? n : 3
}

export type FoundPlace = {
  placeId: string
  name: string
  address: string | null
  city: string | null
  phone: string | null
  website: string | null
  lat: number
  lng: number
}

export type FoundProspect = FoundPlace & { distanceKm: number }

const clean = (v: unknown, max = 200): string | null => {
  if (typeof v !== "string") return null
  const s = v.replace(/\s+/g, " ").trim().slice(0, max)
  return s || null
}

/** Site web : http(s) seulement (jamais un autre schéma affiché comme lien). */
export function safeWebsite(v: unknown): string | null {
  const s = clean(v, 300)
  if (!s) return null
  try {
    const u = new URL(s)
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null
  } catch {
    return null
  }
}

function cityOf(p: { addressComponents?: { longText?: string; types?: string[] }[]; formattedAddress?: string }): string | null {
  const locality = p.addressComponents?.find((c) => c.types?.includes("locality"))?.longText
  if (clean(locality)) return clean(locality)
  const m = /\b\d{5}\s+([^,]+)/.exec(p.formattedAddress ?? "")
  return m ? clean(m[1]) : null
}

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.addressComponents",
  "places.location",
  "places.nationalPhoneNumber",
  "places.websiteUri",
].join(",")

/** Appel Google Places « searchText » avec biais circulaire. null sur toute erreur ou au-delà du délai. */
export async function fetchPlaces(o: {
  key: string
  query: string
  center: Point
  radiusKm: number
  max: number
  fetchImpl?: FetchLike
  timeoutMs?: number
}): Promise<FoundPlace[] | null> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), o.timeoutMs ?? 6000)
  try {
    const res = await (o.fetchImpl ?? fetch)("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": o.key, "X-Goog-FieldMask": FIELD_MASK },
      body: JSON.stringify({
        textQuery: o.query,
        languageCode: "fr",
        regionCode: "FR",
        pageSize: o.max,
        locationBias: {
          circle: { center: { latitude: o.center.lat, longitude: o.center.lng }, radius: Math.min(o.radiusKm, MAX_RADIUS_KM) * 1000 },
        },
      }),
      signal: ctrl.signal,
      cache: "no-store",
    })
    if (!res.ok) {
      // Diagnostic sans la clé : statut et début de la réponse de Google (API non activée, clé restreinte, facturation…).
      console.error("[flow] recherche Google Places refusée", res.status, (await res.text().catch(() => "")).slice(0, 300))
      return null
    }
    const json = (await res.json()) as {
      places?: {
        id?: string
        displayName?: { text?: string }
        formattedAddress?: string
        addressComponents?: { longText?: string; types?: string[] }[]
        location?: { latitude?: number; longitude?: number }
        nationalPhoneNumber?: string
        websiteUri?: string
      }[]
    }
    const out: FoundPlace[] = []
    for (const p of json.places ?? []) {
      const placeId = clean(p.id, 300)
      const name = clean(p.displayName?.text, 120)
      const lat = p.location?.latitude
      const lng = p.location?.longitude
      if (!placeId || !name || typeof lat !== "number" || typeof lng !== "number") continue
      out.push({
        placeId,
        name,
        address: clean(p.formattedAddress),
        city: cityOf(p),
        phone: clean(p.nationalPhoneNumber, 40),
        website: safeWebsite(p.websiteUri),
        lat,
        lng,
      })
    }
    return out
  } catch (err) {
    console.error("[flow] recherche Google Places en échec", err instanceof Error ? err.name : "erreur")
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Garde les lieux dans le rayon, du plus proche au plus éloigné, `max` au plus. */
export function nearbyProspects(places: FoundPlace[], center: Point, radiusKm: number, max: number): FoundProspect[] {
  return places
    .map((p) => ({ ...p, distanceKm: Math.round(distanceKm(center, p) * 10) / 10 }))
    .filter((p) => p.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, max)
}

export type ProspectSearchOutcome =
  | { ok: true; added: number; existing: number; prospects: FoundProspect[] }
  | { ok: false; error: string; reason: "disabled" | "no_address" | "not_ready" | "quota" | "failed" }

/**
 * Recherche complète. Aucun appel Google sans clé, sans adresse de départ, avant
 * la migration, ou sans place réservée dans le quota du jour.
 */
export async function runProspectSearch(d: {
  key: string | undefined
  center: Point | null
  query: string
  radiusKm: number
  maxResults: number
  maxPerDay: number
  ready: () => Promise<boolean>
  /** true = place prise ; false = quota atteint ; "error" = panne (message d'échec, pas de quota). */
  reserve: () => Promise<boolean | "error">
  /** Rend la place réservée quand Google échoue (le pro ne perd pas une recherche pour une panne). */
  release?: () => Promise<void>
  save: (prospects: FoundProspect[]) => Promise<{ added: number; existing: number } | null>
  fetchImpl?: FetchLike
}): Promise<ProspectSearchOutcome> {
  const key = d.key?.trim()
  if (!key || d.maxPerDay <= 0) return { ok: false, reason: "disabled", error: PROSPECT_ERRORS.disabled }
  if (!d.center) return { ok: false, reason: "no_address", error: PROSPECT_ERRORS.noAddress }
  if (!(await d.ready())) return { ok: false, reason: "not_ready", error: PROSPECT_ERRORS.notReady }
  const reserved = await d.reserve()
  if (reserved === "error") return { ok: false, reason: "failed", error: PROSPECT_ERRORS.failed }
  if (!reserved) return { ok: false, reason: "quota", error: PROSPECT_ERRORS.quota(d.maxPerDay) }
  const radius = clampRadiusKm(d.radiusKm)
  const places = await fetchPlaces({ key, query: d.query, center: d.center, radiusKm: radius, max: d.maxResults, fetchImpl: d.fetchImpl })
  if (!places) {
    try { await d.release?.() } catch { // remise impossible : le message d'échec reste affiché
    }
    return { ok: false, reason: "failed", error: PROSPECT_ERRORS.failed }
  }
  const prospects = nearbyProspects(places, d.center, radius, d.maxResults)
  const saved = await d.save(prospects)
  if (!saved) return { ok: false, reason: "not_ready", error: PROSPECT_ERRORS.notReady }
  return { ok: true, ...saved, prospects }
}
