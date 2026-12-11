/**
 * L110 — Le coach du detailer : types et constantes partagés (module pur,
 * importable côté navigateur). Aucun accès base ni réseau.
 */

export const COACH_THEMES = ["clients", "publicite", "argent", "technique", "produits"] as const
export type CoachTheme = (typeof COACH_THEMES)[number]

export const COACH_THEME_LABELS: Record<CoachTheme, string> = {
  clients: "Trouver des clients",
  publicite: "Publicité",
  argent: "Facturation et argent",
  technique: "Technique",
  produits: "Produits",
}

/** Thèmes jamais proposés à un employé (décision 6). */
export const OWNER_ONLY_THEMES: readonly CoachTheme[] = ["clients", "publicite", "argent"]

export const COACH_LEVELS = ["debutant", "confirme"] as const
export type CoachLevel = (typeof COACH_LEVELS)[number]
export const COACH_LEVEL_LABELS: Record<CoachLevel, string> = { debutant: "Débutant", confirme: "Confirmé" }

export type TipLevel = CoachLevel | "tous"
export type TipPlace = "tous" | "domicile" | "atelier"

export const COACH_SIGNALS = ["impayes", "agenda_vide", "peu_avis"] as const
export type CoachSignal = (typeof COACH_SIGNALS)[number]

export const COACH_SEASONS = ["hiver", "printemps", "ete", "automne"] as const
export type CoachSeason = (typeof COACH_SEASONS)[number]

/** Canal « Chaque matin » : null = jamais répondu (aucun envoi). */
export const COACH_CHANNELS = ["push_or_email", "email", "none"] as const
export type CoachChannel = (typeof COACH_CHANNELS)[number]
export const COACH_CHANNEL_LABELS: Record<CoachChannel, string> = {
  push_or_email: "Notification, sinon e-mail",
  email: "E-mail",
  none: "Aucun envoi",
}

export const COACH_HOURS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] as const
export const DEFAULT_COACH_HOUR = 8
/** Fenêtre d'envoi après l'heure choisie (décision 4). */
export const SEND_WINDOW_HOURS = 3
/** « Plus tard » : reproposé au plus tôt N jours après (décision 8). */
export const LATER_DELAY_DAYS = 3

export const COACH_FEEDBACKS = ["utile", "pas_pour_moi", "plus_tard"] as const
export type CoachFeedback = (typeof COACH_FEEDBACKS)[number]

/** Raison du choix du jour (sert à ne pas répéter un thème urgent). */
export type CoachReason = CoachSignal | "saison" | "rotation"

export type CoachTip = {
  id: string
  theme: CoachTheme
  level: TipLevel
  place: TipPlace
  signal: CoachSignal | null
  season: CoachSeason | null
  title: string
  lines: string[]
  action: string
  actionLabel: string
}

export type CoachPreferences = {
  enabled: boolean
  /** null = jamais répondu (débutant par défaut). */
  level: CoachLevel | null
  channel: CoachChannel | null
  hour: number
  disabledThemes: CoachTheme[]
}

export const DEFAULT_COACH_PREFERENCES: CoachPreferences = {
  enabled: true,
  level: null,
  channel: null,
  hour: DEFAULT_COACH_HOUR,
  disabledThemes: [],
}

export function isCoachTheme(v: unknown): v is CoachTheme {
  return typeof v === "string" && (COACH_THEMES as readonly string[]).includes(v)
}
export function isCoachLevel(v: unknown): v is CoachLevel {
  return typeof v === "string" && (COACH_LEVELS as readonly string[]).includes(v)
}
export function isCoachChannel(v: unknown): v is CoachChannel {
  return typeof v === "string" && (COACH_CHANNELS as readonly string[]).includes(v)
}
export function isCoachHour(v: unknown): v is number {
  return typeof v === "number" && (COACH_HOURS as readonly number[]).includes(v)
}
export function isCoachFeedback(v: unknown): v is CoachFeedback {
  return typeof v === "string" && (COACH_FEEDBACKS as readonly string[]).includes(v)
}

/** Thèmes connus, sans doublon, ordre stable. */
export function normalizeThemes(raw: unknown): CoachTheme[] {
  if (!Array.isArray(raw)) return []
  return COACH_THEMES.filter((t) => raw.includes(t))
}

/** Valide un formulaire de réglages reçu du navigateur. */
export function parseCoachPreferences(raw: unknown): CoachPreferences | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  if (typeof r.enabled !== "boolean") return null
  if (!isCoachLevel(r.level)) return null
  if (!isCoachChannel(r.channel)) return null
  if (!isCoachHour(r.hour)) return null
  if (!Array.isArray(r.disabledThemes) || r.disabledThemes.some((t) => !isCoachTheme(t))) return null
  return { enabled: r.enabled, level: r.level, channel: r.channel, hour: r.hour, disabledThemes: normalizeThemes(r.disabledThemes) }
}

/** Vue du conseil du jour pour la carte « Aujourd'hui ». */
export type CoachCardView = {
  historyId: number | null
  tip: Pick<CoachTip, "id" | "title" | "lines" | "actionLabel"> & { themeLabel: string; href: string }
  /** Réponse déjà donnée aujourd'hui : la carte affiche « C'est noté. ». */
  answered: boolean
  askLevel: boolean
  /** false = consultation super-admin : aucun bouton qui écrit. */
  canWrite: boolean
  settingsHref: string
  /** false = personne non membre (super-admin en consultation) : l'onglet « Mon coach » n'existe pas pour elle, donc pas de lien « Régler le coach ». */
  canConfigure?: boolean
}
