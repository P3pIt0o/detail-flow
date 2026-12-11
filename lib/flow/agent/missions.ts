/**
 * L147 — missions de prospection en 6 étapes (fichier PUR, aucun mot métier :
 * les textes viennent du pack). Une mission affiche toujours l'étape suivante.
 */
import type { CatalogItem } from "@/lib/flow/angles"
import type { AgentAngle, AgentPack, MissionAnswer, MissionStepKey, ResultCounts } from "./pack"

export const ANSWERS: readonly MissionAnswer[] = ["interested", "not_interested", "call_back"]
export const isAnswer = (v: unknown): v is MissionAnswer => (ANSWERS as readonly unknown[]).includes(v)

/** Comptes par prospect (une fiche = une ligne), pour UNE catégorie de prospection. */
export type MissionCounts = {
  found: number
  noEmail: number
  /** Premiers e-mails préparés, pas encore partis. */
  waiting: number
  contacted: number
  /** Relances préparées ou à venir. */
  followupsPending: number
  /** Contactés sans réponse dont la relance n'est pas encore partie. */
  awaitingRelaunch: number
  /** Réponses signalées sans qualification. */
  repliedUnanswered: number
  /** « Intéressé » sans rendez-vous ni client. */
  interestedOpen: number
  clients: number
  /** Reste-t-il un prospect à contacter ? */
  usable: boolean
}

const STEP_ORDER: readonly MissionStepKey[] = ["find", "contact", "relaunch", "answers", "proposal", "partner"]

/** Étapes terminées (dans l'ordre : une étape n'est finie que si les précédentes le sont). */
export function stepsDone(c: MissionCounts): boolean[] {
  const find = c.found > 0
  const contact = find && c.waiting === 0 && !c.usable && c.contacted > 0
  const relaunch = contact && c.followupsPending === 0 && c.awaitingRelaunch === 0
  const answers = relaunch && c.repliedUnanswered === 0
  const proposal = answers && c.interestedOpen === 0
  return [find, contact, relaunch, answers, proposal, c.clients > 0]
}

/** Cercle traité : plus aucun prospect utilisable, aucune relance en attente ni à venir, rien à qualifier. */
export const isTreated = (c: MissionCounts) => stepsDone(c)[4]

export type Mission = {
  angle: string
  noun: string
  steps: Array<{ key: MissionStepKey; title: string; detail: string | null; state: "done" | "current" | "todo" }>
  /** Toujours renseignée : jamais une impasse. */
  next: string
  treated: boolean
  noEmail: number
  noEmailNote: string | null
  waitingApproval: boolean
  waitingNote: string | null
  offNote: string | null
  proposal: string | null
  nextCircle: string | null
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
const euros = (cents: number) => `${(cents / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} €`

/** Cercle suivant : première idée de prospection par e-mail d'une autre catégorie, sans aucun prospect encore. */
export function nextCircleOf(angle: AgentAngle, pack: AgentPack, triedCategories: ReadonlySet<string>): AgentAngle | null {
  return pack.angles.find((a) => a.kind === "prospect" && a.idea && a.category && a.category !== angle.category && !triedCategories.has(a.category)) ?? null
}

/** Mission affichée : premier cercle commencé non traité ; sinon le dernier traité ; sinon celui du plan. */
export function pickMission(
  entries: Array<{ angle: AgentAngle; counts: MissionCounts }>,
  planAngle: AgentAngle | null,
): { angle: AgentAngle; counts: MissionCounts | null } | null {
  const started = entries.filter((e) => e.counts.found > 0)
  const open = started.find((e) => !isTreated(e.counts))
  const pick = open ?? started[started.length - 1]
  if (pick) return pick
  return planAngle ? { angle: planAngle, counts: null } : null
}

const NONE: MissionCounts = { found: 0, noEmail: 0, waiting: 0, contacted: 0, followupsPending: 0, awaitingRelaunch: 0, repliedUnanswered: 0, interestedOpen: 0, clients: 0, usable: false }

/** Compteurs réels affichés dans les étapes ; null quand il n'y a rien à compter. */
function stepDetail(key: MissionStepKey, c: MissionCounts): string | null {
  const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`
  const relaunches = c.followupsPending + c.awaitingRelaunch
  if (key === "find") return c.found > 0 ? plural(c.found, "trouvé", "trouvés") : null
  if (key === "contact") return c.contacted > 0 ? plural(c.contacted, "contacté", "contactés") : null
  if (key === "relaunch") return relaunches > 0 ? plural(relaunches, "relance prévue", "relances prévues") : null
  if (key === "proposal") return c.interestedOpen > 0 ? plural(c.interestedOpen, "intéressé", "intéressés") : null
  if (key === "partner") return c.clients > 0 ? plural(c.clients, "gagné", "gagnés") : null
  return null
}

export function buildMission(input: {
  angle: AgentAngle
  counts: MissionCounts | null
  mode: "off" | "ask" | "auto"
  nextCircle: AgentAngle | null
  catalog: CatalogItem[]
  pack: AgentPack
}): Mission {
  const { angle, pack } = input
  const c = input.counts ?? NONE
  const noun = angle.noun ?? "prospects"
  const t = pack.mission.steps(noun)
  const done = stepsDone(c)
  const treated = c.found > 0 && isTreated(c)
  const current = done.findIndex((d, i) => !d && i < 5)
  const steps = STEP_ORDER.map((key, i) => ({
    key,
    title: t[key].title,
    detail: stepDetail(key, c),
    state: done[i] ? ("done" as const) : i === current ? ("current" as const) : ("todo" as const),
  }))
  const nextCircle = treated ? (input.nextCircle?.tryLabel ?? null) : null
  const next = treated ? pack.mission.treated(noun, nextCircle) : t[STEP_ORDER[current === -1 ? 5 : current]].next
  const service = angle.services?.map((w) => input.catalog.find((x) => fold(x.name).includes(w))).find(Boolean)
  const priceLine = service ? pack.priceLine(service.name, euros(service.priceCents), service.fromPrice) : null
  return {
    angle: angle.key,
    noun,
    steps,
    next,
    treated,
    noEmail: c.noEmail,
    noEmailNote: c.noEmail > 0 ? pack.mission.noEmail(c.noEmail, noun) : null,
    waitingApproval: input.mode === "ask" && c.waiting > 0,
    waitingNote: input.mode === "ask" && c.waiting > 0 ? pack.mission.waitingApproval(c.waiting) : null,
    offNote: input.mode === "off" && c.found > 0 && (c.usable || c.waiting > 0) ? pack.mission.prospectingOff : null,
    proposal: c.interestedOpen > 0 ? pack.mission.proposal({ pitch: angle.pitch ?? "", priceLine }) : null,
    nextCircle,
  }
}

export type ResultsView = { title: string; lines: string[]; empty: string | null; suggestion: string | null }

/** « Ce que Flow vous a rapporté » : seulement des comptes réels ; rien à montrer = phrase franche + mission utile. */
export function buildResults(counts: ResultCounts, missionNext: string | null, pack: AgentPack): ResultsView {
  const lines = pack.results.lines(counts)
  return {
    title: pack.results.title,
    lines,
    empty: lines.length ? null : pack.results.none,
    suggestion: lines.length ? null : pack.results.suggest(missionNext),
  }
}
