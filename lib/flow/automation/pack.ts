/**
 * Contrat d'un pack métier pour les automatisations Flow (L130).
 *
 * Le code de `lib/flow/automation/` reste générique : tout ce qui dépend du
 * métier (délais de relance par prestation, saisons, seuils météo) vient du
 * pack. Un autre produit (ex. GroomFlow) fournit son propre pack.
 */
import { detailingAutomationPack as activePack } from "@/lib/flow/packs/detailing/automation"

/** Fenêtre de saison : du jour `from` au jour `to` inclus, format "MM-DD". */
export type FlowSeason = {
  key: string
  /** Fin de phrase affichée au pro et au client, ex. « après l'hiver ». */
  label: string
  from: string
  to: string
}

export type FlowAutomationPack = {
  id: string
  /** Délais proposés dans les réglages (mois). */
  followupChoices: readonly number[]
  /** Délai de relance par défaut d'une prestation (mois), `null` = jamais. */
  defaultFollowupMonths(serviceName: string): number | null
  /**
   * L136 — délai proposé d'office qui valait « jamais » auparavant : tant que le pro
   * ne l'a pas choisi, la relance attend son accord, même en envoi automatique.
   */
  defaultFollowupNeedsApproval(serviceName: string): boolean
  /** L136 — phrases sous les réglages et prestation citée dans l'exemple de message. */
  explain: {
    weather: string
    followups: (autoSend: boolean) => string
    autoSend: string
    /** Délai proposé d'office jamais choisi (envoi automatique activé) et son bouton. */
    proposed: string
    confirm: string
    see: string
    previewService: string
  }
  seasons: readonly FlowSeason[]
  weather: { rainMmPerHour: number; frostMaxC: number }
}

/** Seul point de choix du pack pour ce dépôt. */
export function getAutomationPack(): FlowAutomationPack {
  return activePack
}
