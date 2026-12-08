/**
 * L137 — contrat du pack métier de Flow « proactif » (fichier PUR). Le cœur
 * (`lib/flow/agent/`) ne contient aucun mot métier : un autre produit fournit son pack.
 */
import { detailingAgentPack as activePack } from "@/lib/flow/packs/detailing/agent"
import type { ActionKind, ReviewCounts } from "./plan"
import type { AutomationKey } from "./settings"

export type AgentAngle = {
  key: string
  kind: ActionKind
  /** Vraie idée de prospection : peut être présentée comme nouvelle, une seule fois. */
  idea: boolean
  title: string
  /** Ce que l'action peut rapporter, sans aucun montant. */
  gain: string
  /** Mots (sans accents) reconnaissant la prestation du catalogue du pro, par préférence. */
  services?: string[]
  /** Catégorie de recherche L126 (prospection par e-mail). */
  category?: string
  /** « garages » dans « 6 garages contactés ». */
  noun?: string
  /** « les loueurs » dans « j'essaie les loueurs ». */
  tryLabel?: string
  /** Ce que le pro propose, dans l'e-mail de prospection (« je peux … »). */
  pitch?: string
}

export type DigestCounts = { contacted: number; contactedNoun?: string | null; followups: number; posts: number; replies: string[]; next: string | null }

export type MissionStepKey = "find" | "contact" | "relaunch" | "answers" | "proposal" | "partner"
export type MissionAnswer = "interested" | "not_interested" | "call_back"

/** L147 — textes des missions (aucun montant : les tarifs viennent du catalogue du pro). */
export type MissionTexts = {
  steps: (noun: string) => Record<MissionStepKey, { title: string; next: string }>
  noEmail: (n: number, noun: string) => string
  waitingApproval: (n: number) => string
  prospectingOff: string
  treated: (noun: string, nextCircle: string | null) => string
  proposal: (c: { pitch: string; priceLine: string | null }) => string
  answerLabels: Record<MissionAnswer, string>
}
/** Vraies données des 30 derniers jours ; `followupCents` null : montant inconnu, jamais estimé. */
export type ResultCounts = { followupBookings: number; followupCents: number | null; savedFromRain: number; partners: number; partnerMeetings: number; priceChanges: number; gapBookings?: number; gapCents?: number; productSavingCents?: number }
export type ResultTexts = {
  title: string
  lines: (c: ResultCounts) => string[]
  none: string
  suggest: (mission: string | null) => string | null
}

export type AutomationRow = {
  label: string
  /** Qui reçoit quoi, et par quel moyen. */
  sentence: string
  knobLabel: string
  knobOption: (value: number) => string
}

export type AgentPack = {
  rows: Record<AutomationKey, AutomationRow>
  angles: readonly AgentAngle[]
  goals: { business: string; bookings: string }
  priceLine: (service: string, price: string, from: boolean) => string
  review: (c: ReviewCounts) => string
  digest: (c: DigestCounts) => { sentence: string | null; items: Array<{ text: string; href: string }> }
  mission: MissionTexts
  results: ResultTexts
  outreach: (c:{ business: string; city: string | null; pitch: string; followUp: boolean }) => { subject: string; lines: string[] }
}

/** Seul point de choix du pack pour ce dépôt. */
export function getAgentPack(): AgentPack {
  return activePack
}
