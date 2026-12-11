/**
 * L131 — tournée du jour (code générique, sans mot du métier).
 * Ordre de passage le plus court, temps de route, lien d'itinéraire et
 * créneaux conseillés près d'un rendez-vous déjà prévu. Aucun appel réseau
 * hors `fetchGoogleRoute` (fetch injecté, délai borné).
 */

export type Point = { lat: number; lng: number }
export type Stop = Point & { id: number; time: string }

const ROAD_FACTOR = 1.3
const SPEED_KMH = 35
export const NEARBY_RADIUS_KM = 5
export const MAX_ADVISED_SLOTS = 3
const BRUTE_FORCE_MAX = 8

export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Durée estimée (minutes) : vol d'oiseau × 1,3 à 35 km/h. */
export function estimateMinutes(km: number): number {
  return Math.round(((km * ROAD_FACTOR) / SPEED_KMH) * 60)
}

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number)
  return h * 60 + (m || 0)
}
const byTime = (a: Stop, b: Stop) => toMin(a.time) - toMin(b.time)

function pathKm(origin: Point | null, order: Stop[]): number {
  let km = 0
  for (let i = 1; i < order.length; i++) km += distanceKm(order[i - 1], order[i])
  if (origin && order.length) km += distanceKm(origin, order[0]) + distanceKm(order[order.length - 1], origin)
  return km
}

function permutations<T>(list: T[]): T[][] {
  if (list.length <= 1) return [list]
  return list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((p) => [x, ...p]))
}

/**
 * Ordre le plus court. Avec base : aller-retour depuis la base. Sans base :
 * chemin ouvert qui part du premier rendez-vous horaire. Exact jusqu'à 8
 * arrêts, glouton au-delà. À coût égal, on part vers l'arrêt le plus proche.
 */
export function orderStops(origin: Point | null, stops: Stop[], o: { keepOrder?: boolean } = {}): { order: Stop[]; km: number } {
  const sorted = [...stops].sort(byTime)
  if (o.keepOrder || sorted.length <= 1) return { order: sorted, km: pathKm(origin, sorted) }
  const head = origin ? [] : [sorted[0]]
  const rest = origin ? sorted : sorted.slice(1)
  const start = origin ?? sorted[0]
  let best: Stop[]
  if (rest.length <= BRUTE_FORCE_MAX) {
    best = sorted
    let bestKm = pathKm(origin, sorted)
    for (const p of permutations(rest)) {
      const cand = [...head, ...p]
      const km = pathKm(origin, cand)
      const better =
        km < bestKm - 1e-9 || (Math.abs(km - bestKm) <= 1e-9 && distanceKm(start, p[0]) < distanceKm(start, best[head.length]) - 1e-9)
      if (better) {
        best = cand
        bestKm = km
      }
    }
  } else {
    // shortcut: glouton au-delà de 8 arrêts, suffisant pour une journée ; passer à 2-opt si les tournées s'allongent.
    best = [...head]
    const left = [...rest]
    let cur: Point = start
    while (left.length) {
      let k = 0
      for (let i = 1; i < left.length; i++) if (distanceKm(cur, left[i]) < distanceKm(cur, left[k])) k = i
      cur = left[k]
      best.push(...left.splice(k, 1))
    }
  }
  return { order: best, km: pathKm(origin, best) }
}

const coord = (p: Point) => `${p.lat},${p.lng}`

/** Lien « Ouvrir l'itinéraire » (Google Maps, étapes dans l'ordre donné). */
export function directionsUrl(origin: Point | null, order: Point[]): string {
  const u = new URL("https://www.google.com/maps/dir/")
  u.searchParams.set("api", "1")
  if (origin) {
    u.searchParams.set("origin", coord(origin))
    u.searchParams.set("destination", coord(origin))
    if (order.length) u.searchParams.set("waypoints", order.map(coord).join("|"))
  } else if (order.length) {
    u.searchParams.set("origin", coord(order[0]))
    u.searchParams.set("destination", coord(order[order.length - 1]))
    if (order.length > 2) u.searchParams.set("waypoints", order.slice(1, -1).map(coord).join("|"))
  }
  u.searchParams.set("travelmode", "driving")
  return u.toString()
}

