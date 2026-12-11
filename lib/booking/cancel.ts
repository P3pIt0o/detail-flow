import "server-only"
import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { bookings } from "@/lib/db/schema"
import { canUseFeature } from "@/lib/licensing/enforce"
import { safeSyncLeadFromBooking } from "@/lib/leads/server"
import { recreditGiftCardsForBooking } from "@/lib/gift-cards/queries"
import { closeBookingGiftSessions } from "@/lib/payments/queries"
import { releaseStaff } from "@/lib/team/staff-assignment"

/**
 * ============================================================================
 *  ANNULATION D'UN RENDEZ-VOUS PAR LE CLIENT FINAL (jeton public)
 * ============================================================================
 *  Cœur métier PUR (aucune dépendance HTTP/headers) : testable directement en
 *  passant un `companyId` explicite, comme les requêtes de lecture scopées.
 *
 *  Sécurité multi-tenant : la réservation n'est retrouvée et modifiée QUE si
 *  `manageToken = token` ET `companyId = cid`. Le `companyId` provient
 *  exclusivement du contexte serveur (jamais du navigateur). Un jeton du
 *  tenant A ne peut donc jamais annuler une réservation du tenant B.
 *
 *  Aucune suppression : on bascule uniquement le statut vers `cancelled`
 *  (statut déjà utilisé par DetailFlow). Le créneau redevient disponible
 *  naturellement (`cancelled` n'est pas dans BLOCKING_STATUSES). Aucun
 *  remboursement Stripe n'est déclenché (V1) : le paiement enregistré est
 *  conservé tel quel.
 * ============================================================================
 */

export type CancelBookingResult =
  | { ok: true; bookingId: number }
  | { ok: false; code: "not_found" | "already_cancelled" | "completed" | "past" }

/** Vrai si le créneau (date + heure de début) est déjà passé. */
function isPast(dateStr: string, startTime: string): boolean {
  // Parse naïf `YYYY-MM-DDTHH:MM`. Suffisant pour empêcher l'annulation d'un
  // rendez-vous passé (garde de sécurité, pas de calcul comptable).
  const dt = new Date(`${dateStr}T${startTime || "00:00"}:00`)
  if (Number.isNaN(dt.getTime())) return false
  return dt.getTime() < Date.now()
}

/**
 * Prédicat d'AFFICHAGE : le RDV peut-il encore être annulé par le client ?
 * Mêmes règles que l'annulation serveur (source unique de vérité), utilisé par
 * la page de gestion pour masquer/afficher le bouton. La décision réelle reste
 * revalidée côté serveur dans `cancelBookingByToken` (le bouton n'est jamais
 * une autorité).
 */
export function isCancellableNow(b: { status: string; date: unknown; startTime: string }): boolean {
  if (b.status === "cancelled" || b.status === "completed") return false
  return !isPast(String(b.date), b.startTime)
}

/**
 * Annule une réservation à partir de son jeton public, pour l'entreprise
 * `companyId` (résolue côté serveur). Idempotence protégée : une réservation
 * déjà annulée renvoie `already_cancelled` (jamais de double annulation).
 */
export async function cancelBookingByToken(
  token: string,
  companyId: number,
): Promise<CancelBookingResult> {
  const clean = (token ?? "").trim()
  if (!clean) return { ok: false, code: "not_found" }

  const [existing] = await db
    .select({
      id: bookings.id,
      status: bookings.status,
      date: bookings.date,
      startTime: bookings.startTime,
      customerEmail: bookings.customerEmail,
      customerPhone: bookings.customerPhone,
    })
    .from(bookings)
    .where(and(eq(bookings.manageToken, clean), eq(bookings.companyId, companyId)))
    .limit(1)

  if (!existing) return { ok: false, code: "not_found" }
  if (existing.status === "cancelled") return { ok: false, code: "already_cancelled" }
  if (existing.status === "completed") return { ok: false, code: "completed" }
  if (isPast(String(existing.date), existing.startTime)) return { ok: false, code: "past" }

  // Mise à jour ATOMIQUE re-scopée (companyId + statut non-annulé) : une seconde
  // requête concurrente ne peut pas annuler deux fois (WHERE status <> cancelled).
  const updated = await db.transaction(async (tx) => {
    const rows = await tx
      .update(bookings)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(
        and(
          eq(bookings.id, existing.id),
          eq(bookings.companyId, companyId),
          eq(bookings.manageToken, clean),
        ),
      )
      .returning({ id: bookings.id })
    // L74 (D3) — carte cadeau recréditée une seule fois, dans la même transaction.
    if (rows.length) await recreditGiftCardsForBooking(tx, companyId, existing.id)
    return rows
  })

  if (!updated.length) return { ok: false, code: "not_found" }

  // L94 — libère le collaborateur attribué (silencieux si la fonction équipe n'est pas installée).
  await releaseStaff(companyId, existing.id)

  // L74 — aucune session avec carte ne reste payable après l'annulation.
  await closeBookingGiftSessions(companyId, existing.id)

  // CRM prospects (non bloquant, feature-gated) : une annulation ne marque
  // jamais LOST automatiquement (voir nextStatusFromBooking). Toute erreur est
  // isolée pour ne jamais empêcher l'annulation côté client.
  if (await canUseFeature(companyId, "leads_crm")) {
    await safeSyncLeadFromBooking({
      companyId,
      bookingId: existing.id,
      status: "cancelled",
      customerEmail: existing.customerEmail,
      customerPhone: existing.customerPhone,
    })
  }

  return { ok: true, bookingId: existing.id }
}
