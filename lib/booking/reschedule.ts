import "server-only"

/**
 * L137 — décalage d'un rendez-vous menacé par la météo, au choix du client.
 *
 * Seule autorité : un jeton aléatoire (empreinte enregistrée), lié au tenant
 * résolu côté serveur, valable jusqu'au début du rendez-vous, utilisable une
 * fois. Au choix : disponibilité revérifiée sous le même verrou que la
 * réservation, mise à jour conditionnelle (même date et heure qu'à l'envoi).
 * Prix, acompte et paiement ne sont jamais touchés.
 */
import { createHash, randomBytes } from "node:crypto"
import { db } from "@/lib/db"
import { formatDateLong } from "@/lib/format"
import { and, eq, sql } from "drizzle-orm"
import { bookingItems } from "@/lib/db/schema"
import { getTeamContext } from "@/lib/team/staff"
import { attachStaff, pickStaff } from "@/lib/team/staff-assignment"
import { bookingStaff } from "@/lib/team/staff-schema"
import { getAvailability, minutesToTime, timeToMinutes } from "@/lib/booking/availability"
import { countVehiclesForDate, getActiveBookingsForDate, getSettings } from "@/lib/booking/queries"
import { getExternalBusyForDate } from "@/lib/calendar-sync/store"
import { sendEmail } from "@/lib/email/send"
import { sendBookingUpdatedEmail } from "@/lib/email/notifications"
import { tenantLocalToInstant } from "@/lib/notifications/schedule"
import { addDaysYmd } from "@/lib/flow/automation/rules"
import { rowsOf } from "@/lib/flow/automation/store"

export const RESCHEDULE_HORIZON_DAYS = 14

export type Slot = { date: string; time: string }

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex")

type Visit = { date: string; time: string; duration: number; vehicles: number; name: string; timezone: string; company: string }

/** Rendez-vous confirmé CHEZ LE CLIENT de cette entreprise ; null sinon (atelier compris). */
async function loadVisit(companyId: number, bookingId: number): Promise<Visit | null> {
  const r = rowsOf<Visit>(
    await db.execute(sql`
      SELECT b.date::text AS date, b."startTime" AS time, b."totalDurationMin" AS duration, b."customerName" AS name,
        c.timezone, c.name AS company, (SELECT count(*)::int FROM booking_items i WHERE i."bookingId" = b.id) AS vehicles
      FROM bookings b JOIN companies c ON c.id = b."companyId"
      WHERE b.id = ${bookingId} AND b."companyId" = ${companyId} AND b.status = 'confirmed' AND b.location_type = 'client'`),
  )[0]
  return r ? { ...r, duration: Number(r.duration), vehicles: Math.max(1, Number(r.vehicles)) } : null
}

export type Weather = {
  kind: "rain" | "frost"
  /** Pluie ou gel prévus pendant ce créneau ? Au-delà des prévisions : non. */
  threatened?: (date: string, time: string, durationMin: number) => boolean
}

/** L94 — prestations du rendez-vous (compétence des collaborateurs) ; hors mode équipe : aucune lecture. */
async function visitServiceIds(companyId: number, bookingId: number): Promise<number[]> {
  if (!(await getTeamContext(companyId))) return []
  const items = await db.select({ serviceId: bookingItems.serviceId }).from(bookingItems).where(eq(bookingItems.bookingId, bookingId))
  return items.map((i) => i.serviceId).filter((x): x is number => x != null)
}

/** Jusqu'à `count` créneaux libres sur des jours différents (puis un 2e du même jour s'il en manque). */
async function freeSlots(companyId: number, visit: Visit, serviceIds: number[], today: string, count: number, threatened?: Weather["threatened"]): Promise<Slot[]> {
  const first: Slot[] = []
  const extra: Slot[] = []
  for (let d = 1; d <= RESCHEDULE_HORIZON_DAYS && first.length < count; d++) {
    const date = addDaysYmd(today, d)
    // Jamais le jour menacé ni avant lui.
    if (date <= visit.date) continue
    const day = await getAvailability(date, visit.duration, visit.vehicles, undefined, companyId, serviceIds)
    const slots = day.available ? day.slots.filter((s) => !threatened?.(date, s, visit.duration)) : []
    if (!slots.length) continue
    first.push({ date, time: slots[0] })
    const later = slots.find((s) => timeToMinutes(s) >= timeToMinutes(slots[0]) + 180)
    if (later) extra.push({ date, time: later })
  }
  return [...first, ...extra].slice(0, count).sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))
}

/**
 * Crée LA proposition du rendez-vous (une seule pour sa date et son heure).
 * null : rendez-vous non concerné, déjà proposé ou aucun créneau libre.
 */
