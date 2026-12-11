/**
 * L137 — « Ce que Flow fait pour moi » : modes par automatisation (fichier PUR).
 * Les réglages L130 (météo, relances) et la demande d'avis restent la source de
 * vérité de leur activation ; ici on n'ajoute que le choix « demande avant ».
 */

export const AUTOMATIONS = ["prospecting", "followups", "weather", "instagram", "reviews", "plan"] as const
export type AutomationKey = (typeof AUTOMATIONS)[number]
export const MODES = ["auto", "ask", "off"] as const
export type AutomationMode = (typeof MODES)[number]
export type AutomationModes = Record<AutomationKey, AutomationMode>

/** L151 — phrase affichée (et message de refus serveur) tant que l'adresse d'envoi n'est pas prête. */
export const PROSPECTING_SOON = "Disponible dès que l'adresse d'envoi est prête."

export const isAutomationKey = (v: unknown): v is AutomationKey => (AUTOMATIONS as readonly unknown[]).includes(v)
export const isAutomationMode = (v: unknown): v is AutomationMode => (MODES as readonly unknown[]).includes(v)

export type LegacyConsents = {
  weatherEnabled: boolean
  followupsEnabled: boolean
  followupsAutoSend: boolean
  reviewRequestEnabled: boolean
  /** Autorisation « Prospection » du questionnaire L125. */
  prospectingAllowed: boolean
}

export function resolveModes(stored: Partial<Record<AutomationKey, unknown>>, legacy: LegacyConsents): AutomationModes {
  const saved = (k: AutomationKey): AutomationMode | null => (isAutomationMode(stored[k]) ? (stored[k] as AutomationMode) : null)
  return {
    prospecting: saved("prospecting") ?? (legacy.prospectingAllowed ? "ask" : "off"),
    followups: !legacy.followupsEnabled ? "off" : legacy.followupsAutoSend ? "auto" : "ask",
    weather: !legacy.weatherEnabled ? "off" : saved("weather") === "auto" ? "auto" : "ask",
    instagram: saved("instagram") ?? "ask",
    reviews: legacy.reviewRequestEnabled ? "auto" : saved("reviews") === "off" ? "off" : "ask",
    plan: saved("plan") ?? "ask",
  }
}

/** Un seul réglage chiffré par automatisation, toujours rempli. */
export const KNOB_CHOICES = {
  /** E-mails de prospection par jour (plafond de la fiche : 10). */
  perDay: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  /** Client « pas revenu depuis » (mois). */
  idleMonths: [3, 4, 6, 9, 12],
  /** Créneaux proposés en cas de pluie ou de gel. */
  slots: [2, 3],
  /** Jour de publication (1 = lundi … 7 = dimanche). */
  postDay: [1, 2, 3, 4, 5, 6, 7],
  /** Heure du plan le lundi. */
  planHour: [6, 7, 8, 9, 10],
  /** L153 — relances « au rythme du client » par semaine (défaut : la limite d'envoi existante, 20). */
  rhythmPerWeek: [5, 10, 20],
} as const
export type KnobKey = keyof typeof KNOB_CHOICES
export type Knobs = Record<KnobKey, number>

export const DEFAULT_KNOBS: Knobs = { perDay: 10, idleMonths: 3, slots: 3, postDay: 3, planHour: 7, rhythmPerWeek: 20 }

export const isKnobKey = (v: unknown): v is KnobKey => typeof v === "string" && Object.prototype.hasOwnProperty.call(KNOB_CHOICES, v)
export const isKnobValue = (k: KnobKey, v: unknown): v is number => (KNOB_CHOICES[k] as readonly unknown[]).includes(v)

export function normalizeKnobs(raw: Record<string, unknown> | null | undefined): Knobs {
  const out = { ...DEFAULT_KNOBS }
  for (const k of Object.keys(KNOB_CHOICES) as KnobKey[]) if (isKnobValue(k, raw?.[k])) out[k] = raw![k] as number
  return out
}
