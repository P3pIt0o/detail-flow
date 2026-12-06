/**
 * L91 — Règles PURES des automatisations avancées : types, délais, textes, variables,
 * échéances. Aucun accès base. Réutilise les fonctions de dates de Flow.
 */
import { addDaysYmd, followupState } from "@/lib/flow/automation/rules"

export const AUTOMATION_TYPES = ["maintenance", "quote", "inactive", "thanks"] as const
export type AutomationType = (typeof AUTOMATION_TYPES)[number]

export function isAutomationType(v: unknown): v is AutomationType {
  return typeof v === "string" && (AUTOMATION_TYPES as readonly string[]).includes(v)
}

/** Longueur maximale d'un texte modifié par le pro. */
export const MAX_BODY_LENGTH = 500
/** Une relance dépassée de plus de 30 jours n'est pas rattrapée. */
export const CATCHUP_DAYS = 30
/** Un client ne reçoit pas deux messages automatiques (hors remerciement) en moins de 30 jours. */
export const MIN_DAYS_BETWEEN_AUTO = 30
/** Remerciement : au plus 48 h après la fin de la visite, sinon abandonné. */
export const THANKS_WINDOW_HOURS = 48
/** Au plus 20 messages par passe et par entreprise. */
export const AUTO_SEND_LIMIT = 20

/** Délais proposés (valeurs de réglage). Entretien : par prestation, avec les choix de Flow. */
export const DELAY_CHOICES: Record<AutomationType, readonly number[]> = {
  maintenance: [],
  quote: [2, 3, 5, 7, 14],
  inactive: [3, 6, 9, 12],
  thanks: [],
}
export const DEFAULT_DELAY: Record<AutomationType, number | null> = { maintenance: null, quote: 3, inactive: 6, thanks: null }

export const AUTOMATION_LABELS: Record<AutomationType, { title: string; sentence: string; delayUnit: "jours" | "mois" | null }> = {
  maintenance: { title: "Rappel d'entretien", sentence: "Un message quand l'entretien d'une prestation approche.", delayUnit: null },
  quote: { title: "Relance d'un devis", sentence: "Un message si un devis envoyé n'a pas reçu de réponse.", delayUnit: "jours" },
  inactive: { title: "Client inactif", sentence: "Un message aux clients qui ne sont pas revenus depuis un moment.", delayUnit: "mois" },
  thanks: { title: "Remerciement", sentence: "Un message de remerciement après la visite.", delayUnit: null },
}

export const DEFAULT_BODIES: Record<AutomationType, string> = {
  maintenance:
    "Bonjour {prenom}, c'est bientôt le moment d'entretenir votre véhicule ({prestation}). Réservez votre créneau : {lien} — {entreprise}",
  quote:
    "Bonjour {prenom}, avez-vous pu regarder notre devis ? Nous restons à votre disposition pour toute question : {lien} — {entreprise}",
  inactive: "Bonjour {prenom}, cela fait un moment que nous ne nous sommes pas vus. Réservez votre prochain rendez-vous : {lien} — {entreprise}",
  thanks: "Bonjour {prenom}, merci de votre visite. Nous espérons que le résultat vous plaît. À bientôt ! — {entreprise}",
}

export const SUBJECTS: Record<AutomationType, (company: string) => string> = {
  maintenance: (c) => `L'entretien de votre véhicule — ${c}`,
  quote: (c) => `Votre devis — ${c}`,
  inactive: (c) => `Des nouvelles de ${c}`,
  thanks: (c) => `Merci de votre visite — ${c}`,
}

/** Délai valide pour ce type (null attendu quand le type n'a pas de délai propre). */
export function isValidDelay(type: AutomationType, v: unknown): boolean {
  const choices = DELAY_CHOICES[type]
  // Sans valeur : délai par défaut (devis, inactif) ou pas de délai propre (entretien, remerciement).
  if (v === null || v === undefined) return true
  return typeof v === "number" && choices.includes(v)
}

export function effectiveDelay(type: AutomationType, delay: number | null | undefined): number | null {
  const choices = DELAY_CHOICES[type]
  if (choices.length === 0) return null
  return typeof delay === "number" && choices.includes(delay) ? delay : DEFAULT_DELAY[type]
}

/* ---------------------------------- Textes ---------------------------------- */

/** Texte saisi : chaîne de 1 à 500 caractères (null ou vide = texte d'origine). */
export function sanitizeBody(raw: unknown): { ok: true; body: string | null } | { ok: false } {
  if (raw === null || raw === undefined) return { ok: true, body: null }
  if (typeof raw !== "string") return { ok: false }
  const body = raw.replace(/\r\n/g, "\n").trim()
  if (!body) return { ok: true, body: null }
  if (body.length > MAX_BODY_LENGTH) return { ok: false }
  return { ok: true, body }
}

export type BodyVars = { prenom: string; entreprise: string; prestation: string; lien: string }

const KNOWN = ["prenom", "entreprise", "prestation", "lien"] as const

/** Remplace les variables connues ; toute autre accolade est retirée. */
export function renderBody(template: string, vars: BodyVars): string {
  const out = template.replace(/\{([^{}]*)\}/g, (_m, name: string) => {
    const k = name.trim() as (typeof KNOWN)[number]
    return (KNOWN as readonly string[]).includes(k) ? vars[k] : ""
  })
  return out.replace(/[{}]/g, "").replace(/[ \t]{2,}/g, " ").trim()
}

