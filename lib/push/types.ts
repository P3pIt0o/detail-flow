/**
 * L123 — notifications sur le téléphone : types, liste des adresses d'envoi
 * acceptées et textes affichés. Module pur (aucun accès base ni réseau),
 * partagé entre le serveur et le navigateur.
 */

export const PUSH_EVENT_TYPES = ["booking_created", "booking_cancelled", "custom_request", "payment_received", "flow_proposals"] as const
export type PushEventType = (typeof PUSH_EVENT_TYPES)[number]

export const PUSH_EVENT_LABELS: Record<PushEventType, string> = {
  booking_created: "Nouvelle réservation",
  booking_cancelled: "Annulation",
  custom_request: "Demande spéciale",
  payment_received: "Paiement reçu",
  flow_proposals: "Propositions de Flow",
}

/** Événements métier émis par le serveur. */
export type PushEvent =
  | { kind: "booking_created"; companyId: number; bookingId: number }
  | { kind: "booking_paid"; companyId: number; bookingId: number }
  | { kind: "booking_cancelled"; companyId: number; bookingId: number }
  | { kind: "custom_request"; companyId: number; requestId: number }

/**
 * Types de réglage qui déclenchent l'envoi : un appareil reçoit l'événement si
 * AU MOINS un de ces types est activé. Réservation payée en ligne = une seule
 * notification, qui couvre « Nouvelle réservation » et « Paiement reçu ».
 */
export function eventTypesFor(kind: PushEvent["kind"]): PushEventType[] {
  switch (kind) {
    case "booking_created":
      return ["booking_created"]
    case "booking_paid":
      return ["booking_created", "payment_received"]
    case "booking_cancelled":
      return ["booking_cancelled"]
    case "custom_request":
      return ["custom_request"]
  }
}

export function eventKeyFor(event: PushEvent): string {
  return event.kind === "custom_request" ? `custom_request:${event.requestId}` : `${event.kind}:${event.bookingId}`
}

export function wantsEvent(disabledTypes: readonly string[], kind: PushEvent["kind"]): boolean {
  return eventTypesFor(kind).some((t) => !disabledTypes.includes(t))
}

/** Ne garde que des types connus, sans doublon (ordre stable). */
export function normalizeDisabledTypes(raw: unknown): PushEventType[] {
  if (!Array.isArray(raw)) return []
  return PUSH_EVENT_TYPES.filter((t) => raw.includes(t))
}

/* ------------------------- Adresses d'envoi acceptées ------------------------ */

/** Services d'envoi des navigateurs connus (Chrome/Android, Safari, Firefox, Edge). */
const ALLOWED_PUSH_HOSTS = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "push.apple.com",
  "push.services.mozilla.com",
  "notify.windows.com",
]

/** https uniquement, port standard, sans identifiants, hôte d'un service connu. */
export function isAllowedPushEndpoint(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 1024) return false
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol !== "https:" || url.username || url.password) return false
  if (url.port && url.port !== "443") return false
  const host = url.hostname.toLowerCase()
  return ALLOWED_PUSH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))
}

function b64urlBytes(value: unknown): number | null {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+={0,2}$/.test(value) || value.length > 200) return null
  return Buffer.from(value, "base64url").length
}

export type SubscriptionInput = { endpoint: string; p256dh: string; auth: string }

/** Valide l'abonnement envoyé par le navigateur (adresse + clés). */
export function parseSubscriptionInput(raw: unknown): SubscriptionInput | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } | null }
  if (!isAllowedPushEndpoint(r.endpoint)) return null
  const p256dh = r.keys?.p256dh
  const auth = r.keys?.auth
  if (b64urlBytes(p256dh) !== 65 || Buffer.from(p256dh as string, "base64url")[0] !== 0x04) return null
  if (b64urlBytes(auth) !== 16) return null
  return { endpoint: r.endpoint, p256dh: p256dh as string, auth: auth as string }
}

/* ------------------------------ Texte affiché ------------------------------- */

export type PushMessage = { title: string; body: string; url: string; tag: string }

/** « le 3 décembre à 14:00 » — jamais de nom, d'adresse, de téléphone ni de montant. */
export function formatAppointment(date: string, startTime: string): string {
  const d = new Date(`${date}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return ""
  const day = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" }).format(d)
  const time = /^\d{2}:\d{2}/.test(startTime) ? startTime.slice(0, 5) : ""
  return time ? `le ${day} à ${time}` : `le ${day}`
}

function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

export function buildPushMessage(
  event: PushEvent,
  booking: { date: string; startTime: string } | null,
  opts: { alreadyNotifiedCreation?: boolean } = {},
): PushMessage {
  const when = booking ? capitalize(formatAppointment(booking.date, booking.startTime)) : ""
  switch (event.kind) {
    case "booking_created":
      return {
        title: "Nouvelle réservation",
        body: when || "Ouvrez DetailFlow pour la voir.",
        url: `/admin/clients/reservation/${event.bookingId}`,
        tag: `booking-${event.bookingId}`,
      }
    case "booking_paid":
      return {
        title: opts.alreadyNotifiedCreation ? "Paiement reçu" : "Nouvelle réservation, paiement reçu",
        body: when || "Ouvrez DetailFlow pour la voir.",
        url: `/admin/clients/reservation/${event.bookingId}`,
        tag: `booking-${event.bookingId}`,
      }
    case "booking_cancelled":
      return {
        title: "Rendez-vous annulé par le client",
        body: when || "Ouvrez DetailFlow pour le voir.",
        url: `/admin/clients/reservation/${event.bookingId}`,
        tag: `booking-${event.bookingId}`,
      }
    case "custom_request":
      return {
        title: "Nouvelle demande spéciale",
        body: "Ouvrez DetailFlow pour la consulter.",
        url: `/admin/demandes/${event.requestId}`,
        tag: `request-${event.requestId}`,
      }
  }
}