export async function proposeReschedule(
  companyId: number,
  bookingId: number,
  now: Date,
  count: number,
  weather: Weather = { kind: "rain" },
): Promise<{ token: string; slots: Slot[] } | null> {
  const visit = await loadVisit(companyId, bookingId)
  if (!visit) return null
  const start = tenantLocalToInstant(visit.date, visit.time, visit.timezone)
  if (!start || start.getTime() <= now.getTime()) return null
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: visit.timezone }).format(now)
  const slots = await freeSlots(companyId, visit, await visitServiceIds(companyId, bookingId), today, count, weather.threatened)
  if (!slots.length) return null
  const token = randomBytes(32).toString("base64url")
  const res = await db.execute(sql`
    INSERT INTO flow_reschedules ("companyId", "bookingId", token_hash, old_date, old_time, slots, weather, expires_at)
    VALUES (${companyId}, ${bookingId}, ${hashToken(token)}, ${visit.date}, ${visit.time}, ${JSON.stringify(slots)}::jsonb, ${weather.kind}, ${start.toISOString()})
    ON CONFLICT ("companyId", "bookingId", old_date, old_time) DO NOTHING RETURNING id`)
  return rowsOf(res).length ? { token, slots } : null
}

/** Une proposition a-t-elle déjà été faite pour ce rendez-vous à cette date et cette heure ? */
export async function hasReschedule(companyId: number, bookingId: number, date: string, time: string): Promise<boolean> {
  return rowsOf(
    await db.execute(sql`
      SELECT 1 FROM flow_reschedules WHERE "companyId" = ${companyId} AND "bookingId" = ${bookingId} AND old_date = ${date} AND old_time = ${time}`),
  ).length > 0
}

/** Message non parti : la proposition est retirée, un nouvel envoi reste possible. */
export async function withdrawReschedule(companyId: number, token: string): Promise<void> {
  await db.execute(sql`DELETE FROM flow_reschedules WHERE "companyId" = ${companyId} AND token_hash = ${hashToken(token)} AND status = 'proposed'`)
}

type Row = { id: number; booking_id: number; old_date: string; old_time: string; slots: Slot[] | string; weather: string; expires_at: string | Date; status: string }

export type RescheduleView = { id: number; bookingId: number; oldDate: string; oldTime: string; slots: Slot[]; weather: Weather["kind"] }

/** Proposition encore utilisable (lecture seule : le GET n'écrit jamais). */
export async function loadReschedule(companyId: number, token: string, now: Date): Promise<RescheduleView | null> {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{32,64}$/.test(token)) return null
  const r = rowsOf<Row>(
    await db.execute(sql`
      SELECT id, "bookingId" AS booking_id, old_date::text AS old_date, old_time, slots, weather,
        to_char(expires_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS expires_at, status
      FROM flow_reschedules WHERE token_hash = ${hashToken(token)} AND "companyId" = ${companyId}`),
  )[0]
  if (!r || r.status !== "proposed" || new Date(r.expires_at).getTime() <= now.getTime()) return null
  const visit = await loadVisit(companyId, Number(r.booking_id))
  if (!visit || visit.date !== r.old_date || visit.time !== r.old_time) return null
  const slots = typeof r.slots === "string" ? (JSON.parse(r.slots) as Slot[]) : r.slots
  return { id: Number(r.id), bookingId: Number(r.booking_id), oldDate: r.old_date, oldTime: r.old_time, slots, weather: r.weather === "frost" ? "frost" : "rain" }
}

export type ChooseResult = { ok: true; slot: Slot } | { ok: false; error: string }

const GONE = "Ce lien n'est plus valable. Contactez directement l'entreprise."
const TAKEN = "Ce créneau n'est plus disponible. Merci d'en choisir un autre."

