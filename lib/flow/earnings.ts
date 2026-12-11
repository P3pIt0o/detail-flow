import "server-only"

/**
 * L156 — « Ce mois-ci, Flow vous a rapporté » : seulement des réservations RÉELLES liées à un envoi
 * (code d'une offre jour creux, ou réservation du même client dans les 30 jours après une relance ou une
 * offre). Toutes les requêtes filtrent par `companyId`. Centimes entiers ; rien n'est estimé.
 */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { contactKey, normalizeEmailContact, normalizeFrenchMobilePhone, todayInTz } from "@/lib/flow/automation/rules"
import { rowsOf } from "@/lib/flow/automation/store"
import { tenantLocalToInstant } from "@/lib/notifications/schedule"

export const ATTRIBUTION_DAYS = 30

export type SendKind = "followup" | "season" | "gap" | "weather" | "maintenance" | "inactive" | "quote" | "thanks"
export type FlowSend = { kind: SendKind; sentAt: Date; contact: string | null; name: string | null; promoCodeId: string | null }
export type FlowBooking = {
  id: number
  status: string
  demo: boolean
  createdAt: Date
  date: string
  totalCents: number
  email: string | null
  phone: string | null
  name: string | null
  promoCodeId: string | null
}

export const SEND_LABELS: Record<SendKind, string> = {
  followup: "Rappel",
  season: "Offre de saison",
  gap: "Offre jour creux",
  weather: "Message météo",
  maintenance: "Rappel d'entretien",
  inactive: "Relance d'un client absent",
  quote: "Relance de devis",
  thanks: "Remerciement",
}

/** Seules les relances et les offres peuvent « rapporter » une réservation. */
const ATTRIBUTABLE: ReadonlySet<SendKind> = new Set(["followup", "season", "gap", "maintenance", "inactive", "quote"])

export type Attribution = { send: FlowSend; booking: FlowBooking }

/** Une réservation est comptée une seule fois, rattachée à l'envoi le plus récent qui la précède. */
export function attribute(sends: FlowSend[], bookings: FlowBooking[]): Attribution[] {
  const out: Attribution[] = []
  const ordered = sends.filter((s) => ATTRIBUTABLE.has(s.kind)).sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
  for (const booking of bookings) {
    if (booking.demo || (booking.status !== "confirmed" && booking.status !== "completed")) continue
    const email = normalizeEmailContact(booking.email)
    const mobile = normalizeFrenchMobilePhone(booking.phone)
    const contacts = new Set([email, mobile ? `tel:${mobile}` : null, contactKey(booking.email, booking.phone)].filter(Boolean))
    const at = booking.createdAt.getTime()
    const byCode = booking.promoCodeId ? ordered.find((s) => s.kind === "gap" && s.promoCodeId === booking.promoCodeId) : undefined
    const send =
      byCode ??
      ordered.find((s) => {
        const age = at - s.sentAt.getTime()
        return Boolean(s.contact && contacts.has(s.contact)) && age > 0 && age <= ATTRIBUTION_DAYS * 86_400_000
      })
    if (send) out.push({ send, booking })
  }
  return out.sort((a, b) => b.booking.createdAt.getTime() - a.booking.createdAt.getTime())
}

export type EarningsDetail = { bookingId: number; client: string; send: string; sentAt: Date; bookingDate: string; cents: number }
export type Earnings = { cents: number; count: number; messages: number; details: EarningsDetail[] }

export function computeEarnings(sends: FlowSend[], bookings: FlowBooking[], monthStart: Date): Earnings {
  const month = bookings.filter((b) => b.createdAt.getTime() >= monthStart.getTime())
  const details = attribute(sends, month).map(({ send, booking }) => ({
    bookingId: booking.id,
    client: booking.name ?? send.name ?? "Client",
    send: SEND_LABELS[send.kind],
    sentAt: send.sentAt,
    bookingDate: booking.date,
    cents: booking.totalCents,
  }))
  return {
    cents: details.reduce((n, d) => n + d.cents, 0),
    count: details.length,
    messages: sends.filter((s) => s.sentAt.getTime() >= monthStart.getTime()).length,
    details,
  }
}

/** Premier instant du mois civil, au fuseau de l'entreprise. */
export function monthStartOf(now: Date, timezone: string): Date {
  const first = `${todayInTz(now, timezone).slice(0, 7)}-01`
  return tenantLocalToInstant(first, "00:00", timezone) ?? new Date(`${first}T00:00:00Z`)
}

async function safeRows<T>(q: ReturnType<typeof sql>): Promise<T[]> {
  try {
    return rowsOf<T>(await db.execute(q))
  } catch {
    return []
  }
}

/** Messages partis à la place du pro depuis `since` (relances, offres, météo, devis, remerciements). */
export async function loadSends(companyId: number, since: Date): Promise<FlowSend[]> {
  const s = since.toISOString()
  type Raw = { kind: SendKind; sent_at: string | Date; contact: string | null; name: string | null; promo: string | null }
  const [flow, auto] = await Promise.all([
    safeRows<Raw>(sql`
      SELECT kind, sent_at, contact, recipient_name AS name, payload->>'promoCodeId' AS promo FROM flow_messages
      WHERE "companyId" = ${companyId} AND status = 'sent' AND sent_at >= ${s} AND kind IN ('weather', 'followup', 'season', 'gap')
      ORDER BY sent_at DESC LIMIT 2000`),
    safeRows<Raw>(sql`
      SELECT type AS kind, sent_at, contact, recipient_name AS name, NULL AS promo FROM automation_sends
      WHERE "companyId" = ${companyId} AND status = 'sent' AND sent_at >= ${s}
      ORDER BY sent_at DESC LIMIT 2000`),
  ])
  return [...flow, ...auto].map((r) => ({ kind: r.kind, sentAt: new Date(r.sent_at), contact: r.contact, name: r.name, promoCodeId: r.promo }))
}

export async function loadBookings(companyId: number, since: Date): Promise<FlowBooking[]> {
  const rows = await safeRows<{
    id: number
    status: string
    demo: boolean
    created: string | Date
    date: string
    total: number
    email: string | null
    phone: string | null
    name: string | null
    promo: string | null
  }>(sql`
    SELECT id, status, "isDemoData" AS demo, "createdAt" AS created, date::text AS date, "totalCents" AS total,
      "customerEmail" AS email, "customerPhone" AS phone, "customerName" AS name, "promoCodeId"::text AS promo
    FROM bookings
    WHERE "companyId" = ${companyId} AND "isDemoData" = false AND status IN ('confirmed', 'completed') AND "createdAt" >= ${since.toISOString()}
    ORDER BY "createdAt" DESC LIMIT 2000`)
  return rows.map((r) => ({
    id: Number(r.id),
    status: r.status,
    demo: r.demo === true,
    createdAt: new Date(r.created),
    date: r.date,
    totalCents: Number(r.total) || 0,
    email: r.email,
    phone: r.phone,
    name: r.name,
    promoCodeId: r.promo,
  }))
}

export async function loadEarnings(companyId: number, timezone: string, now: Date = new Date()): Promise<Earnings> {
  const monthStart = monthStartOf(now, timezone)
  // Un envoi des 30 jours précédents peut avoir donné une réservation ce mois-ci.
  const since = new Date(monthStart.getTime() - ATTRIBUTION_DAYS * 86_400_000)
  const [sends, bookings] = await Promise.all([loadSends(companyId, since), loadBookings(companyId, monthStart)])
  return computeEarnings(sends, bookings, monthStart)
}
