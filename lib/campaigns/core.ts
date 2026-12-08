/**
 * L90 — Campagnes et relances clients : règles PURES (aucun accès base, aucun
 * secret lu ici). Tout ce qui décide « à qui », « combien », « quand » et
 * « avec quel lien » est ici, testé sans base.
 */

import { OFFRE_UNIQUE } from "@/lib/pricing/offer-mode"

/* --------------------------------- Valeurs -------------------------------- */

export const CAMPAIGN_SEGMENTS = ["inactive_3m", "inactive_6m", "inactive_12m", "service", "all"] as const
export type CampaignSegment = (typeof CAMPAIGN_SEGMENTS)[number]
export const CAMPAIGN_CHANNELS = ["email", "sms"] as const
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number]

export const SEGMENT_LABELS: Record<CampaignSegment, string> = {
  inactive_3m: "Sans visite depuis 3 mois",
  inactive_6m: "Sans visite depuis 6 mois",
  inactive_12m: "Sans visite depuis 12 mois",
  service: "Clients d'une prestation",
  all: "Tous mes clients ayant déjà réservé",
}
export const CHANNEL_LABELS: Record<CampaignChannel, string> = { email: "E-mail", sms: "SMS" }

const SEGMENT_MONTHS: Partial<Record<CampaignSegment, number>> = { inactive_3m: 3, inactive_6m: 6, inactive_12m: 12 }

/** Décision technique (à confirmer par Clément) : 100 messages / heure / entreprise. */
export const CAMPAIGN_HOURLY_LIMIT = 100
/**
 * Fenêtre glissante de la limite : 55 min et non 60, pour que la passe cron située
 * une heure plus tard (toutes les 30 min, avec un léger décalage) ne soit pas repoussée.
 */
export const CAMPAIGN_HOURLY_WINDOW_MS = 55 * 60_000
export const SMS_START_HOUR = 8
export const SMS_END_HOUR = 20
export const CLICK_ATTRIBUTION_DAYS = 30
export const MAX_SCHEDULE_DAYS = 60
export const EMAIL_SUBJECT_MAX = 120
export const EMAIL_BODY_MAX = 3000
export const SMS_BODY_MAX = 480
/** Un envoi resté « en cours » plus longtemps est marqué « à vérifier » (jamais renvoyé). */
export const STALE_SENDING_MINUTES = 15

/**
 * Budget de temps de la passe cron (la route a `maxDuration = 300` s et lance d'abord
 * les notifications) : 180 s au plus pour la passe, et jamais au-delà de 280 s depuis
 * le début de la route. Après l'échéance, plus rien n'est réclamé.
 */
export const CAMPAIGN_PASS_BUDGET_MS = 180_000
export const CAMPAIGN_ROUTE_BUDGET_MS = 280_000

export function campaignPassDeadline(routeStartMs: number, nowMs: number): number {
  return Math.min(routeStartMs + CAMPAIGN_ROUTE_BUDGET_MS, nowMs + CAMPAIGN_PASS_BUDGET_MS)
}

/** Statuts de réservation qui prouvent une relation client réelle. */
const VISIT_STATUSES = new Set(["confirmed", "completed"])

export const DEFAULT_TEMPLATES: Record<CampaignChannel, { subject: string; body: string }> = {
  email: {
    subject: "Et si on redonnait de l'éclat à votre véhicule ?",
    body: "Bonjour {prénom},\n\nCela fait un moment que nous ne nous sommes pas vus. Réservez votre prochain créneau en ligne, nous serons ravis de vous retrouver.",
  },
  sms: {
    subject: "",
    body: "Bonjour {prénom}, cela fait un moment ! Réservez votre prochain créneau en ligne, nous serons ravis de vous retrouver.",
  },
}

/* ------------------------------- Interrupteur ------------------------------ */

type Env = Record<string, string | undefined>

/** `CAMPAIGNS_ENABLED` absent ou ≠ "true" : création et envoi refusés. */
export function campaignsEnabled(env: Env = process.env): boolean {
  return env.CAMPAIGNS_ENABLED === "true"
}

