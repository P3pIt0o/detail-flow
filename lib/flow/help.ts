/**
 * L125 — Aide spontanée de Flow : logique PURE (aucun DOM, aucune base).
 *
 * Quatre signaux de blocage : inactivité de 45 s sur un écran de réglage, même
 * champ en erreur 2 fois, va-et-vient entre deux écrans, recherche sans
 * résultat. La bulle « Je peux vous aider ? » apparaît au plus une fois par
 * écran et par jour, jamais pendant une saisie, et jamais si l'aide est
 * désactivée. Aucun mot de métier ici (textes dans le pack).
 */

import type { FlowScreenKey } from "./pack"

export const FLOW_HELP_SIGNALS = ["idle", "field_error", "back_forth", "empty_search"] as const
export type FlowHelpSignal = (typeof FLOW_HELP_SIGNALS)[number]

/** Inactivité avant de proposer l'aide sur un écran de réglage. */
export const FLOW_IDLE_MS = 45_000
/** Va-et-vient : 4 passages alternés entre deux écrans dans cette fenêtre. */
export const FLOW_BACK_FORTH_WINDOW_MS = 60_000
/** Nom de l'événement navigateur émis par les écrans (recherche vide, champ invalide). */
export const FLOW_SIGNAL_EVENT = "flow:signal"
/** Mémoire locale (appareil) : écran → dernier jour où la bulle a été montrée. */
export const FLOW_HELP_LOG_KEY = "flow_help_shown_v1"

/** Écrans de réglage : seuls concernés par le signal d'inactivité. */
export const FLOW_SETTINGS_SCREENS: readonly FlowScreenKey[] = ["settings", "hours", "services", "offers", "site"]

/** Chemin de l'espace pro → écran (le paramètre `tab` affine les réglages). */
export function screenKeyFromPath(pathname: string, tab?: string | null): FlowScreenKey {
  const p = pathname.replace(/\/+$/, "") || "/"
  if (p === "/admin") return "today"
  const is = (base: string) => p === base || p.startsWith(`${base}/`)
  if (is("/admin/parametres")) {
    if (tab === "hours" || tab === "timeoff" || tab === "planning") return "hours"
    if (tab === "site" || tab === "appearance" || tab === "gallery") return "site"
    return "settings"
  }
  if (is("/admin/calendrier") || is("/admin/mon-agenda")) return "agenda"
  if (is("/admin/clients")) return "clients"
  if (is("/admin/plus")) return "plus"
  if (is("/admin/prestations")) return "services"
  if (is("/admin/factures")) return "invoices"
  if (is("/admin/leads")) return "leads"
  if (is("/admin/flow")) return "flow"
  if (is("/admin/reservations")) return "bookings"
  if (is("/admin/offres")) return "offers"
  if (is("/admin/page-publique") || is("/admin/ma-reservation")) return "site"
  return "other"
}

/** Une frappe plus récente que ce délai, dans un champ, = saisie en cours. */
export const FLOW_TYPING_MS = 1_500
/** Pause après une recherche vide avant d'émettre le signal (toujours > FLOW_TYPING_MS). */
export const FLOW_EMPTY_SEARCH_DELAY_MS = 2_000

/** Saisie en cours : un champ a le focus ET la dernière frappe date de moins de 1,5 s. */
export function isTypingNow(o: { fieldFocused: boolean; lastInputAt: number; now: number }): boolean {
  return o.fieldFocused && o.now - o.lastInputAt < FLOW_TYPING_MS
}

/** Émis par un écran dont la recherche ne trouve rien (écouté par l'aide de Flow). */
export function emitFlowSignal(type: "empty_search"): void {
  if (typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent(FLOW_SIGNAL_EVENT, { detail: { type } }))
}

export type HelpLog = Record<string, string>

/** Décide si la bulle peut s'afficher maintenant. */
export function shouldOfferHelp(o: {
  signal: FlowHelpSignal
  screen: FlowScreenKey
  enabled: boolean
  /** Un champ de saisie a le focus : on ne dérange jamais. */
  typing: boolean
  log: HelpLog
  today: string
}): boolean {
  if (!o.enabled || o.typing) return false
  if (o.log[o.screen] === o.today) return false
  if (o.signal === "idle" && !FLOW_SETTINGS_SCREENS.includes(o.screen)) return false
  return true
}

