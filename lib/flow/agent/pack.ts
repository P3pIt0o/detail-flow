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

export type DigestCounts = { contacted: number; followups: number; posts: number; replies: string[]; next: string | null }

export type AutomationRow = {
  label: string
  /** Qui reçoit quoi, et par quel moyen. */
  sentence: string
  knobLabel: string
  knobOption: (value: number) => string
}

export type AgentPack = {
  rows: Record<AutomationKey, AutomationRow>
  /** Texte montré par « Voir le message » quand le message ne vient pas d'un modèle d'envoi. */
  examples: { reviews: string; instagram: string; plan: string }
  angles: readonly AgentAngle[]
  goals: { business: string; bookings: string }
  priceLine: (service: string, price: string, from: boolean) => string
  review: (c: ReviewCounts) => string
  digest: (c: DigestCounts) => { sentence: string | null; items: Array<{ text: string; href: string }> }
  outreach: (c:{ business: string; city: string | null; pitch: string; followUp: boolean }) => { subject: string; lines: string[] }
}

/** Seul point de choix du pack pour ce dépôt. */
export function getAgentPack(): AgentPack {
  return activePack
}
