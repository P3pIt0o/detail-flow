/**
 * L105 — tournée du jour sur « Aujourd'hui ».
 * Ordre proposé : calcul local existant (`lib/flow/tour.ts`), simple suggestion, aucun
 * horaire modifié. Km et temps : OSRM public (délai 1 s, sans clé), sinon estimation
 * signalée « environ ». Aucun géocodage ici : seules les positions déjà en base servent.
 */

import { distanceKm, estimateMinutes, orderStops, type FetchLike, type Point, type Stop } from "@/lib/flow/tour"
import { displayPersonName, firstNameOf } from "@/lib/admin/person-name"

export type TourBooking = {
  id: number
  time: string
  customerName: string
  customerPhone?: string | null
  vehicle: string | null
  address: string | null
  lat: number | null
  lng: number | null
  atWorkshop: boolean
}

export type TourStop = TourBooking & Stop

export type TourPlan = {
  orderIds: number[]
  km: number
  minutes: number
  /** Estimation à vol d'oiseau (OSRM indisponible). */
  approximate: boolean
  /** L'ordre proposé diffère de l'ordre des horaires. */
  differsFromSchedule: boolean
  /** Km de route estimés en moins par rapport à l'ordre des horaires (0 si aucun gain). */
  savedKm: number
}

const OSRM_URL = "https://router.project-osrm.org/route/v1/driving/"

/** Rendez-vous à domicile déjà géolocalisés, dans l'ordre des horaires. */
export function tourStops(bookings: TourBooking[]): TourStop[] {
  return bookings
    .filter((b) => !b.atWorkshop && Number.isFinite(b.lat) && Number.isFinite(b.lng) && b.lat !== null && b.lng !== null)
    .map((b) => ({ ...b, lat: b.lat as number, lng: b.lng as number }))
    .sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id)
}

/** Seulement pour les detailers qui se déplacent, avec au moins un rendez-vous à domicile géolocalisé. */
export function shouldShowTour(mobileEnabled: boolean, stops: TourStop[]): boolean {
  return mobileEnabled && stops.length > 0
}

/** Itinéraire routier OSRM (points dans l'ordre). null sur toute erreur ou au-delà du délai. */
export async function fetchOsrm(o: {
  points: Point[]
  fetchImpl?: FetchLike
  timeoutMs?: number
}): Promise<{ km: number; minutes: number } | null> {
  if (o.points.length < 2) return null
  const url = `${OSRM_URL}${o.points.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(";")}?overview=false`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), o.timeoutMs ?? 1000)
  try {
    const res = await (o.fetchImpl ?? fetch)(url, { signal: ctrl.signal, cache: "no-store" })
    if (!res.ok) return null
    const json = (await res.json()) as { code?: string; routes?: { distance?: number; duration?: number }[] }
    const r = json.routes?.[0]
    if (json.code !== "Ok" || !r || !Number.isFinite(r.distance) || !Number.isFinite(r.duration)) return null
    return { km: Math.round((r.distance as number) / 100) / 10, minutes: Math.round((r.duration as number) / 60) }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Ordre proposé (local) puis km et minutes de la route (OSRM), sinon estimation. */
export async function planTour(o: { origin: Point | null; stops: TourStop[]; fetchImpl?: FetchLike }): Promise<TourPlan> {
  const local = orderStops(o.origin, o.stops)
  const byTime = orderStops(o.origin, o.stops, { keepOrder: true })
  const schedule = byTime.order.map((s) => s.id)
  const orderIds = local.order.map((s) => s.id)
  const points: Point[] = [...(o.origin ? [o.origin] : []), ...local.order, ...(o.origin ? [o.origin] : [])]
  const road = await fetchOsrm({ points, fetchImpl: o.fetchImpl })
  const km = road?.km ?? Math.round(local.km * 1.3 * 10) / 10
  return {
    orderIds,
    km,
    minutes: road?.minutes ?? estimateMinutes(local.km),
    approximate: road === null,
    differsFromSchedule: orderIds.some((id, i) => id !== schedule[i]),
    // Même estimation que le repli (vol d'oiseau × 1,3), arrondie au km.
    savedKm: Math.max(0, Math.round((byTime.km - local.km) * 1.3)),
  }
}

/** « 31000 Toulouse » à partir d'une adresse saisie ; null si introuvable. */
export function postalCity(address: string | null | undefined): string | null {
  if (!address) return null
  const m = /\b(\d{5})\s+([^,\d][^,]*)/.exec(address)
  if (!m) return null
  const city = m[2].trim().replace(/\s+France$/i, "")
  return city ? `${m[1]} ${city}` : null
}

/**
 * Texte « Envoyer ma tournée à un proche » : heures, prénom, véhicule, code postal et ville.
 * Jamais téléphone, nom, prix ni notes ; adresse complète seulement si demandée.
 */
export function shareText(o: { dateLabel: string; stops: TourBooking[]; withAddresses: boolean }): string {
  const lines = o.stops.map((s) => {
    const first = firstNameOf(displayPersonName(s.customerName))
    const place = o.withAddresses ? s.address?.trim() || postalCity(s.address) : postalCity(s.address)
    return `${s.time} · ${[first, s.vehicle, place].filter(Boolean).join(" · ")}`
  })
  return [`Ma tournée · ${o.dateLabel}`, ...lines].join("\n")
}

const euros = (cents: number) =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(cents / 100).replace(/ | /g, " ")

/** Frais de déplacement déjà réglés (lecture seule). */
export function travelFeesLabel(s: { pricePerKmCents: number; freeDistanceKm: number }): string {
  const price = Math.max(0, Math.round(s.pricePerKmCents || 0))
  const free = Math.max(0, Number(s.freeDistanceKm) || 0)
  if (price === 0) return "Déplacement offert"
  const parts = [`${euros(price)} par km`]
  if (free > 0) parts.push(`${free.toLocaleString("fr-FR")} km offerts`)
  return parts.join(" · ")
}

/** Distance à vol d'oiseau (ré-export pratique pour l'affichage). */
export { distanceKm }