/**
 * Créneaux conseillés : si un rendez-vous du jour est à 5 km au plus, les créneaux
 * libres triés du plus proche au plus éloigné en heure de ce rendez-vous (3 au plus).
 * Ne retire ni n'ajoute aucun créneau.
 */
export function nearbySlots(slots: string[], sameDay: (Point & { time: string })[], client: Point): string[] {
  const near = sameDay.filter((b) => distanceKm(client, b) <= NEARBY_RADIUS_KM).map((b) => toMin(b.time))
  if (!near.length) return []
  const gap = (s: string) => Math.min(...near.map((t) => Math.abs(toMin(s) - t)))
  return [...slots].sort((a, b) => gap(a) - gap(b)).slice(0, MAX_ADVISED_SLOTS)
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

/** Appel Google Directions (`optimize:true`). null sur toute erreur ou au-delà du délai. */
export async function fetchGoogleRoute(o: {
  key: string
  origin: Point
  stops: Stop[]
  fetchImpl?: FetchLike
  timeoutMs?: number
}): Promise<{ orderIds: number[]; minutes: number } | null> {
  const u = new URL("https://maps.googleapis.com/maps/api/directions/json")
  u.searchParams.set("origin", coord(o.origin))
  u.searchParams.set("destination", coord(o.origin))
  u.searchParams.set("waypoints", ["optimize:true", ...o.stops.map(coord)].join("|"))
  u.searchParams.set("key", o.key)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), o.timeoutMs ?? 4000)
  try {
    const res = await (o.fetchImpl ?? fetch)(u.toString(), { signal: ctrl.signal, cache: "no-store" })
    if (!res.ok) return null
    const json = (await res.json()) as {
      status?: string
      routes?: { waypoint_order?: number[]; legs?: { duration?: { value?: number } }[] }[]
    }
    const route = json.routes?.[0]
    const order = route?.waypoint_order
    if (json.status !== "OK" || !route || !order || order.length !== o.stops.length) return null
    const seconds = (route.legs ?? []).reduce((s, l) => s + (l.duration?.value ?? Number.NaN), 0)
    if (!Number.isFinite(seconds)) return null
    const orderIds = order.map((i) => o.stops[i]?.id)
    if (orderIds.some((id) => id === undefined) || new Set(orderIds).size !== o.stops.length) return null
    return { orderIds, minutes: Math.round(seconds / 60) }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export type DayRoute = { orderIds: number[]; minutes: number; source: "google" | "local" }

/**
 * Itinéraire du jour. Google seulement avec clé, base, 2 arrêts au moins ET une place
 * réservée AVANT l'appel (`reserve`, atomique côté base) : un échec compte. Sinon,
 * ordre calculé localement et durée « environ ».
 */
export async function planDayRoute(o: {
  origin: Point | null
  stops: Stop[]
  key: string | undefined
  reserve: () => Promise<boolean>
  fetchImpl?: FetchLike
}): Promise<DayRoute> {
  const local = orderStops(o.origin, o.stops)
  const fallback: DayRoute = { orderIds: local.order.map((s) => s.id), minutes: estimateMinutes(local.km), source: "local" }
  if (!o.key || !o.origin || o.stops.length < 2) return fallback
  if (!(await o.reserve())) return fallback
  const g = await fetchGoogleRoute({ key: o.key, origin: o.origin, stops: o.stops, fetchImpl: o.fetchImpl })
  return g ? { ...g, source: "google" } : fallback
}

/** Clé d'identité des arrêts : un rendez-vous ajouté, déplacé ou retiré invalide le résultat gardé. */
export function stopsKey(stops: Stop[]): string {
  return [...stops]
    .sort((a, b) => a.id - b.id)
    .map((s) => `${s.id}@${s.lat.toFixed(5)},${s.lng.toFixed(5)}`)
    .join(";")
}
