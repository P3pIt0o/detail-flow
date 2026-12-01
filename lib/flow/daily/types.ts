/**
 * L129 — Point du jour de Flow : types partagés (fichier PUR, aucun mot métier).
 * Les textes affichés viennent du pack métier (`getFlowDailyPack()`).
 */
import type { FlowStage } from "../types"
import type { TopicAnswer, TopicWords } from "../memory/model"

/** Liste FERMÉE des actions que Flow peut proposer (l'IA choisit et rédige, le code exécute). */
export const FLOW_DAILY_ACTIONS = ["relaunch_clients", "offer_slot", "request_review", "find_prospects", "prepare_post", "open_screen"] as const
export type FlowDailyAction = (typeof FLOW_DAILY_ACTIONS)[number]
export const isFlowDailyAction = (v: unknown): v is FlowDailyAction =>
  typeof v === "string" && (FLOW_DAILY_ACTIONS as readonly string[]).includes(v)

/** Sujets des propositions (clés neutres), par ordre de priorité. */
export const FLOW_DAILY_TOPICS = [
  "week_plan",
  "abandoned_payments",
  "low_conversion",
  "empty_day",
  "review_requests",
  "followups",
  "duration",
  "surcharge",
  "price_check",
  "ads",
  "prospects",
  "share_work",
] as const
export type FlowDailyTopic = (typeof FLOW_DAILY_TOPICS)[number]
export const isFlowDailyTopic = (v: unknown): v is FlowDailyTopic =>
  typeof v === "string" && (FLOW_DAILY_TOPICS as readonly string[]).includes(v)

export const MAX_DAILY_PROPOSALS = 3

/** Chiffres du tenant courant, tous repris de valeurs existantes (aucun montant inventé). */
export type DailyFacts = {
  today: string
  /** 0 = dimanche. */
  weekday: number
  month: number
  /** Visiteurs uniques des 7 derniers jours (null : suivi des visites absent). */
  visits7: number | null
  bookingClicks7: number | null
  /** Réservations créées les 7 derniers jours / les 7 jours d'avant. */
  bookings7: number
  bookingsPrev7: number
  completed7: number
  completedTotal: number
  /** Prestations terminées ces 3 derniers jours sans demande d'avis. */
  reviewCandidates: number
  /** Paiements en ligne abandonnés (30 jours), sans paiement réussi ensuite. */
  abandonedPayments30: number
  /** Acompte en pourcentage (null si fixe ou aucun). */
  depositPercent: number | null
  /** Médiane anonyme de la région (null sous 5 entreprises). */
  regionDepositMedian: number | null
  emptyDay: { date: string; label: string } | null
  emptyDays7: number
  formerClients: number
  pendingFollowups: number
  followupsSent24h: number
  /** Prestation du pro nettement au-dessus de la médiane de la région (euros entiers). */
  servicePrice: { name: string; priceEuros: number; medianEuros: number } | null
  longerService: { name: string; count: number } | null
  surchargeIssues: number
  debriefIssues30: number
  serviceCount: number
  mobile: boolean
  stage: FlowStage
  partnersChannel: boolean
  city: string | null
  businessName: string
  /** L137 — ce que le plan de la semaine validé laisse au pro (absent : aucun plan). */
  planTodo?: string[]
}

export type DailyCandidate = {
  /** Identifiant stable dans le point du jour (`p1`, `p2`…). */
  id: string
  topic: FlowDailyTopic
  action: FlowDailyAction
  /** Chiffres cités : une proposition sans chiffre n'existe pas. */
  numbers: number[]
  title: string
  detail: string
  cta: string
  /** Écran ouvert par « Oui » (jamais une modification de réglage ou de montant). */
  href: string | null
  /** Message prêt à envoyer à la main. */
  message: string | null
  mapsUrl: string | null
}

export type DailyProposal = DailyCandidate & { answer: TopicAnswer | null }

export type DailyDone = { topic: FlowDailyTopic; text: string }

export type DailyQuestion = { id: string; question: string; answer: string; href: string | null }

export type DailyPoint = {
  day: string
  calibrationDay: number | null
  proposals: DailyProposal[]
  done: DailyDone[]
  question: DailyQuestion | null
  calibration: string | null
  /** Rien d'utile : aucun SMS. */
  quiet: boolean
}

/** Situations qui déclenchent une question fréquente (clés neutres). */
export const FLOW_SITUATIONS = [
  "week1",
  "starting",
  "empty_days",
  "visits_no_booking",
  "debrief_issue",
  "longer",
  "one_service",
  "winter",
  "mobile",
  "few_done",
] as const
export type FlowSituation = (typeof FLOW_SITUATIONS)[number]

export type DailyTexts = { title: string; detail: string; cta: string; message?: string; mapsQuery?: string }

/** Interface du pack métier pour le point du jour. */
export type FlowDailyPack = {
  assistantName: string
  productName: string
  topics: Record<FlowDailyTopic, { label: string; texts: (f: DailyFacts) => DailyTexts }>
  done: { review_requests: (n: number) => string; followups: (n: number) => string }
  /** Une question par jour de calibrage (7). */
  calibration: string[]
  calibrationIntro: string
  openQuestion: string
  questions: Array<{ id: string; situation: FlowSituation; question: string; answer: string; href: string | null }>
  topicWords: TopicWords
  sms: (headline: string, url: string | null) => string
  quietLine: string
  answers: {
    isAi: string
    secret: string
    noted: string
    ruleSaved: (text: string) => string
    limit: string
    tooShort: string
  }
  /** Types de prestation reconnus par mots-clés (comparaison régionale). */
  serviceTypes: Array<{ key: string; words: string[] }>
  brainLabels: { profile: string; rules: string; never: string; worked: string; notes: string }
}
