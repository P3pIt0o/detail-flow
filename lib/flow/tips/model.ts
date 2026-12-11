/**
 * L155 — Astuces du terrain : types et règles pures (fichier NEUTRE : aucun mot de métier,
 * tous les textes et toutes les données viennent du pack).
 */

export type FlowTip = { theme: string; titre: string; texte: string; declencheur: string }

export type TipsState = {
  enabled: boolean
  /** Astuces déjà proposées et traitées (jamais deux fois la même). */
  seen: string[]
  /** « Utile » : astuces gardées. */
  kept: string[]
  /** « Pas pour moi » : thèmes écartés. */
  dismissedThemes: string[]
  weekKey: string | null
  weekTipId: string | null
  /** Croix : la carte reste masquée jusqu'à la semaine suivante. */
  weekClosed: boolean
}

export const EMPTY_TIPS_STATE: TipsState = {
  enabled: true,
  seen: [],
  kept: [],
  dismissedThemes: [],
  weekKey: null,
  weekTipId: null,
  weekClosed: false,
}

export const TIP_ANSWERS = ["useful", "not_for_me", "close"] as const
export type TipAnswer = (typeof TIP_ANSWERS)[number]

/** Toute valeur inconnue est refusée (`null`). */
export function parseTipAnswer(raw: unknown): TipAnswer | null {
  return typeof raw === "string" && (TIP_ANSWERS as readonly string[]).includes(raw) ? (raw as TipAnswer) : null
}

export type FlowTipsTexts = {
  cardTitle: string
  /** Début de la phrase de l'astuce au bon moment et de la carte. */
  prefix: string
  useful: string
  notForMe: string
  close: string
  /** Bouton qui écarte la proposition de supplément après le débrief. */
  later: string
  usefulDone: string
  notForMeDone: string
  manufacturer: string
  seeAll: string
  settingLabel: string
  settingSentence: string
  keptTitle: string
  keptEmpty: string
  keptCount: string
  /** Singulier (une seule astuce gardée). */
  keptCountOne: string
  searchLabel: string
  searchButton: string
  noResult: string
  byType: string
  unavailable: string
}

export type FlowTipsPack = {
  tips: FlowTip[]
  /** Souci signalé au débrief → déclencheurs de la banque. */
  triggers: Record<string, string[]>
  /** Titres des astuces proposées en premier sans aucune donnée. */
  beginnerTips: string[]
  /** Mois (1-12) → thèmes de saison. */
  seasonThemes: Record<number, string[]>
  /** Mots d'un nom de prestation → thèmes. */
  serviceThemes: Array<{ words: string[]; themes: string[] }>
  /** Souci → mots d'un supplément déjà présent dans les prestations. */
  surchargeNameWords: Record<string, string[]>
  texts: FlowTipsTexts
}

export const normText = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim()

/** Identifiant stable : thème + titre normalisé. */
export function tipId(t: Pick<FlowTip, "theme" | "titre">): string {
  return `${normText(t.theme)}:${normText(t.titre).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`
}

export const tipById = (pack: FlowTipsPack, id: string | null): FlowTip | null =>
  id ? (pack.tips.find((t) => tipId(t) === id) ?? null) : null

const DAY = 24 * 3600 * 1000
const WEEKDAYS: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }

function zonedParts(now: Date, timeZone: string | null | undefined) {
  const make = (tz: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(now)
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = make(timeZone || "Europe/Paris")
  } catch {
    parts = make("Europe/Paris")
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
  return { y: Number(get("year")), m: Number(get("month")), d: Number(get("day")), wd: WEEKDAYS[get("weekday")] ?? 0 }
}

/** Lundi de la semaine (fuseau de l'entreprise), au format AAAA-MM-JJ. */
export function weekKeyOf(now: Date, timeZone: string | null | undefined): string {
  const { y, m, d, wd } = zonedParts(now, timeZone)
  return new Date(Date.UTC(y, m - 1, d) - wd * DAY).toISOString().slice(0, 10)
}

/** Lundi précédent (début de la semaine d'avant). */
export const previousWeekKey = (weekKey: string): string => new Date(Date.parse(weekKey) - 7 * DAY).toISOString().slice(0, 10)

export const monthOf = (now: Date, timeZone: string | null | undefined): number => zonedParts(now, timeZone).m

const add = (list: string[], v: string) => (list.includes(v) ? list : [...list, v].slice(-300))

/** État après une réponse sur l'astuce de la semaine (pur). */
export function applyAnswer(state: TipsState, tip: FlowTip, answer: TipAnswer): TipsState {
  const id = tipId(tip)
  if (answer === "close") return { ...state, weekClosed: true }
  if (answer === "useful") return { ...state, seen: add(state.seen, id), kept: add(state.kept, id) }
  return { ...state, seen: add(state.seen, id), dismissedThemes: add(state.dismissedThemes, tip.theme) }
}

/** Marque une astuce comme vue (astuce au bon moment). */
export const markSeen = (state: TipsState, tip: FlowTip): TipsState => ({ ...state, seen: add(state.seen, tipId(tip)) })