/**
 * Plafond horaire des e-mails de campagne, toutes entreprises confondues : le quota
 * Resend est partagé avec les e-mails transactionnels. Réglable par
 * `CAMPAIGNS_EMAIL_HOURLY_LIMIT` ; absent ou invalide = la limite d'une entreprise.
 */
export function campaignGlobalEmailLimit(env: Env = process.env): number {
  const raw = env.CAMPAIGNS_EMAIL_HOURLY_LIMIT ?? ""
  return /^[1-9]\d{0,6}$/.test(raw) ? Number(raw) : CAMPAIGN_HOURLY_LIMIT
}

/** Plafond réellement appliqué à une entreprise, affiché dans l'assistant. */
export function campaignHourlyLimit(channel: CampaignChannel, env: Env = process.env): number {
  return channel === "email" ? Math.min(CAMPAIGN_HOURLY_LIMIT, campaignGlobalEmailLimit(env)) : CAMPAIGN_HOURLY_LIMIT
}

export const CAMPAIGNS_DISABLED_MESSAGE = "Les campagnes sont momentanément indisponibles. Réessayez plus tard."
export const CAMPAIGNS_MIGRATION_MESSAGE = "Les campagnes ne sont pas encore disponibles sur votre espace."
export const CAMPAIGNS_LOCKED_MESSAGE = OFFRE_UNIQUE
  ? "Les campagnes sont incluses dans l'offre DetailFlow."
  : "Les campagnes sont incluses dans les offres Performance et Équipe."

/* ------------------------------ Contacts -------------------------------- */

export function normalizeCampaignEmail(value: string | null | undefined): string | null {
  const v = (value ?? "").trim().toLowerCase()
  if (v.length < 6 || v.length > 254) return null
  return /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:.]{2,}$/.test(v) ? v : null
}

/** Même normalisation que `normalizeFrenchMobile` (lib/sms/send.ts), sans dépendance serveur. */
export function normalizeCampaignPhone(value: string | null | undefined): string | null {
  let digits = (value ?? "").replace(/[^\d+]/g, "")
  if (digits.startsWith("+")) digits = digits.slice(1)
  if (digits.startsWith("00")) digits = digits.slice(2)
  if (digits.startsWith("0") && digits.length === 10) digits = "33" + digits.slice(1)
  return /^\d{8,15}$/.test(digits) ? digits : null
}

export function firstNameOf(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? ""
}

/* ------------------------------- Dates ---------------------------------- */

function pad(n: number): string {
  return String(n).padStart(2, "0")
}