export type AutomationMessage = { text: string; subject: string; html: string }

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

/**
 * Message final : texte du pro (jamais de HTML saisi), puis lien de désinscription TOUJOURS ajouté
 * par le code (SMS : « Ne plus recevoir : … » ; e-mail : pied de page).
 */
export function buildAutomationMessage(input: {
  type: AutomationType
  body: string | null | undefined
  vars: BodyVars
  unsubscribeUrl: string
}): AutomationMessage {
  const template = input.body && input.body.trim() ? input.body : DEFAULT_BODIES[input.type]
  const rendered = renderBody(template, input.vars)
  const text = toGsmFriendly(`${rendered} Ne plus recevoir : ${input.unsubscribeUrl}`)
  const lien = input.vars.lien ? escapeHtml(input.vars.lien) : ""
  const paragraphs = rendered
    .split(/\n+/)
    .map((p) => {
      let h = escapeHtml(p)
      if (lien) h = h.split(lien).join(`<a href="${lien}" style="color:#1473f5;font-weight:600;">${lien}</a>`)
      return `<p style="font-size:15px;line-height:1.6;margin:0 0 12px;">${h}</p>`
    })
    .join("")
  const footer = `<p style="font-size:12px;color:#64748b;margin:24px 0 0;"><a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#64748b;">Ne plus recevoir ces messages</a></p>`
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;max-width:520px;">${paragraphs}${footer}</div>`
  return { text, subject: SUBJECTS[input.type](input.vars.entreprise), html }
}

/** SMS plus long que 3 segments : envoyé par e-mail (jamais un SMS au coût imprévisible). */
export const MAX_SMS_SEGMENTS = 3

const GSM7_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"
const GSM7_EXT = "^{}\\[~]|€"

/** Longueur du texte en unités GSM-7 (extension = 2), ou null si un caractère impose l'Unicode (UCS-2). */
function gsm7Length(text: string): number | null {
  let n = 0
  for (const ch of text) {
    if (GSM7_BASIC.includes(ch)) n += 1
    else if (GSM7_EXT.includes(ch)) n += 2
    else return null
  }
  return n
}

/**
 * Texte SMS : tirets et apostrophes typographiques remplacés, accents non GSM (ô, ê, â…) ramenés à la
 * lettre simple, pour rester en GSM-7 (160 caractères par SMS). Les autres caractères (emoji) sont gardés
 * et comptés en Unicode par `smsSegments`.
 */
export function toGsmFriendly(text: string): string {
  let out = ""
  for (const ch of text.replace(/[—–]/g, "-").replace(/[’‘]/g, "'").replace(/[“”«»]/g, '"').replace(/ | /g, " ")) {
    if (GSM7_BASIC.includes(ch) || GSM7_EXT.includes(ch)) out += ch
    else {
      const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "")
      out += base !== ch && [...base].every((b) => GSM7_BASIC.includes(b)) ? base : ch
    }
  }
  return out
}

/**
 * Nombre de SMS facturés pour ce texte. GSM-7 : 160 caractères seul, 153 par segment au-delà.
 * Unicode (« — », ê, â, ô, emoji…) : 70 seul, 67 par segment au-delà.
 */
export function smsSegments(text: string): number {
  const g = gsm7Length(text)
  if (g !== null) return g <= 160 ? 1 : Math.ceil(g / 153)
  const n = text.length
  return n <= 70 ? 1 : Math.ceil(n / 67)
}

/* --------------------------------- Échéances -------------------------------- */

export type DueState = "early" | "due" | "missed"

/** Entretien : mêmes règles que Flow (délai en mois, rattrapage 30 jours). */
export function maintenanceState(serviceYmd: string, months: number, todayYmd: string): DueState {
  return followupState(serviceYmd, months, todayYmd)
}

/** Devis : relance N jours après l'envoi, rattrapage 30 jours. */
export function quoteState(sentYmd: string, days: number, todayYmd: string): DueState {
  const due = addDaysYmd(sentYmd, days)
  if (todayYmd < due) return "early"
  return todayYmd <= addDaysYmd(due, CATCHUP_DAYS) ? "due" : "missed"
}

/** Client inactif : dernière visite + N mois, rattrapage 30 jours. */
export function inactiveState(lastVisitYmd: string, months: number, todayYmd: string): DueState {
  return followupState(lastVisitYmd, months, todayYmd)
}

/** Remerciement : visite terminée, au plus 48 h après la fin. */
export function thanksState(visitEnd: Date, now: Date): "wait" | "due" | "missed" {
  const age = now.getTime() - visitEnd.getTime()
  if (age < 0) return "wait"
  return age <= THANKS_WINDOW_HOURS * 3600000 ? "due" : "missed"
}

/** Dernier instant d'envoi d'un remerciement (au-delà : périmé). */
export function thanksDeadline(visitEnd: Date): Date {
  return new Date(visitEnd.getTime() + THANKS_WINDOW_HOURS * 3600000)
}

/** Clés d'évènement : une par entreprise (idempotence). */
export const eventKeys = {
  maintenance: (bookingId: number, serviceId: number) => `maint:${bookingId}:${serviceId}`,
  quote: (requestId: number) => `quote:${requestId}`,
  inactive: (contact: string, lastVisit: string) => `inactive:${contact}:${lastVisit}`,
  thanks: (bookingId: number) => `thanks:${bookingId}`,
}
