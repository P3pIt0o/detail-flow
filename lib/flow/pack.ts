/**
 * Pack métier de Flow : tous les textes propres au métier. Le reste de Flow ne
 * lit que `getFlowPack()`. Un autre métier ajoute `packs/<métier>/*` et change
 * `FLOW_PACK`.
 */
import { detailingCalls } from "./packs/detailing/calls"
import { detailingProspects } from "./packs/detailing/prospects"
import * as detailingConso from "./packs/detailing/conso"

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
  /** L136 — sous les réglages : qui reçoit quoi, et par quel moyen. */
  explain: (o: { mode: "daily" | "each"; smsOnly: boolean }) => string
  seeMessage: string
}

export type FlowCallsPack = { calls: FlowCallsTexts }

const PACKS = { detailing: { calls: detailingCalls } } satisfies Record<string, FlowCallsPack>

export const FLOW_PACK: keyof typeof PACKS = "detailing"

export function getFlowPack(): FlowCallsPack {
  return PACKS[FLOW_PACK]
}

/** Textes et banque de produits du suivi de consommation (L142). */
export function getConsoPack(): typeof detailingConso {
  return detailingConso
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
import type { WeekDoneTexts } from "./week-done"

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
  "invoices_followup",
  "prospect_followup",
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
  /** L126 — prospects Flow « Contacté » dont la relance est due. */
  prospectFollowups?: number
  /** L126 — jours entiers écoulés depuis « Contacté » (plus récent / plus ancien), null si inconnu. */
  prospectDays?: { min: number; max: number } | null
}

export type FlowActionText = {
  title: (c: FlowTextContext) => string
  why: (c: FlowTextContext) => string
  /** Libellé du bouton principal. */
  cta: string
  /** L136 — libellé court des actions du jour, quand `cta` est trop long. */
  shortCta?: string
  /** L136 — « ce que vous y gagnez », sous l'action du jour. */
  gain: string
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
  /** L136 — présentation en 3 écrans (aussi affichée à la place du refus de formule). */
  presentation: {
    slides: { title: string; text: string }[]
    next: string
    start: string
    skip: string
    plans: string
  }
}

/** L132 — ce que Flow a fait (journal) : clés neutres. */
export type FlowJournalKind = "review" | "weather" | "followup" | "season"

export type FlowHomeTexts = {
  hello: (firstName: string | null) => string
  sayActions: string
  sayNothing: string
  /** Employé : les actions sont réservées au responsable. */
  sayReadOnly: string
  /** L136 — ligne permanente sous « Bonjour ». */
  tagline: string
  later: string
  send: string
  see: string
  publish: string
  authorize: string
  gains: Record<"followup" | "weather" | "checkin" | "instagram", string>
  instagramExplain: string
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
  /** L151 — « Cette semaine, Flow a travaillé pour vous » et tuiles de la page Flow. */
  weekDone: WeekDoneTexts
  /** L151 — « pourquoi aujourd'hui » d'une proposition jamais montrée en tête. */
  whyNew: string
  nothingNew: string
  /** L151 — page Flow et réglages : libellés des trois modes et pastilles. */
  modeLabel: Record<"auto" | "ask" | "off", string>
  badge: Record<"auto" | "ask" | "off" | "soon", string>
  page: {
    thisWeek: string
    todo: string
    planTitle: (done: number, total: number) => string
    missions: string
    ideas: string
    settings: string
  }
}

// ---------------------------------------------------------------------------
// L126 — prospection : types neutres ; textes, catégories, requêtes de recherche
// et règles d'angle dans packs/<métier>/prospects.ts.
// ---------------------------------------------------------------------------

/** Règle d'angle : quelle prestation du catalogue proposer à ce type d'entreprise. */
export type FlowProspectAngle = {
  /** Mots cherchés dans le nom des prestations (minuscules, sans accent), par ordre de préférence. */
  match: string[]
  /** « Pourquoi lui ». */
  why: string
  /** Nom court de l'offre (ex. « Préparation avant vente »). */
  offer: string
  /** Ce que le pro propose, à l'infinitif (ex. « préparer vos … avant vente »), repris dans les messages. */
  pitch: string
  /** Phrase de présentation à la 1re personne pour la visite sur place (ex. « Je prépare les véhicules … »). */
  intro: string
  /**
   * Passages par mois cités dans la formule : uniquement là où la fiche donne l'exemple
   * (« 4 préparations par mois »), avec le total mensuel (décision du 30/11 : garage seul).
   * null = prix unitaire seul, sans total.
   */
  visits: number | null
  /** Angle qui suppose que le pro se déplace. */
  needsMobile: boolean
  /** Phrase quand le pro ne se déplace pas (remplace `why`). */
  noMobile?: string
  /** Prestation utile absente du catalogue. */
  missing: string
}

export type FlowProspectCategory = {
  id: string
  label: string
  /** Pluriel court pour « N … ajoutés ». */
  plural: string
  /** Sous-titre sous le libellé (l'offre). */
  hint: string
  /** Texte envoyé à la recherche de lieux. */
  query: string
  angle: FlowProspectAngle
  /** Ajouter l'idée « valorisation » si le catalogue la permet. */
  bonus: boolean
}

/** Données d'un message (toutes déjà nettoyées ; `price` = libellé prêt, ex. « à partir de 89 € »). */
export type FlowProspectMessageContext = {
  prospect: string
  city: string | null
  business: string
  businessCity: string | null
  offer: string
  pitch: string
  intro: string
  service: string | null
  price: string | null
  /** Prénom du membre connecté (session), null si inconnu. */
  firstName?: string | null
}

export type FlowProspectsTexts = {
  categories: FlowProspectCategory[]
  /** Idée « valorisation » (prestations haut de gamme). */
  bonus: { match: string[]; text: (service: string, price: string) => string }
  /** `total` = passages × prix (libellé prêt), null quand `visits` est null. */
  formula: (o: { offer: string; visits: number | null; service: string; price: string; total: string | null }) => string
  messages: {
    visit: (c: FlowProspectMessageContext) => string
    phone: (c: FlowProspectMessageContext) => string
    emailSubject: (c: FlowProspectMessageContext) => string
    emailBody: (c: FlowProspectMessageContext) => string
    linkedin: (c: FlowProspectMessageContext) => string
  }
  /** Phrase de la carte « Trouver des prospects » sur la page Flow. */
  cardHint: string
}

const PROSPECT_PACKS = { detailing: detailingProspects } satisfies Record<keyof typeof PACKS, FlowProspectsTexts>

export function getFlowProspectsPack(): FlowProspectsTexts {
  return PROSPECT_PACKS[FLOW_PACK]
}
