"use server"

import { revalidatePath } from "next/cache"
import { and, eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookingItems, bookings } from "@/lib/db/schema"
import { requireCompanyMember, ALL_ROLES } from "@/lib/admin"
import { canSeeBooking, getTeamContext } from "@/lib/team/staff"
import { timeToMinutes } from "@/lib/booking/slot-times"
import { sendStatusChangeEmail } from "@/lib/email/notifications"
import { stampBookingCompletedAt, clearBookingCompletedAt } from "@/lib/notifications/completion"
import type { BookingStatus } from "@/lib/booking/status"
import { canUseFeature } from "@/lib/licensing/enforce"
import { safeSyncLeadFromBooking } from "@/lib/leads/server"
import { recreditGiftCardsForBooking } from "@/lib/gift-cards/queries"
import { closeBookingGiftSessions } from "@/lib/payments/queries"
import { consumeForCompletedBooking } from "@/lib/flow/store"
import { attachStaff, pickStaffForManager, releaseStaff } from "@/lib/team/staff-assignment"

/** Transitions de statut autorisées depuis le dashboard. */
const ALLOWED: Record<BookingStatus, BookingStatus[]> = {
  pending_deposit: ["confirmed", "cancelled"],
  confirmed: ["completed", "cancelled"],
  completed: [],
  cancelled: ["pending_deposit"],
}

export type ActionResult = { ok: boolean; error?: string }

/** Change le statut d'une réservation en respectant les transitions permises. */
export async function updateBookingStatus(
  bookingId: number,
  next: BookingStatus,
): Promise<ActionResult> {
  const member = await requireCompanyMember(ALL_ROLES)
  const { tenant } = member
  // L94 — le Collaborateur ne peut que TERMINER un rendez-vous qui est le sien (fin de visite).
  if (member.role === "EMPLOYEE" && !member.isSuperAdmin && (next !== "completed" || !(await canSeeBooking(tenant.id, member, bookingId)))) {
    return { ok: false, error: "Réservation introuvable." }
  }

  // Lecture scopée entreprise : une réservation d'un autre tenant est invisible.
  const rows = await db
    .select({
      date: bookings.date,
      startTime: bookings.startTime,
      endTime: bookings.endTime,
      status: bookings.status,
      customerEmail: bookings.customerEmail,
      customerPhone: bookings.customerPhone,
    })
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, tenant.id)))
    .limit(1)

  const current = rows[0]?.status as BookingStatus | undefined
  if (!current) return { ok: false, error: "Réservation introuvable." }

  if (!ALLOWED[current]?.includes(next)) {
    return { ok: false, error: `Transition ${current} → ${next} non autorisée.` }
  }

  const applyStatus = (executor: Pick<typeof db, "update">) =>
    executor
      .update(bookings)
      .set({ status: next, updatedAt: new Date() })
      .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, tenant.id)))
  // L94 — un annulé a libéré son collaborateur : en mode équipe, il en faut un libre pour le réactiver.
  const team = current === "cancelled" ? await getTeamContext(tenant.id) : null

  // `String()` : aucun rétrécissement du type de `next` pour la suite de la fonction.
  if (team) {
    const { date, startTime, endTime } = rows[0]
    const placed = await db.transaction(async (tx) => {
      const dateKey = Number.parseInt(String(date).replace(/-/g, "").slice(2), 10)
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${tenant.id}, ${dateKey})`)
      const items = await tx.select({ serviceId: bookingItems.serviceId }).from(bookingItems).where(eq(bookingItems.bookingId, bookingId))
      const startMin = timeToMinutes(startTime)
      const staffId = await pickStaffForManager(tx, {
        companyId: tenant.id,
        staff: team,
        date: String(date),
        startMin,
        durationMin: timeToMinutes(endTime) - startMin,
        serviceIds: items.map((i) => i.serviceId).filter((x): x is number => x != null),
        excludeBookingId: bookingId,
      })
      if (staffId == null) return false
      await applyStatus(tx)
      await attachStaff(tx, { companyId: tenant.id, bookingId, staffId, date: String(date), startTime, endTime })
      return true
    })
    if (!placed) return { ok: false, error: "Aucun collaborateur compétent n'est libre sur ce créneau." }
  } else if (String(next) === "cancelled") {
    // L74 (D3) — la part réglée par carte cadeau est rendue dans la même transaction.
    await db.transaction(async (tx) => {
      await applyStatus(tx)
      await recreditGiftCardsForBooking(tx, tenant.id, bookingId)
    })
    // L74 — aucune session avec carte ne reste payable après l'annulation.
    await closeBookingGiftSessions(tenant.id, bookingId)
    // L94 — libère le collaborateur attribué (comme l'annulation par le client).
    await releaseStaff(tenant.id, bookingId)
  } else {
    await applyStatus(db)
  }

  // Horodatage RÉEL de réalisation (LOT D) : posé au passage « terminé », effacé
  // si l'on quitte ce statut. Défensif (colonne via migration séparée), scopé
  // tenant, JAMAIS de modification du statut de paiement. La demande d'avis est
  // déclenchée par la présence de completed_at (jamais par l'heure prévue seule).
  if (next === "completed") {
    await stampBookingCompletedAt(tenant.id, bookingId)
    // L131 : décompte des produits suivis (non bloquant, une fois par réservation, feature vérifiée dedans).
    await consumeForCompletedBooking(tenant.id, bookingId)
  } else if (current === "completed" && next !== "completed") {
    await clearBookingCompletedAt(tenant.id, bookingId)
  }

  // Email au client pour les transitions qui le concernent (non bloquant).
  if (next === "confirmed" || next === "completed" || next === "cancelled") {
    await sendStatusChangeEmail(bookingId, next)
  }

  // CRM prospects (non bloquant, feature-gated) : la synchronisation ne fait
  // jamais régresser un prospect CLIENT et ne marque jamais LOST sur annulation.
  if (await canUseFeature(tenant.id, "leads_crm")) {
    await safeSyncLeadFromBooking({
      companyId: tenant.id,
      bookingId,
      status: next,
      customerEmail: rows[0]?.customerEmail ?? null,
      customerPhone: rows[0]?.customerPhone ?? null,
    })
  }

  revalidatePath("/admin", "layout")
  return { ok: true }
}

/** Met à jour les notes internes d'une réservation. */
export async function updateBookingNotes(
  bookingId: number,
  notes: string,
): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  await db
    .update(bookings)
    .set({ notes: notes.trim() || null, updatedAt: new Date() })
    .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, tenant.id)))
  revalidatePath("/admin", "layout")
  return { ok: true }
}