/** Date `YYYY-MM-DD` d'il y a `n` mois (jour ramené à la fin du mois si besoin). */
export function monthsAgo(today: string, n: number): string {
  const [y, m, d] = today.split("-").map(Number)
  let year = y
  let month = m - n
  while (month < 1) {
    month += 12
    year -= 1
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${pad(month)}-${pad(Math.min(d, lastDay))}`
}

function zonedParts(now: Date, timeZone: string): { date: string; hour: number; weekday: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    weekday: "short",
  }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")), weekday: get("weekday") }
}

/** Date du jour dans le fuseau de l'entreprise. */
export function localDate(now: Date, timeZone: string): string {
  return zonedParts(now, safeZone(timeZone)).date
}

function safeZone(tz: string | null | undefined): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz || "Europe/Paris" })
    return tz || "Europe/Paris"
  } catch {
    return "Europe/Paris"
  }
}

/** SMS : de 8 h à 20 h (heure de l'entreprise), jamais le dimanche. Jours fériés non gérés. */
export function smsWindowOpen(now: Date, timeZone: string): boolean {
  const p = zonedParts(now, safeZone(timeZone))
  if (p.weekday === "Sun") return false
  return p.hour >= SMS_START_HOUR && p.hour < SMS_END_HOUR
}

/* ------------------------------- Audience ------------------------------- */

export type HistoryRow = {
  email: string | null
  phone: string | null
  name: string
  /** `YYYY-MM-DD` (date locale du RDV). */
  date: string
  status: string
  isDemo: boolean
  serviceIds: number[]
}

export type UnsubscribedSets = { emails: Set<string>; phones: Set<string> }

export type AudienceRecipient = { contactKey: string; email: string | null; phone: string | null; name: string }
export type Audience = { recipients: AudienceRecipient[]; excludedUnsubscribed: number }

/**
 * Calcule les destinataires d'un segment.
 * Contactable = au moins une réservation PASSÉE confirmée ou terminée, hors démo
 * (décision de consentement : client existant uniquement). Un RDV à venir ne compte
 * pas comme visite et exclut le client des relances d'inactivité.
 * Un contact = une adresse du canal (e-mail ou mobile normalisé), dédoublonnée.
 */
export function buildAudience(input: {
  rows: HistoryRow[]
  segment: CampaignSegment
  serviceId?: number | null
  channel: CampaignChannel
  today: string
  unsubscribed: UnsubscribedSets
}): Audience {
  type Acc = {
    lastPast: string | null
    lastPastRow: HistoryRow | null
    hasUpcoming: boolean
    services: Set<number>
    emails: Set<string>
    phones: Set<string>
  }
  const byKey = new Map<string, Acc>()
  for (const r of input.rows) {
    // Acompte en attente : jamais une visite, mais un RDV à venir à ne pas relancer.
    const awaitingDeposit = r.status === "pending_deposit" && r.date >= input.today
    if (r.isDemo || (!VISIT_STATUSES.has(r.status) && !awaitingDeposit)) continue
    const email = normalizeCampaignEmail(r.email)
    const phone = normalizeCampaignPhone(r.phone)
    const key = input.channel === "email" ? email : phone
    if (!key) continue
    const acc =
      byKey.get(key) ??
      ({ lastPast: null, lastPastRow: null, hasUpcoming: false, services: new Set(), emails: new Set(), phones: new Set() } as Acc)
    if (email) acc.emails.add(email)
    if (phone) acc.phones.add(phone)
    if (r.date >= input.today) {
      acc.hasUpcoming = true
    } else {
      for (const s of r.serviceIds) acc.services.add(s)
      if (!acc.lastPast || r.date > acc.lastPast) {
        acc.lastPast = r.date
        acc.lastPastRow = r
      }
    }
    byKey.set(key, acc)
  }

  const months = SEGMENT_MONTHS[input.segment]
  const threshold = months ? monthsAgo(input.today, months) : null
  const recipients: AudienceRecipient[] = []
  let excludedUnsubscribed = 0
  for (const [key, acc] of [...byKey.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!acc.lastPast || !acc.lastPastRow) continue
    if (threshold && (acc.hasUpcoming || acc.lastPast > threshold)) continue
    if (input.segment === "service" && !(input.serviceId != null && acc.services.has(input.serviceId))) continue
    const unsub =
      [...acc.emails].some((e) => input.unsubscribed.emails.has(e)) ||
      [...acc.phones].some((p) => input.unsubscribed.phones.has(p))
    if (unsub) {
      excludedUnsubscribed += 1
      continue
    }
    recipients.push({
      contactKey: key,
      email: normalizeCampaignEmail(acc.lastPastRow.email),
      phone: normalizeCampaignPhone(acc.lastPastRow.phone),
      name: (acc.lastPastRow.name ?? "").trim(),
    })
  }
  return { recipients, excludedUnsubscribed }
}

/* --------------------------------- Textes -------------------------------- */

const FIRST_NAME_TOKEN = /\{pr[ée]nom\}/g

export function personalize(body: string, firstName: string): string {
  if (!firstName) return body.replace(/\s*\{pr[ée]nom\}/g, "")
  return body.replace(FIRST_NAME_TOKEN, firstName)
}

// Alphabet GSM 03.38 (base) et caractères d'extension (comptent double).
const GSM_BASIC = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
)
const GSM_EXT = new Set("^{}\\[~]|€\f")

/** Nombre de segments SMS facturés (1 crédit = 1 segment). */
export function smsSegmentCount(text: string): number {
  if (!text) return 0
  let units = 0
  let gsm = true
  for (const ch of text) {
    if (GSM_BASIC.has(ch)) units += 1
    else if (GSM_EXT.has(ch)) units += 2
    else {
      gsm = false
      break
    }
  }
  if (gsm) return units <= 160 ? 1 : Math.ceil(units / 153)
  const len = [...text].reduce((n, ch) => n + (ch.codePointAt(0)! > 0xffff ? 2 : 1), 0)
  return len <= 70 ? 1 : Math.ceil(len / 67)
}

/** Texte SMS final : entreprise, message, liens de réservation et de désinscription (comptés). */
export function buildSmsText(
  body: string,
  ctx: { firstName: string; companyName: string; bookingUrl: string; unsubscribeUrl: string },
): string {
  const company = ctx.companyName.replace(/[\r\n]+/g, " ").trim()
  return `${company} : ${personalize(body, ctx.firstName).trim()}\nRéserver : ${ctx.bookingUrl}\nSe désinscrire : ${ctx.unsubscribeUrl}`
}

/**
 * Canal avec lequel passer l'étape « À qui ? » : le canal courant s'il a des
 * destinataires, sinon l'autre ; null si personne n'est joignable.
 */
export function channelForContinue(channel: CampaignChannel, count: number | null, otherCount: number | null): CampaignChannel | null {
  if (count) return channel
  if (otherCount) return channel === "email" ? "sms" : "email"
  return null
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** E-mail de campagne : texte échappé, bouton « Réserver » (lien suivi), désinscription obligatoire. */
export function buildCampaignEmailHtml(ctx: {
  companyName: string
  body: string
  firstName: string
  clickUrl: string
  unsubscribeUrl: string
}): string {
  const company = escapeHtml(ctx.companyName)
  const text = escapeHtml(personalize(ctx.body, ctx.firstName).trim()).replace(/\r?\n/g, "<br>")
  return `<!doctype html><html lang="fr"><body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,sans-serif;color:#0f172a">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px">
<p style="margin:0 0 16px;font-weight:bold">${company}</p>
<p style="margin:0 0 24px;line-height:1.5">${text}</p>
<p style="margin:0 0 24px"><a href="${escapeHtml(ctx.clickUrl)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:bold">Réserver</a></p>
<p style="margin:0;font-size:12px;color:#64748b">Vous recevez ce message car vous êtes client de ${company}. <a href="${escapeHtml(ctx.unsubscribeUrl)}" style="color:#64748b">Se désinscrire</a></p>
</div></body></html>`
}

/* ------------------------------ Limites et crédits ------------------------- */

export function hourlyAllowance(sentInLastHour: number, limit: number = CAMPAIGN_HOURLY_LIMIT): number {
  return Math.max(0, limit - Math.max(0, sentInLastHour))
}

/** Durée estimée de l'envoi d'après la limite horaire (affichée dans l'assistant). */
export function estimatedSendLabel(recipients: number, channel: CampaignChannel, limit: number = CAMPAIGN_HOURLY_LIMIT): string {
  if (!(recipients > 0)) return ""
  const hours = Math.ceil(recipients / Math.max(1, limit))
  if (hours <= 1) return "moins d'une heure"
  return channel === "sms"
    ? `environ ${hours} heures d'envoi, entre ${SMS_START_HOUR} h et ${SMS_END_HOUR} h`
    : `environ ${hours} heures`
}

export function insufficientCreditsMessage(needed: number, balance: number): string {
  const missing = needed - balance
  const word = missing > 1 ? "crédits" : "crédit"
  return `Il vous manque ${missing} ${word} SMS (${needed} nécessaires, ${balance} disponibles). Aucun message n'a été envoyé.`
}

/** Refus Resend passager (cadence, quota, clé absente) : rien n'est parti, à retenter plus tard. */
export function classifyEmailFailure(error: string | undefined): "failed" | "retry" {
  return /too many requests|rate.?limit|quota|RESEND_API_KEY/i.test(error ?? "") ? "retry" : "failed"
}

/** Erreurs où le SMS a pu partir : jamais renvoyé, crédit non rendu, ligne « à vérifier ». */
export function classifySmsFailure(error: string | undefined): "failed" | "uncertain" {
  return error === "Erreur réseau AllMySMS" || error === "Réponse AllMySMS invalide" ? "uncertain" : "failed"
}

/* -------------------------------- Brouillon ------------------------------- */

export type ValidDraft = {
  segment: CampaignSegment
  serviceId: number | null
  channel: CampaignChannel
  subject: string | null
  body: string
  scheduledAt: Date
}

export type DraftInput = {
  segment?: unknown
  serviceId?: unknown
  channel?: unknown
  subject?: unknown
  body?: unknown
  sendMode?: unknown
  scheduledLocal?: unknown
  smsConsent?: unknown
}

/** RGPD : le pro confirme que ses clients ont accepté de recevoir ses SMS. */
export const SMS_CONSENT_ERROR = "Confirmez que vos clients ont accepté de recevoir vos SMS."

export function validateDraft(
  input: DraftInput,
  now: Date,
  toInstant: (date: string, time: string) => Date | null,
): { ok: true; draft: ValidDraft } | { ok: false; error: string } {
  const segment = input.segment as CampaignSegment
  if (!CAMPAIGN_SEGMENTS.includes(segment)) return { ok: false, error: "Choisissez à qui envoyer la campagne." }
  const channel = input.channel as CampaignChannel
  if (!CAMPAIGN_CHANNELS.includes(channel)) return { ok: false, error: "Choisissez e-mail ou SMS." }

  let serviceId: number | null = null
  if (segment === "service") {
    const raw = String(input.serviceId ?? "")
    if (!/^\d{1,9}$/.test(raw) || Number(raw) <= 0) return { ok: false, error: "Choisissez une prestation." }
    serviceId = Number(raw)
  }

  const body = typeof input.body === "string" ? input.body.trim() : ""
  if (!body) return { ok: false, error: "Écrivez le message." }
  let subject: string | null = null
  if (channel === "email") {
    subject = typeof input.subject === "string" ? input.subject.replace(/[\r\n]+/g, " ").trim() : ""
    if (!subject) return { ok: false, error: "Écrivez l'objet de l'e-mail." }
    if (subject.length > EMAIL_SUBJECT_MAX) return { ok: false, error: `L'objet ne doit pas dépasser ${EMAIL_SUBJECT_MAX} caractères.` }
    if (body.length > EMAIL_BODY_MAX) return { ok: false, error: `Le message ne doit pas dépasser ${EMAIL_BODY_MAX} caractères.` }
  } else if (body.length > SMS_BODY_MAX) {
    return { ok: false, error: `Le SMS ne doit pas dépasser ${SMS_BODY_MAX} caractères.` }
  }
  if (channel === "sms" && input.smsConsent !== true) return { ok: false, error: SMS_CONSENT_ERROR }

  let scheduledAt = now
  if (input.sendMode === "later") {
    const m = typeof input.scheduledLocal === "string" ? input.scheduledLocal.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/) : null
    const at = m ? toInstant(m[1], m[2]) : null
    if (!at || Number.isNaN(at.getTime())) return { ok: false, error: "Choisissez une date et une heure valides." }
    if (at.getTime() <= now.getTime()) return { ok: false, error: "Choisissez une date à venir." }
    if (at.getTime() > now.getTime() + MAX_SCHEDULE_DAYS * 86400000)
      return { ok: false, error: `Programmez la campagne dans les ${MAX_SCHEDULE_DAYS} prochains jours.` }
    scheduledAt = at
  } else if (input.sendMode !== "now") {
    return { ok: false, error: "Choisissez quand envoyer la campagne." }
  }

  return { ok: true, draft: { segment, serviceId, channel, subject, body, scheduledAt } }
}

