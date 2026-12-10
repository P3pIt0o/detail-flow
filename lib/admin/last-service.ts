/**
 * L104 — véhicules connus d'un client et « dernière prestation » faite sur chacun.
 * DetailFlow n'a pas de table véhicules : ils sont reconstruits des snapshots `booking_items`
 * des réservations rapprochées du client (même règle que la fiche client : e-mail puis téléphone).
 * Lecture seule, fonctions pures.
 */
import { classifyMatch, normalizeEmail, normalizePhone } from "@/lib/admin/client-crm"

export type PastItemRow = {
  bookingId: number
  date: string
  status: string
  customerEmail: string | null
  customerPhone: string | null
  serviceId: number
  serviceName: string
  vehicleTypeId: number | null
  brand: string | null
  model: string | null
  plate: string | null
}

export type KnownVehicleChoice = {
  key: string
  brand: string
  model: string
  plate: string
  vehicleTypeId: number | null
  last: { serviceId: number; serviceName: string; date: string; weeksAgo: number; label: string } | null
}

const clean = (s: string | null | undefined) => (s ?? "").trim()

/** Clé d'un véhicule : immatriculation si connue, sinon marque + modèle. `null` si rien d'exploitable. */
export function vehicleKeyOf(v: { plate?: string | null; brand?: string | null; model?: string | null }): string | null {
  const plate = clean(v.plate).replace(/[^a-z0-9]/gi, "").toUpperCase()
  if (plate) return `plate:${plate}`
  const bm = [clean(v.brand), clean(v.model)].map((s) => s.toLowerCase())
  return bm[0] || bm[1] ? `bm:${bm.join("|")}` : null
}

/** « il y a N semaines » depuis un nombre de jours (jamais négatif). */
export function weeksAgoLabel(days: number): string {
  const weeks = Math.floor(Math.max(0, days) / 7)
  if (weeks === 0) return "cette semaine"
  return weeks === 1 ? "il y a 1 semaine" : `il y a ${weeks} semaines`
}

function daysBetween(from: string, today: string): number {
  const a = Date.parse(`${from.slice(0, 10)}T00:00:00Z`)
  const b = Date.parse(`${today.slice(0, 10)}T00:00:00Z`)
  return Number.isNaN(a) || Number.isNaN(b) ? 0 : Math.round((b - a) / 86_400_000)
}

/**
 * Véhicules d'UN client. `rows` = lignes de réservation du MÊME tenant (le filtre `companyId` est fait par
 * l'appelant) ; seules celles rapprochées du client sont retenues. Dernière prestation = dernière visite
 * TERMINÉE, ignorée si la prestation n'est plus active au catalogue (rien n'est alors affiché).
 */
export function buildClientVehicles(
  client: { email: string | null; phone: string | null },
  rows: PastItemRow[],
  activeServiceIds: ReadonlySet<number>,
  today: string,
): KnownVehicleChoice[] {
  const anchor = { email: normalizeEmail(client.email), phone: normalizePhone(client.phone) }
  if (!anchor.email && !anchor.phone) return []
  const mine = rows
    .filter((r) => r.status !== "cancelled" && classifyMatch(anchor, { email: r.customerEmail, phone: r.customerPhone }) === "match")
    .sort((a, b) => b.date.localeCompare(a.date) || b.bookingId - a.bookingId)

  const out = new Map<string, KnownVehicleChoice>()
  const decided = new Set<string>()
  for (const r of mine) {
    const key = vehicleKeyOf(r)
    if (!key) continue
    let v = out.get(key)
    if (!v) {
      v = { key, brand: clean(r.brand), model: clean(r.model), plate: clean(r.plate), vehicleTypeId: r.vehicleTypeId, last: null }
      out.set(key, v)
    }
    if (!v.plate && clean(r.plate)) v.plate = clean(r.plate)
    if (r.status !== "completed" || decided.has(key)) continue
    // Dernière visite terminée seulement : si sa prestation n'est plus active, rien n'est proposé.
    decided.add(key)
    if (activeServiceIds.has(r.serviceId)) {
      const weeksAgo = Math.floor(daysBetween(r.date, today) / 7)
      v.last = { serviceId: r.serviceId, serviceName: r.serviceName, date: r.date, weeksAgo, label: weeksAgoLabel(daysBetween(r.date, today)) }
    }
  }
  return [...out.values()]
}

/** Adresse du client : celle de l'atelier (RDV sur place) n'est pas la sienne. */
export function homeAddress(address: string | null, workshopAddress: string | null): string | null {
  return address && address !== workshopAddress ? address : null
}

/** Date du jour (AAAA-MM-JJ) dans le fuseau de l'entreprise ; fuseau invalide → Europe/Paris. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("sv-SE", { timeZone }).format(now)
  } catch {
    return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(now)
  }
}

/** Aperçu d'une visite : moitié « avant », moitié « après », complété si un côté manque. */
export function pickVisitPhotos<T extends { kind: string }>(photos: T[], max = 4): T[] {
  const before = photos.filter((p) => p.kind === "before")
  const after = photos.filter((p) => p.kind !== "before")
  const nAfter = Math.min(after.length, Math.max(max / 2, max - before.length))
  return [...before.slice(0, max - nAfter), ...after.slice(0, nAfter)]
}

export type ContactBookingRow = {
  bookingId: number
  date: string
  customerName: string
  customerEmail: string | null
  customerPhone: string | null
  address: string | null
}

export type BookingOnlyClient = {
  /** Réservation la plus récente : référence re-vérifiée côté serveur. */
  bookingId: number
  bookingIds: number[]
  date: string
  name: string
  email: string | null
  phone: string | null
  address: string | null
}

/**
 * Clients connus seulement par leurs réservations (la réservation en ligne ne crée pas de fiche).
 * `records` et `rows` = données du MÊME tenant. Même rapprochement que la fiche client.
 */
export function bookingOnlyClients(
  records: { email: string | null; phone: string | null }[],
  rows: ContactBookingRow[],
): BookingOnlyClient[] {
  type Entry = { email: string | null; phone: string | null; found: BookingOnlyClient | null }
  const byEmail = new Map<string, Entry[]>()
  const byPhone = new Map<string, Entry[]>()
  const index = (m: Map<string, Entry[]>, k: string | null, e: Entry) => {
    if (k) m.set(k, [...(m.get(k) ?? []), e])
  }
  const add = (e: Entry) => {
    index(byEmail, e.email, e)
    index(byPhone, e.phone, e)
  }
  for (const r of records) add({ email: normalizeEmail(r.email), phone: normalizePhone(r.phone), found: null })

  const out: BookingOnlyClient[] = []
  for (const r of [...rows].sort((a, b) => b.date.localeCompare(a.date) || b.bookingId - a.bookingId)) {
    const email = normalizeEmail(r.customerEmail)
    const phone = normalizePhone(r.customerPhone)
    if (!email && !phone) continue
    const candidates = [...(email ? (byEmail.get(email) ?? []) : []), ...(phone ? (byPhone.get(phone) ?? []) : [])]
    const hit = candidates.find((c) => classifyMatch(c, { email: r.customerEmail, phone: r.customerPhone }) === "match")
    if (hit) {
      if (hit.found && !hit.found.bookingIds.includes(r.bookingId)) hit.found.bookingIds.push(r.bookingId)
      continue
    }
    const found: BookingOnlyClient = {
      bookingId: r.bookingId,
      bookingIds: [r.bookingId],
      date: r.date,
      name: r.customerName,
      email: r.customerEmail || null,
      phone: r.customerPhone || null,
      address: r.address,
    }
    out.push(found)
    add({ email, phone, found })
  }
  return out
}
