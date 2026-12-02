/**
 * L129 — Point du jour construit par RÈGLES (fichier PUR, aucun mot métier).
 *
 * Chaque proposition naît d'un chiffre du tenant (sans chiffre utile : rien),
 * vient de la liste fermée d'actions et respecte la mémoire (« Jamais »,
 * « Pas maintenant », consignes). Ce que le pro a autorisé est exécuté par
 * l'appelant puis rapporté (« Fait pour vous ») ; le reste attend « Oui ».
 */
import { calibrationDay as calibrationDayOf, isTopicBlocked, type FlowMemory } from "../memory/model"
import {
  FLOW_DAILY_TOPICS,
  MAX_DAILY_PROPOSALS,
  type DailyCandidate,
  type DailyDone,
  type DailyFacts,
  type DailyPoint,
  type DailyQuestion,
  type FlowDailyAction,
  type FlowDailyPack,
  type FlowDailyTopic,
  type FlowSituation,
} from "./types"

type Rule = { action: FlowDailyAction; numbers: (f: DailyFacts) => number[] | null; href: (f: DailyFacts) => string | null }

const none = () => null

/** Éligibilité et chiffres de chaque sujet ; `null` = pas de chiffre utile, pas de proposition. */
const RULES: Record<FlowDailyTopic, Rule> = {
  abandoned_payments: {
    action: "open_screen",
    numbers: (f) =>
      f.abandonedPayments30 >= 2
        ? [f.abandonedPayments30, ...(f.depositPercent != null ? [f.depositPercent] : []), ...(f.depositPercent != null && f.regionDepositMedian != null ? [f.regionDepositMedian] : [])]
        : null,
    href: () => "/admin/parametres?tab=deposit",
  },
  low_conversion: {
    action: "open_screen",
    numbers: (f) => (f.visits7 != null && f.visits7 >= 20 && f.bookings7 * 20 <= f.visits7 ? [f.visits7, f.bookings7] : null),
    href: (f) => (f.bookingClicks7 != null && f.bookingClicks7 > f.bookings7 ? "/admin/parametres?tab=hours" : "/admin/prestations"),
  },
  empty_day: {
    action: "offer_slot",
    numbers: (f) => (f.emptyDay && f.formerClients > 0 ? [0, f.formerClients] : null),
    href: none,
  },
  review_requests: { action: "request_review", numbers: (f) => (f.reviewCandidates > 0 ? [f.reviewCandidates] : null), href: none },
  followups: { action: "relaunch_clients", numbers: (f) => (f.pendingFollowups > 0 ? [f.pendingFollowups] : null), href: () => "/admin" },
  duration: { action: "open_screen", numbers: (f) => (f.longerService && f.longerService.count >= 2 ? [f.longerService.count] : null), href: () => "/admin/prestations" },
  surcharge: { action: "open_screen", numbers: (f) => (f.surchargeIssues >= 2 ? [f.surchargeIssues] : null), href: () => "/admin/prestations" },
  price_check: {
    action: "open_screen",
    numbers: (f) => {
      const p = f.servicePrice
      if (!p || p.priceEuros <= p.medianEuros * 1.15) return null
      const weak = f.abandonedPayments30 >= 1 || (f.visits7 != null && f.visits7 >= 20 && f.bookings7 * 20 <= f.visits7) || f.bookings7 < f.bookingsPrev7
      return weak ? [p.priceEuros, p.medianEuros] : null
    },
    href: () => "/admin/prestations",
  },
  ads: {
    action: "open_screen",
    numbers: (f) => (f.emptyDays7 >= 3 && f.bookings7 <= 2 && f.bookingsPrev7 <= 2 ? [f.emptyDays7] : null),
    href: () => "/admin/flow/bonnes-pratiques?theme=pub",
  },
  prospects: {
    action: "find_prospects",
    numbers: (f) => (f.bookings7 < 3 && (f.partnersChannel || f.stage === "starting") ? [f.bookings7] : null),
    href: none,
  },
  share_work: { action: "prepare_post", numbers: (f) => (f.completed7 >= 2 ? [f.completed7] : null), href: () => "/admin/flow/instagram/nouvelle" },
}

