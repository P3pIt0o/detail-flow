/**
 * L109 — Webhook Resend : rebonds, plaintes, ouvertures.
 * Signature au format Svix (utilisé par Resend) vérifiée, horodatage ± 5 min,
 * événement rejoué sans effet (identifiant svix-id mémorisé).
 */

import { createHmac, timingSafeEqual } from "node:crypto"
import { normalizeEmail } from "./token"

export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60
/**
 * Arrêt automatique au-delà de 0,1 % de plaintes sur 30 jours (seuil Gmail sous lequel rester).
 * Pas de minimum d'envois : sous 1 000 envois, une seule plainte suspend tout (réactivation à la main).
 */
export const COMPLAINT_RATE_LIMIT = 0.001

export function verifyResendSignature(input: {
  secret: string
  id: string | null
  timestamp: string | null
  signature: string | null
  body: string
  now?: Date
}): boolean {
  const { id, timestamp, signature, body } = input
  if (!input.secret || !id || !timestamp || !signature) return false
  const ts = Number(timestamp)
  if (!Number.isFinite(ts)) return false
  const nowSec = Math.floor((input.now ?? new Date()).getTime() / 1000)
  if (Math.abs(nowSec - ts) > SIGNATURE_TOLERANCE_SECONDS) return false
  const rawSecret = input.secret.startsWith("whsec_") ? input.secret.slice(6) : input.secret
  let key: Buffer
  try {
    key = Buffer.from(rawSecret, "base64")
  } catch {
    return false
  }
  if (!key.length) return false
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest()
  for (const part of signature.split(" ")) {
    const [version, value] = part.split(",", 2)
    if (version !== "v1" || !value) continue
    const received = Buffer.from(value, "base64")
    if (received.length === expected.length && timingSafeEqual(received, expected)) return true
  }
  return false
}

export interface WebhookStore {
  /** Mémorise l'événement ; false s'il a déjà été vu. */
  recordWebhookEvent(id: string, type: string): Promise<boolean>
  forgetWebhookEvent(id: string): Promise<void>
  blockEmail(email: string, reason: "bounced" | "complained"): Promise<void>
  markDeliveryByMessageId(messageId: string, change: "complained" | "opened"): Promise<boolean>
  complaintStats(sinceDays: number): Promise<{ sent: number; complaints: number }>
  pause(reason: string): Promise<void>
}

type ResendEvent = {
  type?: string
  data?: { email_id?: string; to?: string[] | string; bounce?: { type?: string } }
}

export type WebhookOutcome = "duplicate" | "ignored" | "blocked" | "opened" | "suspended"

export async function handleResendEvent(eventId: string, event: ResendEvent, store: WebhookStore): Promise<WebhookOutcome> {
  const type = String(event.type ?? "")
  if (!["email.bounced", "email.complained", "email.opened"].includes(type)) return "ignored"
  if (!(await store.recordWebhookEvent(eventId, type))) return "duplicate"
  try {
    const to = event.data?.to
    const emails = (Array.isArray(to) ? to : to ? [to] : []).map((e) => normalizeEmail(String(e))).filter(Boolean)
    const messageId = event.data?.email_id ? String(event.data.email_id) : null

    if (type === "email.opened") {
      if (messageId) await store.markDeliveryByMessageId(messageId, "opened")
      return "opened"
    }
    if (type === "email.bounced") {
      // Rebond temporaire : on ne bloque pas. Tout autre rebond (définitif ou non précisé) : blocage.
      if (/^(transient|temporary|soft)/i.test(String(event.data?.bounce?.type ?? ""))) return "ignored"
      for (const e of emails) await store.blockEmail(e, "bounced")
      return "blocked"
    }
    // Plainte : blocage définitif, puis contrôle du taux sur 30 jours.
    for (const e of emails) await store.blockEmail(e, "complained")
    // Le webhook couvre tout le compte Resend : une plainte sur un autre e-mail ne suspend pas la newsletter.
    if (!messageId || !(await store.markDeliveryByMessageId(messageId, "complained"))) return "blocked"
    const stats = await store.complaintStats(30)
    if (stats.sent > 0 && stats.complaints / stats.sent > COMPLAINT_RATE_LIMIT) {
      await store.pause(`Arrêt automatique : ${stats.complaints} plainte(s) pour ${stats.sent} envois sur 30 jours`)
      return "suspended"
    }
    return "blocked"
  } catch (error) {
    // Effet non appliqué : l'événement pourra être retraité au prochain envoi de Resend.
    await store.forgetWebhookEvent(eventId)
    throw error
  }
}
