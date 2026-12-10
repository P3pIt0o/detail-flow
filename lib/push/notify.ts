import "server-only"
import * as store from "@/lib/push/store"
import { buildPushMessage, eventKeyFor, wantsEvent, type PushEvent } from "@/lib/push/types"
import { getVapidConfig, sendWebPush, type PushTarget, type VapidConfig } from "@/lib/push/web-push"

/**
 * L123 — envoi d'une notification aux appareils d'une entreprise.
 *
 * - Ne lève JAMAIS : une réservation, une annulation, une demande ou un paiement
 *   ne dépend pas de la notification (sans clés VAPID ou sans migration : rien).
 * - Au plus une fois : l'événement est réservé en base AVANT l'envoi ; un envoi
 *   raté n'est pas rejoué.
 * - Cloisonnement : seuls les appareils de `event.companyId` dont l'utilisateur
 *   est encore membre reçoivent.
 * - 404/410 du service d'envoi : l'appareil n'existe plus, abonnement supprimé.
 */

export type NotifyDeps = {
  vapid: () => VapidConfig | null
  listRecipients: typeof store.listRecipients
  claimDelivery: typeof store.claimDelivery
  hasDelivery: typeof store.hasDelivery
  loadBookingSlot: typeof store.loadBookingSlot
  removeSubscriptionById: typeof store.removeSubscriptionById
  send: (target: PushTarget, payload: unknown, vapid: VapidConfig) => Promise<{ status: number }>
}

const defaultDeps: NotifyDeps = {
  vapid: () => getVapidConfig(),
  listRecipients: store.listRecipients,
  claimDelivery: store.claimDelivery,
  hasDelivery: store.hasDelivery,
  loadBookingSlot: store.loadBookingSlot,
  removeSubscriptionById: store.removeSubscriptionById,
  send: (target, payload, vapid) => sendWebPush(target, payload, vapid),
}

export async function notifyPushEvent(event: PushEvent, deps: NotifyDeps = defaultDeps): Promise<void> {
  try {
    const vapid = deps.vapid()
    if (!vapid) return

    const recipients = (await deps.listRecipients(event.companyId)).filter((r) => wantsEvent(r.disabledTypes, event.kind))
    if (recipients.length === 0) return

    const booking = event.kind === "custom_request" ? null : await deps.loadBookingSlot(event.companyId, event.bookingId)
    if (event.kind !== "custom_request" && !booking) return

    if (!(await deps.claimDelivery(event.companyId, eventKeyFor(event)))) return

    const alreadyNotifiedCreation =
      event.kind === "booking_paid" && (await deps.hasDelivery(event.companyId, `booking_created:${event.bookingId}`))
    const message = buildPushMessage(event, booking, { alreadyNotifiedCreation })

    await Promise.allSettled(
      recipients.map(async (r) => {
        const { status } = await deps.send({ endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth }, message, vapid)
        if (status === 404 || status === 410) await deps.removeSubscriptionById(event.companyId, r.id)
      }),
    )
  } catch (err) {
    if (!store.isMissingPushTable(err)) {
      const e = err as { code?: string } | null
      console.error("[push] envoi impossible", { kind: event.kind, companyId: event.companyId, code: e?.code ?? "inconnu" })
    }
  }
}
