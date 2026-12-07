import "server-only"
import { Resend } from "resend"
import { htmlToPlainText } from "./plain-text"

/**
 * Client Resend + helper d'envoi centralisé.
 *
 * - `RESEND_API_KEY` : requis pour envoyer réellement. Absent → on log et on
 *   ignore (utile en preview / avant configuration).
 * - `EMAIL_FROM` : expéditeur vérifié (ex. "DetailFlow <contact@mondomaine.fr>").
 *   Par défaut on utilise l'expéditeur de test Resend `onboarding@resend.dev`,
 *   qui fonctionne sans domaine vérifié mais n'envoie qu'à des adresses de test
 *   limitées. Le professionnel devra vérifier son domaine pour la production.
 */

const apiKey = process.env.RESEND_API_KEY
const resend = apiKey ? new Resend(apiKey) : null

const DEFAULT_FROM = "DetailFlow <onboarding@resend.dev>"

export type SendResult = { ok: boolean; id?: string; error?: string; skipped?: boolean }

type EmailAttachment = {
  filename: string
  content: Buffer
}

type SendArgs = {
  to: string | string[]
  subject: string
  html: string
  /** Version texte ; par défaut dérivée du HTML (L119, liens conservés). */
  text?: string
  /** Nom d'expéditeur affiché (ex. nom de l'entreprise). */
  fromName?: string
  replyTo?: string
  /** Adresse d'expédition d'un domaine dédié (prospection) à la place d'`EMAIL_FROM`. */
  fromAddress?: string
  attachments?: EmailAttachment[]
  /** Version texte (facultative). */
  text?: string
  /** En-têtes supplémentaires (ex. `List-Unsubscribe`, L110). */
  headers?: Record<string, string>
}

/** Nettoie un nom d'expéditeur (retire caractères interdits dans un en-tête). */
function sanitizeName(name?: string): string {
  return (name ?? "").replace(/[<>\r\n"]/g, "").trim()
}

/** Extrait l'adresse email d'une valeur "Nom <email@domaine>" ou "email@domaine". */
function extractAddress(value: string): string | null {
  const angle = value.match(/<([^>]+)>/)
  const raw = (angle ? angle[1] : value).trim()
  return /\S+@\S+\.\S+/.test(raw) ? raw : null
}

/**
 * Construit l'adresse "from".
 *
 * Point 19 : le NOM affiché doit toujours être celui de l'entreprise du tenant
 * (`fromName`) quand il est fourni — même lorsque `EMAIL_FROM` est configuré.
 * On réutilise alors uniquement l'ADRESSE vérifiée d'`EMAIL_FROM` et on lui
 * applique le nom du tenant. Sans `fromName`, on garde `EMAIL_FROM` tel quel.
 */
function resolveFrom(fromName?: string): string {
  const configured = process.env.EMAIL_FROM
  const safeName = sanitizeName(fromName)

  if (configured) {
    if (safeName) {
      const address = extractAddress(configured)
      if (address) return `${safeName} <${address}>`
    }
    return configured
  }

  if (safeName) {
    // Pas de domaine vérifié : on garde l'expéditeur de test Resend.
    return `${safeName} <onboarding@resend.dev>`
  }
  return DEFAULT_FROM
}

/**
 * Envoi d'un email. Ne lève jamais : renvoie un résultat structuré pour ne
 * pas casser le flux de réservation si l'email échoue.
 */
export async function sendEmail(args: SendArgs): Promise<SendResult> {
  if (!resend) {
    console.log("[v0] Email non envoyé (RESEND_API_KEY manquante) —", args.subject)
    return { ok: false, skipped: true, error: "RESEND_API_KEY manquante" }
  }
  try {
    const { data, error } = await resend.emails.send({
      from: args.fromAddress ? `${sanitizeName(args.fromName)} <${args.fromAddress}>`.trim() : resolveFrom(args.fromName),
      to: args.to,
      subject: args.subject,
      html: args.html,
      text: args.text ?? htmlToPlainText(args.html),
      ...(args.replyTo ? { replyTo: args.replyTo } : {}),
      ...(args.text ? { text: args.text } : {}),
      ...(args.headers && Object.keys(args.headers).length ? { headers: args.headers } : {}),
      ...(args.attachments?.length
        ? { attachments: args.attachments.map((a) => ({ filename: a.filename, content: a.content })) }
        : {}),
    })
    if (error) {
      console.log("[v0] Erreur envoi email:", error.message)
      return { ok: false, error: error.message }
    }
    return { ok: true, id: data?.id }
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inconnue"
    console.log("[v0] Exception envoi email:", message)
    return { ok: false, error: message }
  }
}
