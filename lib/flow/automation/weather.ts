/**
 * Prévisions météo pour Flow (L130) : Open-Meteo, gratuit et sans clé.
 *
 * - Prévisions : `FLOW_WEATHER_API_URL` (https uniquement), par défaut
 *   https://api.open-meteo.com/v1/forecast.
 * - Ville → coordonnées : service de géocodage d'Open-Meteo (même fournisseur).
 * Toute erreur (réseau, délai, réponse illisible) renvoie `null` : la passe
 * continue sans alerte. Aucune donnée client n'est envoyée, seulement la ville.
 */
import type { HourlyForecast } from "./rules"

export const DEFAULT_WEATHER_API_URL = "https://api.open-meteo.com/v1/forecast"
const GEOCODING_API_URL = "https://geocoding-api.open-meteo.com/v1/search"
const TIMEOUT_MS = 5000

type Env = Record<string, string | undefined>
export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>

export function resolveWeatherApiUrl(env: Env = process.env): string {
  const raw = (env.FLOW_WEATHER_API_URL ?? "").trim()
  if (!raw) return DEFAULT_WEATHER_API_URL
  try {
    const u = new URL(raw)
    if (u.protocol !== "https:" || u.username || u.password) return DEFAULT_WEATHER_API_URL
    return `${u.origin}${u.pathname}`
  } catch {
    return DEFAULT_WEATHER_API_URL
  }
}

async function getJson(fetchImpl: FetchLike, url: string): Promise<unknown> {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`http_${res.status}`)
  return res.json()
}

/** Prévisions horaires (3 jours, heures GMT) pour une ville, ou `null`. */
export async function fetchCityForecast(city: string, fetchImpl: FetchLike = fetch as FetchLike): Promise<HourlyForecast | null> {
  const name = city.trim()
  if (!name) return null
  try {
    const geo = (await getJson(
      fetchImpl,
      `${GEOCODING_API_URL}?${new URLSearchParams({ name, count: "1", language: "fr", format: "json" })}`,
    )) as { results?: Array<{ latitude?: number; longitude?: number }> }
    const place = geo.results?.[0]
    if (!place || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) return null

    const data = (await getJson(
      fetchImpl,
      `${resolveWeatherApiUrl()}?${new URLSearchParams({
        latitude: String(place.latitude),
        longitude: String(place.longitude),
        hourly: "precipitation,temperature_2m",
        timezone: "GMT",
        forecast_days: "3",
      })}`,
    )) as { hourly?: { time?: string[]; precipitation?: number[]; temperature_2m?: number[] } }
    const h = data.hourly
    if (!h || !Array.isArray(h.time) || !Array.isArray(h.precipitation) || !Array.isArray(h.temperature_2m)) return null
    const time = h.time.map((t) => new Date(`${t}:00Z`))
    if (time.some((t) => Number.isNaN(t.getTime()))) return null
    return { time, precipitation: h.precipitation.map(Number), temperature: h.temperature_2m.map(Number) }
  } catch {
    return null
  }
}
