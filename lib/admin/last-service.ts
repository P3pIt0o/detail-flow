/**
 * L104 — véhicules d'un client et dernière prestation faite sur chacun, reconstruits des snapshots
 * `booking_items` (pas de table véhicules). Même rapprochement et même regroupement que la fiche client.
 * Lecture seule ; `companyId` vient de l'appelant (résolu côté serveur).
 */
import { and, eq, ne } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookingItems, bookings } from "@/lib/db/schema"
import { classifyMatch, normalizeEmail, normalizePhone, vehiclesWithVisits } from "@/lib/admin/client-crm"

export type PastItemRow = {
  bookingId: number
  date: string
  status: string
  customerEmail: string | null
  customerPhone: string | null
  serviceId: number | null
  serviceName: string
  type: string | null
  brand: string | null
  model: string | null
  plate: string | null
}

export type VehicleChoice = {
  type: string
  brand: string
  model: string
  plate: string
  last: { serviceId: number; serviceName: string; date: string } | null
}

export async function getPastItemRows(companyId: number): Promise<PastItemRow[]> {
  return db
    .select({
      bookingId: bookings.id,
      date: bookings.date,
      status: bookings.status,
      customerEmail: bookings.customerEmail,
      customerPhone: bookings.customerPhone,
      serviceId: bookingItems.serviceId,
      serviceName: bookingItems.serviceName,
      type: bookingItems.vehicleTypeName,
      brand: bookingItems.vehicleBrand,
      model: bookingItems.vehicleModel,
      plate: bookingItems.vehiclePlate,
    })
    .from(bookingItems)
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .where(and(eq(bookings.companyId, companyId), ne(bookings.status, "cancelled")))
    .orderBy(bookingItems.id)
}

const clean = (s: string | null) => (s ?? "").trim()

/** Véhicules de chaque contact ; `rows` = réservations du MÊME tenant. */
export function clientVehicleChoices(
  contacts: { id: number; email: string | null; phone: string | null }[],
  rows: PastItemRow[],
  activeServiceIds: ReadonlySet<number>,
): Record<number, VehicleChoice[]> {
  // Index e-mail / téléphone : évite de comparer chaque fiche à chaque réservation.
  const index = new Map<string, PastItemRow[]>()
  const sorted = rows
    .filter((r) => r.status !== "cancelled" && (clean(r.brand) || clean(r.model) || clean(r.plate)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.bookingId - a.bookingId)
  for (const r of sorted) {
    const email = normalizeEmail(r.customerEmail)
    const phone = normalizePhone(r.customerPhone)
    for (const key of [email && `e:${email}`, phone && `p:${phone}`]) {
      if (!key) continue
      const list = index.get(key)
      if (list) list.push(r)
      else index.set(key, [r])
    }
  }

  const out: Record<number, VehicleChoice[]> = {}
  for (const c of contacts) {
    const anchor = { email: normalizeEmail(c.email), phone: normalizePhone(c.phone) }
    const candidates = new Set([...(index.get(`e:${anchor.email}`) ?? []), ...(index.get(`p:${anchor.phone}`) ?? [])])
    const mine = [...candidates]
      .filter((r) => classifyMatch(anchor, { email: r.customerEmail, phone: r.customerPhone }) === "match")
      .sort((a, b) => b.date.localeCompare(a.date) || b.bookingId - a.bookingId)
    if (!mine.length) continue
    out[c.id] = vehiclesWithVisits(
      mine.map((r) => ({ type: r.type, brand: r.brand, model: r.model, plate: r.plate, lastDate: r.date })),
      mine.map((r) => ({
        vehicle: { type: r.type, brand: r.brand, model: r.model, plate: r.plate },
        status: r.status,
        visit: { bookingId: r.bookingId, day: r.date, note: "", photos: [], serviceId: r.serviceId, serviceName: r.serviceName },
      })),
    ).map((v) => {
      // Dernière visite terminée seulement : si sa prestation n'est plus active, rien n'est proposé.
      const visit = v.visits[0]
      return {
        type: clean(v.type),
        brand: clean(v.brand),
        model: clean(v.model),
        plate: clean(v.plate),
        last:
          visit?.serviceId != null && activeServiceIds.has(visit.serviceId)
            ? { serviceId: visit.serviceId, serviceName: visit.serviceName, date: visit.day }
            : null,
      }
    })
  }
  return out
}

/** L'adresse de l'atelier (RDV sur place) n'est pas celle du client. */
export function homeAddress(address: string | null, workshopAddress: string | null): string | null {
  return address && address !== workshopAddress ? address : null
}