export function markHelpShown(log: HelpLog, screen: FlowScreenKey, today: string): HelpLog {
  return { ...log, [screen]: today }
}

/** Relit la mémoire locale (valeur corrompue = vide, jamais d'erreur). */
export function parseHelpLog(raw: string | null): HelpLog {
  if (!raw) return {}
  try {
    const v = JSON.parse(raw) as unknown
    if (!v || typeof v !== "object" || Array.isArray(v)) return {}
    const out: HelpLog = {}
    for (const [k, d] of Object.entries(v as Record<string, unknown>)) {
      if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)) out[k] = d
    }
    return out
  } catch {
    return {}
  }
}

/** Compte les erreurs par champ ; signal au 2e échec du même champ. */
export function registerFieldError(
  counts: Record<string, number>,
  field: string,
): { counts: Record<string, number>; triggered: boolean } {
  const n = (counts[field] ?? 0) + 1
  return { counts: { ...counts, [field]: n }, triggered: n >= 2 }
}

export type Visit = { screen: FlowScreenKey; at: number }

/** Ajoute un passage ; signal si A, B, A, B en moins d'une minute. */
export function registerVisit(history: Visit[], visit: Visit): { history: Visit[]; triggered: boolean } {
  const last = history[history.length - 1]
  const next = last && last.screen === visit.screen ? history : [...history, visit].slice(-4)
  if (next.length < 4) return { history: next, triggered: false }
  const [a, b, c, d] = next
  const alternating = a.screen === c.screen && b.screen === d.screen && a.screen !== b.screen
  const fast = d.at - a.at <= FLOW_BACK_FORTH_WINDOW_MS
  return { history: next, triggered: alternating && fast }
}

/** Date locale de l'appareil (AAAA-MM-JJ). */
export function localDay(now: Date): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, "0")
  const d = String(now.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

/* ------------------------------ Assistance ------------------------------- */

export type SupportContacts = { email: string; whatsapp: string }

/** Texte libre court, sur une ligne (aucun retour à la ligne injecté). */
function clean(v: string, max: number): string {
  return v.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max)
}

/**
 * Message prérempli pour l'équipe : écran, ce qui a été tenté, nom de
 * l'entreprise. Rien d'autre (ni client, ni e-mail, ni montant).
 */
export function buildSupportMessage(o: { screenTitle: string; tried: string; companyName: string }): string {
  return (
    `Bonjour, j'ai besoin d'aide sur l'écran ${clean(o.screenTitle, 60)}. ` +
    `J'ai essayé : ${clean(o.tried, 120)}. ` +
    `Entreprise : ${clean(o.companyName, 80)}.`
  )
}

/** Numéro → chiffres au format international (sans « + »). Vide si invalide. */
export function whatsappDigits(raw: string): string {
  const digits = raw.replace(/[^\d]/g, "")
  return digits.length >= 8 && digits.length <= 15 ? digits : ""
}

/** Affichage international lisible : « +33 6 74 21 32 85 ». */
export function formatInternationalPhone(raw: string): string {
  const d = whatsappDigits(raw)
  if (!d) return ""
  if (d.startsWith("33") && d.length === 11) {
    return `+33 ${d[2]} ${d.slice(3).replace(/(\d{2})(?=\d)/g, "$1 ")}`
  }
  return `+${d}`
}

/** Liens d'assistance ; `null` quand la coordonnée est absente (bouton masqué). */
export function supportLinks(
  contacts: SupportContacts,
  message: string,
  subject: string,
): { whatsappUrl: string | null; emailUrl: string | null } {
  const wa = whatsappDigits(contacts.whatsapp)
  const email = contacts.email.trim()
  const validEmail = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)
  return {
    whatsappUrl: wa ? `https://wa.me/${wa}?text=${encodeURIComponent(message)}` : null,
    emailUrl: validEmail
      ? `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`
      : null,
  }
}
