/**
 * L125 — Interface d'un PACK MÉTIER de Flow.
 *
 * Le cœur de Flow (`lib/flow/*`) ne contient aucun mot de métier : textes,
 * angles de prospection, aides par écran et messages viennent d'un pack
 * (`lib/flow/packs/<métier>/`). Un autre produit du même cœur n'a qu'à ajouter
 * son pack et changer la constante de `lib/flow/packs/index.ts`.
 */

import type { FlowBlocker, FlowChannel, FlowPermission, FlowStage } from "./types"

/** Clés neutres des actions que le plan peut proposer. */
export const FLOW_ACTION_KEYS = [
  "setup_hours",
  "setup_service",
  "partners_outreach",
  "companies_outreach",
  "review_requests",
  "empty_day",
  "share_work",
  "word_of_mouth",
  "linkedin_post",
  "pricing_check",
  "no_show_deposit",
  "quick_replies",
  "invoices_followup",
] as const
export type FlowActionKey = (typeof FLOW_ACTION_KEYS)[number]

/** Clés neutres des écrans de l'espace pro (voir `screenKeyFromPath`). */
export const FLOW_SCREEN_KEYS = [
  "today",
  "agenda",
  "clients",
  "plus",
  "settings",
  "hours",
  "services",
  "invoices",
  "leads",
  "flow",
  "bookings",
  "offers",
  "site",
  "other",
] as const
export type FlowScreenKey = (typeof FLOW_SCREEN_KEYS)[number]

/** Données du tenant utiles aux textes (jamais de donnée sensible). */
export type FlowTextContext = {
  businessName: string
  city: string | null
  recentClients: string[]
  emptyDayLabel: string | null
}

export type FlowActionText = {
  title: (c: FlowTextContext) => string
  why: (c: FlowTextContext) => string
  /** Libellé du bouton principal. */
  cta: string
  /** Message prêt à envoyer à la main (affiché seulement si le domaine est autorisé). */
  message?: (c: FlowTextContext) => string
  /** Recherche sur la carte (ex. entreprises partenaires autour de soi). */
  mapsQuery?: (c: FlowTextContext) => string
}

export type FlowScreenHelp = {
  title: string
  /** Deux lignes maximum. */
  intro: string
  faq: { q: string; a: string }[]
}

export type FlowPack = {
  id: string
  stages: Record<FlowStage, string>
  blockers: Record<FlowBlocker, string>
  channels: Record<FlowChannel, string>
  permissions: Record<FlowPermission, { label: string; does: string }>
  actions: Record<FlowActionKey, FlowActionText>
  help: Record<FlowScreenKey, FlowScreenHelp>
  /** Prestation proposée par « Faites-le pour moi » (le prix reste saisi par le pro). */
  firstService: { name: string; durationMin: number }
  /** Phrase d'accueil du bloc tant que le questionnaire n'est pas rempli. */
  intro: string
}
