import "server-only"

/** L156 — « Ce que Flow a fait » : envois, avis, publications, rendez-vous décalés. Filtré par `companyId`. */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { rowsOf } from "@/lib/flow/automation/store"
import { todayInTz, addDaysYmd } from "@/lib/flow/automation/rules"
import { getAgentSettings } from "@/lib/flow/agent/settings-store"
import { getGapSettings } from "@/lib/flow/gaps/store"
import { loadEngineExtras } from "@/lib/flow/engine/store"
import { journalTime } from "./home"
import { ATTRIBUTION_DAYS, SEND_LABELS, attribute, loadBookings, loadSends, type FlowBooking, type FlowSend } from "./earnings"

export const DONE_DAYS = 14
export const DONE_MAX = 10

export type DoneExtra = { at: Date; text: string }
export type DoneLine = { key: string; time: string; text: string; result: string | null }

const FEMININE: ReadonlySet<string> = new Set(["season", "gap", "inactive", "quote"])

/** « a réservé jeudi » (dans la semaine) ou « a réservé le 12 janvier ». */
export function bookedLabel(bookingDate: string, sentAt: Date, timezone: string): string {
  const at = new Date(`${bookingDate}T12:00:00Z`)
  const sent = todayInTz(sentAt, timezone)
  const near = bookingDate >= sent && bookingDate <= addDaysYmd(sent, 6)
  const day = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", ...(near ? { weekday: "long" } : { day: "numeric", month: "long" }) }).format(at)
  return near ? `a réservé ${day}` : `a réservé le ${day}`
}

/** « Aujourd'hui, 9 h », « Hier, 10 h », « Vendredi » (dans la semaine), sinon « 27 nov. ». */
function doneTime(at: Date, now: Date, timezone: string): string {
  const day = todayInTz(at, timezone)
  const today = todayInTz(now, timezone)
  const recent = day === today ? "Aujourd'hui" : day === addDaysYmd(today, -1) ? "Hier" : null
  if (recent) {
    const [h, min] = new Intl.DateTimeFormat("fr-FR", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(at).split(":")
    return `${recent}, ${Number(h)} h${min === "00" ? "" : ` ${min}`}`
  }
  if (day < addDaysYmd(today, -6)) return journalTime(at, now, timezone, "Hier")
  const name = new Intl.DateTimeFormat("fr-FR", { timeZone: timezone, weekday: "long" }).format(at)
  return name.charAt(0).toUpperCase() + name.slice(1)
}

export function buildDone(sends: FlowSend[], bookings: FlowBooking[], extras: DoneExtra[], now: Date, timezone: string): DoneLine[] {
  const booked = new Map(attribute(sends, bookings).map((a) => [a.send, a.booking]))
  const since = now.getTime() - DONE_DAYS * 86_400_000
  return [
    ...sends.map((s) => {
      const booking = booked.get(s)
      return {
        at: s.sentAt,
        text: `${SEND_LABELS[s.kind]} ${FEMININE.has(s.kind) ? "envoyée" : "envoyé"} à ${s.name?.trim() || "un client"}`,
        result: booking ? bookedLabel(booking.date, s.sentAt, timezone) : null,
      }
    }),
    ...extras.map((e) => ({ ...e, result: null })),
  ]
    .filter((e) => e.at.getTime() >= since)
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, DONE_MAX)
    .map((e, i) => ({ key: `${e.at.getTime()}-${i}`, time: doneTime(e.at, now, timezone), text: e.text, result: e.result }))
}

async function safeRows<T>(q: ReturnType<typeof sql>): Promise<T[]> {
  try {
    return rowsOf<T>(await db.execute(q))
  } catch {
    return []
  }
}

export async function loadDone(companyId: number, timezone: string, now: Date = new Date()): Promise<DoneLine[]> {
  const since = new Date(now.getTime() - ATTRIBUTION_DAYS * 86_400_000)
  const s = since.toISOString()
  const [sends, bookings, reviews, posts, moved] = await Promise.all([
    loadSends(companyId, since),
    loadBookings(companyId, since),
    safeRows<{ at: string | Date; name: string | null }>(sql`
      SELECT n.updated_at AS at, b."customerName" AS name FROM notification_outbox n
      JOIN bookings b ON b.id = n."bookingId" AND b."companyId" = ${companyId}
      WHERE n."companyId" = ${companyId} AND n.type = 'review_request' AND n.status = 'sent' AND n.updated_at >= ${s}
      ORDER BY n.updated_at DESC LIMIT ${DONE_MAX}`),
    safeRows<{ at: string | Date }>(sql`
      SELECT "publishedAt" AS at FROM flow_social_posts
      WHERE "companyId" = ${companyId} AND status = 'published' AND "publishedAt" >= ${s}
      ORDER BY "publishedAt" DESC LIMIT ${DONE_MAX}`),
    safeRows<{ at: string | Date }>(sql`
      SELECT chosen_at AS at FROM flow_reschedules
      WHERE "companyId" = ${companyId} AND status = 'chosen' AND chosen_at >= ${s}
      ORDER BY chosen_at DESC LIMIT ${DONE_MAX}`),
  ])
  // L153 : alertes produits et apprentissages du moteur. Un réglage illisible ne vide pas le journal.
  const [agent, gap] = await Promise.all([
    getAgentSettings(companyId, true).catch(() => null),
    getGapSettings(companyId).catch(() => null),
  ])
  const engine = await loadEngineExtras(companyId, timezone, now, { rhythm: agent?.rhythmAuto, gaps: gap?.mode === "auto" }).catch(() => [])
  const extras: DoneExtra[] = [
    ...engine,
    ...reviews.map((r) => ({ at: new Date(r.at), text: `Avis demandé à ${r.name?.trim() || "un client"}` })),
    ...posts.map((r) => ({ at: new Date(r.at), text: "Publication Instagram mise en ligne" })),
    ...moved.map((r) => ({ at: new Date(r.at), text: "Rendez-vous décalé à cause de la météo" })),
  ]
  return buildDone(sends, bookings, extras, now, timezone)
}