export async function chooseRescheduleSlot(companyId: number, token: string, index: number, now: Date = new Date()): Promise<ChooseResult> {
  const view = await loadReschedule(companyId, token, now)
  const slot = view && Number.isInteger(index) ? view.slots[index] : undefined
  if (!view || !slot) return { ok: false, error: GONE }
  const visit = await loadVisit(companyId, view.bookingId)
  if (!visit) return { ok: false, error: GONE }
  const open = await getAvailability(slot.date, visit.duration, visit.vehicles, undefined, companyId, await visitServiceIds(companyId, view.bookingId))
  if (!open.slots.includes(slot.time)) return { ok: false, error: TAKEN }
  const settings = await getSettings(companyId)
  const startMin = timeToMinutes(slot.time)
  const endMin = startMin + visit.duration

  const team = await getTeamContext(companyId) // L94 : test unique du mode équipe
  const outcome = await db.transaction(async (tx) => {
    // Même verrou que la réservation et la modification admin (entreprise + date cible).
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${companyId}, ${Number.parseInt(slot.date.replace(/-/g, "").slice(2), 10)})`)
    let staffId: number | null = null
    if (team) {
      // Garde le même collaborateur s'il est libre, sinon le premier libre.
      const [cur] = await tx.select({ staffId: bookingStaff.staffId }).from(bookingStaff).where(and(eq(bookingStaff.companyId, companyId), eq(bookingStaff.bookingId, view.bookingId)))
      const items = await tx.select({ serviceId: bookingItems.serviceId }).from(bookingItems).where(eq(bookingItems.bookingId, view.bookingId))
      staffId = await pickStaff(tx, {
        companyId,
        staff: team,
        date: slot.date,
        startMin,
        durationMin: visit.duration,
        serviceIds: items.map((i) => i.serviceId).filter((x): x is number => x != null),
        excludeBookingId: view.bookingId,
        preferStaffId: cur?.staffId,
      })
      if (staffId == null) return TAKEN
    } else {
      const active = await getActiveBookingsForDate(slot.date, companyId, view.bookingId)
      if (active.some((b) => startMin < timeToMinutes(b.endTime) + settings.bufferMin && endMin + settings.bufferMin > timeToMinutes(b.startTime))) return TAKEN
    }
    const external = await getExternalBusyForDate(companyId, slot.date)
    if (external.fullDay || external.ranges.some((r) => startMin < r.end && endMin > r.start)) return TAKEN
    if ((await countVehiclesForDate(slot.date, companyId, view.bookingId)) + visit.vehicles > settings.maxVehiclesPerDay) return TAKEN
    const used = await tx.execute(sql`
      UPDATE flow_reschedules SET status = 'chosen', new_date = ${slot.date}, new_time = ${slot.time}, chosen_at = ${now.toISOString()}
      WHERE id = ${view.id} AND "companyId" = ${companyId} AND status = 'proposed' RETURNING id`)
    if (!rowsOf(used).length) return GONE
    const moved = await tx.execute(sql`
      UPDATE bookings SET date = ${slot.date}, "startTime" = ${slot.time}, "endTime" = ${minutesToTime(endMin)},
        "reminderSentAt" = NULL, "updatedAt" = now()
      WHERE id = ${view.bookingId} AND "companyId" = ${companyId} AND status = 'confirmed'
        AND date = ${view.oldDate} AND "startTime" = ${view.oldTime} RETURNING id`)
    // Rendez-vous changé entre-temps : tout est annulé, la proposition comprise.
    if (!rowsOf(moved).length) tx.rollback()
    if (team && staffId != null) {
      await attachStaff(tx, { companyId, bookingId: view.bookingId, staffId, date: slot.date, startTime: slot.time, endTime: minutesToTime(endMin) })
    }
    return null
  }).catch((e: unknown) => {
    console.error("[flow] reschedule_error", { companyId, error: e instanceof Error ? e.name : "unknown" })
    return GONE
  })
  if (outcome) return { ok: false, error: outcome }

  // Rappel au pro recalculé pour la nouvelle date (table absente avant sa migration : rien à faire).
  await db
    .execute(sql`DELETE FROM notification_outbox WHERE "companyId" = ${companyId} AND "bookingId" = ${view.bookingId} AND type = 'pro_reminder'`)
    .catch(() => {})
  await sendBookingUpdatedEmail(view.bookingId).catch(() => {})
  // Repli sur l'e-mail du propriétaire du compte si l'e-mail professionnel n'est pas renseigné.
  const owner = settings.businessEmail?.trim()
    ? null
    : rowsOf(await db.execute(sql`SELECT email FROM companies WHERE id = ${companyId}`).catch(() => ({ rows: [] })))[0]
  const to = settings.businessEmail?.trim() || String((owner as { email?: string } | undefined)?.email ?? "").trim()
  if (!to) console.error("[flow] reschedule_pro_not_notified", { companyId, reason: "no_business_email" })
  else {
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    await sendEmail({
      to,
      subject: "Un client a déplacé son rendez-vous",
      html: `<p>${esc(visit.name)} a déplacé son rendez-vous du ${formatDateLong(view.oldDate)} à ${view.oldTime} au ${formatDateLong(slot.date)} à ${slot.time}, à la suite de l'alerte météo.</p>`,
    }).catch(() => console.error("[flow] reschedule_pro_not_notified", { companyId, reason: "send_failed" }))
  }
  return { ok: true, slot }
}
