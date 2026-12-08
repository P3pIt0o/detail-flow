import {
  COACH_SIGNALS,
  COACH_THEMES,
  LATER_DELAY_DAYS,
  OWNER_ONLY_THEMES,
  type CoachFeedback,
  type CoachReason,
  type CoachSeason,
  type CoachSignal,
  type CoachTheme,
  type CoachTip,
  type CoachLevel,
} from "./types"

/**
 * L110 — choix du conseil du jour : règles simples, module pur (testé seul).
 *
 * Priorité (décision 7) : impayés → agenda vide → peu d'avis → saison → rotation.
 *  - jamais deux conseils urgents d'affilée, même à des jours d'écart (une
 *    situation durable ne doit pas masquer les autres thèmes) ; les situations
 *    durables alternent, et un conseil urgent déjà vu attend 30 jours ;
 *  - jamais deux conseils de saison d'affilée, chacun une fois par saison ;
 *  - dans un thème, le conseil le moins vu passe d'abord : aucune répétition
 *    avant d'avoir épuisé le thème ;
 *  - « Pas pour moi » : plus jamais ; « Plus tard » : pas avant 3 jours ;
 *  - employé : jamais les thèmes clients, publicité, argent ni les signaux.
 */

export type CoachHistoryEntry = {
  day: string
  tipId: string
  theme: CoachTheme
  reason: CoachReason
  feedback: CoachFeedback | null
}

export type CoachSignals = Record<CoachSignal, boolean>
export const NO_SIGNALS: CoachSignals = { impayes: false, agenda_vide: false, peu_avis: false }

export type SelectInput = {
  tips: readonly CoachTip[]
  today: string
  level: CoachLevel | null
  disabledThemes: readonly CoachTheme[]
  isEmployee: boolean
  signals: CoachSignals
  place: { mobile: boolean; workshop: boolean }
  /** Jours précédents seulement (jamais le jour courant). */
  history: readonly CoachHistoryEntry[]
}

export type Selection = { tip: CoachTip; reason: CoachReason }

const SEASON_REPEAT_DAYS = 92
const URGENT_REPEAT_DAYS = 30

export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number)
  const t = new Date(Date.UTC(y, m - 1, d) + days * 86400000)
  return t.toISOString().slice(0, 10)
}

export function seasonOf(ymd: string): CoachSeason {
  const month = Number(ymd.slice(5, 7))
  if (month === 12 || month <= 2) return "hiver"
  if (month <= 5) return "printemps"
  if (month <= 8) return "ete"
  return "automne"
}

/** Thèmes proposables à cette personne. */
export function allowedThemes(disabled: readonly CoachTheme[], isEmployee: boolean): CoachTheme[] {
  return COACH_THEMES.filter((t) => !disabled.includes(t) && !(isEmployee && OWNER_ONLY_THEMES.includes(t)))
}

/** Petit hachage stable : varie l'ordre d'un jour à l'autre, sans hasard. */
function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

export function selectTip(input: SelectInput): Selection | null {
  const { tips, today, history } = input
  const level = input.level ?? "debutant"
  const season = seasonOf(today)
  const themes = allowedThemes(input.disabledThemes, input.isEmployee)
  const signals = input.isEmployee ? NO_SIGNALS : input.signals
  const past = history.filter((h) => h.day < today)

  const refused = new Set(past.filter((h) => h.feedback === "pas_pour_moi").map((h) => h.tipId))
  const laterFrom = addDaysYmd(today, -(LATER_DELAY_DAYS - 1))
  const postponed = new Set(past.filter((h) => h.feedback === "plus_tard" && h.day >= laterFrom).map((h) => h.tipId))
  const counts = new Map<string, number>()
  for (const h of past) counts.set(h.tipId, (counts.get(h.tipId) ?? 0) + 1)

  const base = tips.filter(
    (t) =>
      themes.includes(t.theme) &&
      (t.level === "tous" || t.level === level) &&
      (t.place === "tous" || (t.place === "domicile" && input.place.mobile) || (t.place === "atelier" && input.place.workshop)) &&
      (t.season === null || t.season === season) &&
      !refused.has(t.id) &&
      !postponed.has(t.id),
  )

  const pick = (list: CoachTip[]): CoachTip | null => {
    if (list.length === 0) return null
    return [...list].sort((a, b) => (counts.get(a.id) ?? 0) - (counts.get(b.id) ?? 0) || hash(`${today}:${a.id}`) - hash(`${today}:${b.id}`))[0]
  }

  const seenWithin = (days: number) => {
    const from = addDaysYmd(today, -days)
    return new Set(past.filter((h) => h.day >= from).map((h) => h.tipId))
  }
  // Dernier conseil reçu, quelle que soit sa date : un pro peu assidu n'a rien la veille.
  const previous = past.reduce<CoachHistoryEntry | null>((p, h) => (p === null || h.day > p.day ? h : p), null)
  const urgentBefore = previous !== null && (COACH_SIGNALS as readonly string[]).includes(previous.reason)

  // La situation servie le moins récemment d'abord ; à égalité, l'ordre de priorité.
  const lastServed = (s: CoachSignal) => past.reduce((max, h) => (h.reason === s && h.day > max ? h.day : max), "")
  const urgent = urgentBefore ? [] : COACH_SIGNALS.filter((s) => signals[s])
  const recentUrgent = seenWithin(URGENT_REPEAT_DAYS)
  for (const s of urgent.sort((a, b) => lastServed(a).localeCompare(lastServed(b)))) {
    const tip = pick(base.filter((t) => t.signal === s && !recentUrgent.has(t.id)))
    if (tip) return { tip, reason: s }
  }

  if (previous?.reason !== "saison") {
    const recent = seenWithin(SEASON_REPEAT_DAYS)
    const tip = pick(base.filter((t) => t.signal === null && t.season === season && !recent.has(t.id)))
    if (tip) return { tip, reason: "saison" }
  }

  // Rotation : le thème qui suit le dernier de la rotation (un conseil urgent ou de saison ne la décale pas).
  const last = past.filter((h) => h.reason === "rotation").sort((a, b) => b.day.localeCompare(a.day))[0]
  const start = last ? (themes.indexOf(last.theme) + 1) % Math.max(themes.length, 1) : 0
  for (let i = 0; i < themes.length; i++) {
    const theme = themes[(start + i) % themes.length]
    const tip = pick(base.filter((t) => t.theme === theme && t.signal === null))
    if (tip) return { tip, reason: "rotation" }
  }
  return null
}
