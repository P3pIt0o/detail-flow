/**
 * Pack métier de Flow : tous les textes propres au métier. Le reste de Flow ne
 * lit que `getFlowPack()`. Un autre métier ajoute `packs/<métier>/*` et change
 * `FLOW_PACK`.
 */
import { detailingCalls } from "./packs/detailing/calls"

type Q = "feeling" | "review" | "next_booking"
type SendKey = "sent" | "already" | "opted_out" | "not_allowed" | "unavailable" | "no_email" | "failed" | "none"

export type FlowCallsTexts = {
  invite: {
    title: string
    body: (time: string) => string
    /** Sans fournisseur vocal : jamais de promesse d'appel. */
    titleSms: string
    bodySms: (time: string) => string
    yes: string
    no: string
    settingsLink: string
  }
  questions: Record<Q, string>
  shortLabels: Record<Q, string>
  voiceIntro: (service: string, client: string) => string
  buttons: Record<"yes" | "no" | "retire" | "save" | "skip" | "allYes" | "notePlaceholder" | "photos" | "followUp", string>
  results: { feeling: Record<"noted" | "none", string>; review: Record<SendKey, string>; next_booking: Record<SendKey, string> }
  announce: Record<"yes" | "no", (label: string) => string>
  checkin: Record<
    | "title" | "empty" | "done" | "already" | "notFound" | "invalid" | "error" | "noPhone" | "smsOnly" | "noSms"
    | "followUpNotNeeded" | "followUpAlready",
    string
  > & { followUpSaved: (days: number) => string }
  settings: Record<
    | "title" | "enabled" | "daily" | "each" | "phoneNote" | "save" | "saved" | "retiredTitle" | "restore"
    | "autoYes" | "autoNo" | "invalidTime" | "migrationPending" | "eachUnavailable",
    string
  >
  sms: {
    checkin: (count: number, url: string | null) => string
    summary: (lines: string[]) => string
    followUp: (client: string, url: string | null) => string
  }
  email: { subject: (business: string) => string; heading: string; body: (client: string) => string; button: string }
}

export type FlowCallsPack = { calls: FlowCallsTexts }

const PACKS = { detailing: { calls: detailingCalls } } satisfies Record<string, FlowCallsPack>

export const FLOW_PACK: keyof typeof PACKS = "detailing"

export function getFlowPack(): FlowCallsPack {
  return PACKS[FLOW_PACK]
}

/** Titre et texte de l'encart ; `voice` = fournisseur vocal configuré (lu côté serveur). */
export function flowInviteTexts(voice: boolean, time: string): { title: string; body: string } {
  const t = getFlowPack().calls.invite
  return voice ? { title: t.title, body: t.body(time) } : { title: t.titleSms, body: t.bodySms(time) }
}

// ---------------------------------------------------------------------------
// L125 — interface d'un pack métier (questionnaire, plan de la semaine, aide) :
// lue via getFlowPack() de lib/flow/packs (distinct des textes d'appels ci-dessus).
// ---------------------------------------------------------------------------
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
  /** L132 — page d'accueil de Flow. */
  home: FlowHomeTexts
}

/** L132 — ce que Flow a fait (journal) : clés neutres. */
export type FlowJournalKind = "review" | "weather" | "followup" | "season"

export type FlowHomeTexts = {
  hello: (firstName: string | null) => string
  sayActions: string
  sayNothing: string
  /** Employé : les actions sont réservées au responsable. */
  sayReadOnly: string
  later: string
  send: string
  see: string
  publish: string
  sent: string
  gone: string
  checkin: (count: number) => { title: string; detail: string }
  instagram: { title: string; detail: string }
  journalTitle: string
  yesterday: string
  someone: string
  journal: Record<FlowJournalKind, (name: string) => string>
  settingsTitle: string
  automationLink: string
}