export function mapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/${encodeURIComponent(query)}`
}

/** Ce que le pro a autorisé à Flow de faire seul (relu côté serveur à chaque point). */
export type DailyAutonomy = {
  /** Autorisation « Avis » de Flow ET droit de la formule. */
  reviews: boolean
  /** Autorisation « Relances » de Flow ET envoi automatique des relances activé. */
  followups: boolean
}

export type DailyPlan = {
  /** Propositions qui attendent « Oui » (au plus 3). */
  proposals: DailyCandidate[]
  /** Sujets à exécuter seuls puis à rapporter. */
  auto: DailyCandidate[]
  /** Tous les sujets possibles (pour la rédaction). */
  all: DailyCandidate[]
}

/** Candidats du jour, par priorité, sans les sujets écartés par la mémoire. */
export function planDaily(f: DailyFacts, m: FlowMemory, autonomy: DailyAutonomy, pack: FlowDailyPack, now: Date): DailyPlan {
  const all: DailyCandidate[] = []
  for (const topic of FLOW_DAILY_TOPICS) {
    if (isTopicBlocked(m, topic, now)) continue
    const rule = RULES[topic]
    const numbers = rule.numbers(f)
    if (!numbers || numbers.length === 0) continue
    const t = pack.topics[topic].texts(f)
    all.push({
      // L'identifiant EST le sujet : un point remplacé entre l'affichage et le clic
      // ne peut pas faire exécuter une autre action que celle affichée.
      id: topic,
      topic,
      action: rule.action,
      numbers,
      title: t.title,
      detail: t.detail,
      cta: t.cta,
      href: rule.href(f),
      message: t.message ?? null,
      mapsUrl: t.mapsQuery ? mapsSearchUrl(t.mapsQuery) : null,
    })
  }
  const isAuto = (c: DailyCandidate) => (c.topic === "review_requests" && autonomy.reviews) || (c.topic === "followups" && autonomy.followups)
  const auto = all.filter(isAuto)
  const proposals = all
    .filter((c) => !isAuto(c))
    .slice(0, MAX_DAILY_PROPOSALS)
  // Relances parties seules (envoi automatique) : elles ne sont plus « en attente »,
  // mais doivent quand même être rapportées.
  if (autonomy.followups && f.followupsSent24h > 0 && !isTopicBlocked(m, "followups", now) && !auto.some((c) => c.topic === "followups")) {
    const t = pack.topics.followups.texts(f)
    auto.push({ id: "followups", topic: "followups", action: RULES.followups.action, numbers: [f.followupsSent24h], title: t.title, detail: t.detail, cta: t.cta, href: null, message: null, mapsUrl: null })
  }
  return { proposals, auto, all }
}

/* ------------------------------ Question du jour ------------------------------ */

export function situations(f: DailyFacts, calibration: number | null): Set<FlowSituation> {
  const s = new Set<FlowSituation>()
  if (calibration != null) s.add("week1")
  if (f.stage === "starting") s.add("starting")
  if (f.emptyDays7 >= 3) s.add("empty_days")
  if (f.visits7 != null && f.visits7 >= 20 && f.bookings7 * 20 <= f.visits7) s.add("visits_no_booking")
  if (f.debriefIssues30 >= 1) s.add("debrief_issue")
  if (f.longerService) s.add("longer")
  if (f.serviceCount === 1) s.add("one_service")
  if (f.month === 12 || f.month <= 2) s.add("winter")
  if (f.mobile) s.add("mobile")
  if (f.completedTotal < 5) s.add("few_done")
  return s
}

/** Une question fréquente au plus par jour, seulement si elle colle à la situation, jamais deux fois. */
export function pickQuestion(f: DailyFacts, m: FlowMemory, calibration: number | null, pack: FlowDailyPack): DailyQuestion | null {
  const s = situations(f, calibration)
  const q = pack.questions.find((x) => s.has(x.situation) && !m.asked.includes(x.id))
  return q ? { id: q.id, question: q.question, answer: q.answer, href: q.href } : null
}

/* ------------------------------ Assemblage ------------------------------ */

export function doneItem(topic: FlowDailyTopic, count: number, pack: FlowDailyPack): DailyDone | null {
  if (!(count > 0)) return null
  if (topic === "review_requests") return { topic, text: pack.done.review_requests(count) }
  if (topic === "followups") return { topic, text: pack.done.followups(count) }
  return null
}

export function assemblePoint(input: {
  day: string
  memory: FlowMemory
  proposals: DailyCandidate[]
  done: DailyDone[]
  question: DailyQuestion | null
  pack: FlowDailyPack
}): DailyPoint {
  const calibration = calibrationDayOf(input.memory, input.day)
  const calibrationText = calibration != null ? (input.pack.calibration[calibration - 1] ?? null) : null
  const proposals = input.proposals.slice(0, MAX_DAILY_PROPOSALS).map((p) => ({ ...p, answer: null }))
  return {
    day: input.day,
    calibrationDay: calibration,
    proposals,
    done: input.done,
    question: input.question,
    calibration: calibrationText,
    quiet: proposals.length === 0 && input.done.length === 0 && !calibrationText,
  }
}

/**
 * Phrase courte du SMS : la première proposition encore en attente, sinon ce qui a été fait,
 * sinon la question de calibrage. Si le pro a déjà répondu à toutes les propositions
 * (point vu dans l'admin), rien à annoncer : pas de SMS.
 */
export function smsHeadline(p: DailyPoint): string | null {
  if (p.quiet) return null
  const pending = p.proposals.filter((x) => !x.answer)
  if (p.proposals.length > 0 && pending.length === 0) return null
  return pending[0]?.title ?? p.done[0]?.text ?? p.calibration
}

/** Relit un point stocké (jsonb) : valeurs inconnues ignorées. */
export function normalizePoint(raw: unknown, day: string): DailyPoint | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Partial<DailyPoint>
  if (!Array.isArray(r.proposals)) return null
  const proposals = r.proposals
    .filter((p) => p && typeof p.id === "string" && typeof p.title === "string" && (FLOW_DAILY_TOPICS as readonly string[]).includes(p.topic))
    .map((p) => ({ ...p, answer: p.answer === "yes" || p.answer === "later" || p.answer === "never" ? p.answer : null }))
  return {
    day,
    calibrationDay: typeof r.calibrationDay === "number" ? r.calibrationDay : null,
    proposals,
    done: Array.isArray(r.done) ? r.done.filter((d) => d && typeof d.text === "string") : [],
    question: r.question && typeof r.question.id === "string" ? r.question : null,
    calibration: typeof r.calibration === "string" ? r.calibration : null,
    quiet: r.quiet === true,
  }
}
