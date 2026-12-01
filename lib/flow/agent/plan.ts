/**
 * L137 — Plan de la semaine, construit par RÈGLES (fichier PUR, aucun mot métier,
 * aucun appel de rédaction : tout le texte vient du pack).
 */
import type { CatalogItem } from "@/lib/flow/angles"
import type { AgentAngle, AgentPack } from "./pack"

export type ActionKind = "prospect" | "manual" | "followups" | "reviews" | "instagram"
export type Outcome = "reply" | "meeting" | "client"
export const OUTCOMES: readonly Outcome[] = ["reply", "meeting", "client"]
export const isOutcome = (v: unknown): v is Outcome => (OUTCOMES as readonly unknown[]).includes(v)

export type PlanAction = {
  angle: string
  kind: ActionKind
  title: string
  /** Ce que l'action peut rapporter : phrase du pack, plus le prix du catalogue du pro s'il y en a un. */
  gain: string
  isNew: boolean
  removed: boolean
  executedAt: string | null
  outcome: Outcome | null
}

export type PlanData = { goal: string; actions: PlanAction[]; exhausted: boolean }
export type PlanStatus = "proposed" | "validated" | "skipped"
export type PastPlan = { week: string; status: PlanStatus; data: PlanData }

export const MAX_ACTIONS = 4
export const MIN_ACTIONS = 2
export const MAX_FAILED_TRIES = 2
export const RESULT_DELAY_DAYS = 7

/** Lundi (YYYY-MM-DD) de la semaine d'une date locale. */
export function mondayOf(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

const actionsOf = (history: PastPlan[]) => history.flatMap((p) => p.data.actions)

/** Actions essayées 2 fois (exécutées, 7 jours écoulés) sans aucun résultat : abandonnées. */
export function droppedAngles(history: PastPlan[], now: Date): Set<string> {
  const failed = new Map<string, number>()
  const won = new Set<string>()
  for (const a of actionsOf(history)) {
    if (a.outcome) won.add(a.angle)
    else if (a.executedAt && now.getTime() - Date.parse(a.executedAt) >= RESULT_DELAY_DAYS * 86_400_000) {
      failed.set(a.angle, (failed.get(a.angle) ?? 0) + 1)
    }
  }
  return new Set([...failed].filter(([k, n]) => n >= MAX_FAILED_TRIES && !won.has(k)).map(([k]) => k))
}

const euros = (cents: number) => `${(cents / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} €`

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()

function toAction(a: AgentAngle, catalog: CatalogItem[], pack: AgentPack, isNew: boolean): PlanAction {
  const service = a.services?.map((w) => catalog.find((c) => fold(c.name).includes(w))).find(Boolean)
  const gain = service ? `${a.gain} ${pack.priceLine(service.name, euros(service.priceCents), service.fromPrice)}` : a.gain
  return { angle: a.key, kind: a.kind, title: a.title, gain, isNew, removed: false, executedAt: null, outcome: null }
}

/**
 * Plan : ce qui a marché, puis ce qui est en cours d'essai, et UNE idée jamais
 * proposée à cette entreprise (retirée ou refusée compte comme proposée).
 * `history` : plans passés, le plus récent d'abord.
 */
export function buildPlan(
  history: PastPlan[],
  ctx: { kinds: ReadonlySet<ActionKind>; catalog: CatalogItem[]; now: Date },
  pack: AgentPack,
): PlanData {
  const usable = pack.angles.filter((a) => ctx.kinds.has(a.kind))
  const proposed = new Set(actionsOf(history).map((a) => a.angle))
  const dropped = droppedAngles(history, ctx.now)
  const removedLast = new Set((history[0]?.data.actions ?? []).filter((a) => a.removed).map((a) => a.angle))
  const won = new Set(actionsOf(history).filter((a) => a.outcome).map((a) => a.angle))
  const idea = usable.find((a) => a.idea && !proposed.has(a.key))

  // Reprises : déjà exécutées (jamais abandonnées), les gagnantes d'abord, puis les plus récentes.
  const executed = [...new Set(actionsOf(history).filter((a) => a.executedAt || a.outcome).map((a) => a.angle))]
  const kept = executed
    .sort((x, y) => Number(won.has(y)) - Number(won.has(x)))
    .map((k) => usable.find((a) => a.key === k))
    .filter((a): a is AgentAngle => !!a && !dropped.has(a.key) && !removedLast.has(a.key))

  // Actions de fond (relances, avis, publications), jamais présentées comme une nouveauté, à tour de rôle :
  // jamais proposée d'abord, puis la plus anciennement proposée.
  const lastSeen = (key: string) => {
    const i = history.findIndex((p) => p.data.actions.some((a) => a.angle === key))
    return i < 0 ? history.length : i
  }
  const waiting = usable
    .filter((a) => !a.idea && !dropped.has(a.key) && !removedLast.has(a.key) && !kept.includes(a))
    .sort((x, y) => lastSeen(y.key) - lastSeen(x.key))

  // Une place est réservée à une action de fond qui attend son tour.
  const chosen = kept.slice(0, MAX_ACTIONS - 1 - (waiting.length ? 1 : 0))
  const size = () => chosen.length + (idea ? 1 : 0)
  for (const [i, a] of waiting.entries()) {
    if (size() >= (i === 0 ? MAX_ACTIONS : MIN_ACTIONS + 1)) break
    chosen.push(a)
  }
  const actions = chosen.map((a) => toAction(a, ctx.catalog, pack, false))
  if (idea) actions.push(toAction(idea, ctx.catalog, pack, true))
  const hasProspect = actions.some((a) => a.kind === "prospect" || a.kind === "manual")
  return { goal: hasProspect ? pack.goals.business : pack.goals.bookings, actions, exhausted: !idea }
}

export type ReviewCounts = { sent: number; relaunched?: number; target: string | null; replies: number; meetings: number; clients: number; next: string | null }

/** Bilan du vendredi en une phrase (plus l'annonce de la suite). */
export function reviewSentence(c: ReviewCounts, pack: AgentPack): string {
  return pack.review(c)
}
