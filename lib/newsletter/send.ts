import { Resend } from "resend"
import { legalConfig } from "@/config/legal"
import { hasUnsubscribeSecret } from "./token"

/**
 * L109 — Expéditeur DÉDIÉ aux nouveautés (ne touche pas lib/email/send.ts ni les
 * e-mails de réservation). Adresse distincte (`NEWSLETTER_FROM`, domaine différent
 * d'`EMAIL_FROM`) pour protéger la réputation des e-mails de réservation.
 */

export type NewsletterConfig = { ready: boolean; from: string | null; missing: string[]; problems: string[] }

function domainOf(value: string | undefined): string | null {
  if (!value) return null
  const angle = value.match(/<([^>]+)>/)
  const address = (angle ? angle[1] : value).trim().toLowerCase()
  const at = address.lastIndexOf("@")
  return at > 0 && /\.[a-z]{2,}$/.test(address) ? address.slice(at + 1) : null
}

export function newsletterConfig(env: NodeJS.ProcessEnv = process.env): NewsletterConfig {
  const missing: string[] = []
  const problems: string[] = []
  const from = env.NEWSLETTER_FROM?.trim() || null
  if (!from) missing.push("NEWSLETTER_FROM")
  if (!env.RESEND_WEBHOOK_SECRET?.trim()) missing.push("RESEND_WEBHOOK_SECRET")
  if (!env.RESEND_API_KEY?.trim()) missing.push("RESEND_API_KEY")
  if (!hasUnsubscribeSecret(env.BETTER_AUTH_SECRET)) missing.push("BETTER_AUTH_SECRET")
  if (from) {
    const d = domainOf(from)
    if (!d) problems.push("NEWSLETTER_FROM n'est pas une adresse valide.")
    else if (d === domainOf(env.EMAIL_FROM)) {
      problems.push("NEWSLETTER_FROM doit utiliser un autre domaine qu'EMAIL_FROM (ex. nouveautes.detailflow.fr).")
    }
  }
  return { ready: missing.length === 0 && problems.length === 0, from, missing, problems }
}

export type NewsletterMessage = {
  to: string
  subject: string
  html: string
  text: string
  unsubscribeUrl: string
  idempotencyKey: string
}

/**
 * `recipientError` : le refus vise CETTE adresse (adresse invalide), pas l'envoi en général. La ligne reste en échec,
 * n'est jamais retentée et ne compte pas pour l'arrêt automatique (sinon boucle suspension → réactivation → suspension).
 */
export type NewsletterSendResult = { ok: boolean; id?: string; error?: string; recipientError?: boolean }

/** Erreur Resend propre au destinataire : 422 de validation. `invalid_from_address` (422 aussi) reste une erreur globale. */
export function isRecipientError(error: { statusCode?: number | null; name?: string } | null | undefined): boolean {
  if (!error || error.statusCode !== 422) return false
  return error.name === "validation_error" || error.name === "invalid_parameter"
}
export type NewsletterSender = (message: NewsletterMessage) => Promise<NewsletterSendResult>

/** En-têtes exigés par Gmail / Yahoo pour les envois en nombre (désinscription en un clic). */
export function unsubscribeHeaders(unsubscribeUrl: string): Record<string, string> {
  return {
    "List-Unsubscribe": `<${unsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  }
}

let client: Resend | null = null

/** Envoi via Resend. Ne lève jamais. Refuse si la configuration est incomplète. */
export const sendNewsletterEmail: NewsletterSender = async (message) => {
  const config = newsletterConfig()
  if (!config.ready || !config.from) return { ok: false, error: "configuration incomplète" }
  try {
    client ??= new Resend(process.env.RESEND_API_KEY)
    const { data, error } = await client.emails.send(
      {
        from: config.from,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
        replyTo: legalConfig.email,
        headers: unsubscribeHeaders(message.unsubscribeUrl),
      },
      { idempotencyKey: message.idempotencyKey },
    )
    if (error) return { ok: false, error: error.message, recipientError: isRecipientError(error) }
    return { ok: true, id: data?.id }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "erreur inconnue" }
  }
}