/* -------------------------------- Historique ------------------------------- */

export type CampaignSummaryInput = {
  segment: CampaignSegment
  serviceName: string | null
  channel: CampaignChannel
  status: string
  scheduledAt: Date
  recipientsCount: number
  sent: number
  failed: number
  uncertain: number
  unsubscribed: number
  pending: number
  notRelaunched?: number
  bookingsFromLink: number
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`
}

/** Libellés de l'historique (titre, statut, détail), au fuseau de l'entreprise. */
export function campaignSummary(c: CampaignSummaryInput, timeZone: string): { title: string; status: string; detail: string; cancellable: boolean } {
  const who = c.segment === "service" && c.serviceName ? c.serviceName : SEGMENT_LABELS[c.segment] ?? c.segment
  const title = `${who} · ${CHANNEL_LABELS[c.channel] ?? c.channel}`
  if (c.status === "scheduled") {
    const when = new Intl.DateTimeFormat("fr-FR", {
      timeZone: safeZone(timeZone),
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(c.scheduledAt)
    const [d, h] = when.split(" ")
    return { title, status: `Programmée le ${d} à ${h ?? ""}`.trim(), detail: plural(c.recipientsCount, "destinataire", "destinataires"), cancellable: true }
  }
  const parts: string[] = []
  if (c.status === "sending") {
    parts.push(`${c.sent} sur ${c.recipientsCount} envoyés`)
    parts.push(c.channel === "sms" ? "suite dans les prochaines heures (de 8 h à 20 h)" : "suite dans les prochaines heures")
  } else {
    parts.push(plural(c.sent, "envoyé", "envoyés"))
    parts.push(plural(c.failed, "échec", "échecs"))
  }
  if (c.uncertain > 0) parts.push(`${c.uncertain} à vérifier`)
  if (c.unsubscribed > 0) parts.push(plural(c.unsubscribed, "désinscrit", "désinscrits"))
  if (c.notRelaunched) parts.push(`${plural(c.notRelaunched, "non relancé", "non relancés")} (revenus ou RDV pris)`)
  if (c.status !== "sending") {
    if (c.channel === "email") parts.push("ouvertures non disponibles")
    parts.push(plural(c.bookingsFromLink, "réservation depuis le lien", "réservations depuis le lien"))
  }
  const status = c.status === "sending" ? "En cours" : c.status === "cancelled" ? "Annulée" : "Envoyée"
  return { title, status, detail: parts.join(" · "), cancellable: c.status === "sending" }
}

/* --------------------------------- Schéma --------------------------------- */

export const CAMPAIGNS_REQUIRED_COLUMNS: Record<string, readonly string[]> = {
  client_campaigns: [
    "id", "companyId", "segment", "serviceId", "serviceName", "channel", "subject", "body", "status",
    "scheduledAt", "recipientsCount", "creditsReserved", "createdByUserId", "finishedAt", "createdAt", "updatedAt",
  ],
  client_campaign_recipients: [
    "id", "companyId", "campaignId", "ref", "contactKey", "email", "phone", "name", "smsText", "creditsHeld",
    "status", "attemptAt", "sentAt", "clickedAt", "errorCode", "createdAt",
  ],
  client_campaign_unsubscribes: ["id", "companyId", "channel", "contact", "createdAt"],
}

export const CAMPAIGNS_REQUIRED_UNIQUE_INDEXES = [
  "client_campaign_recipients_ref_key",
  "client_campaign_recipients_contact_key",
  "client_campaign_unsubscribes_key",
] as const

export function evaluateCampaignsSchema(
  columns: { table_name: string; column_name: string }[],
  indexes: { indexname: string; indexdef: string }[],
): boolean {
  const present = new Set(columns.map((c) => `${c.table_name}.${c.column_name}`))
  for (const [table, cols] of Object.entries(CAMPAIGNS_REQUIRED_COLUMNS)) {
    for (const col of cols) if (!present.has(`${table}.${col}`)) return false
  }
  for (const name of CAMPAIGNS_REQUIRED_UNIQUE_INDEXES) {
    const idx = indexes.find((i) => i.indexname === name)
    if (!idx || !/\bUNIQUE\b/i.test(idx.indexdef ?? "")) return false
  }
  return true
}
