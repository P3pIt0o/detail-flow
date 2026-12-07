/**
 * L132 — Page d'accueil de Flow, fichier PUR (aucune base) : « Bonjour », la phrase
 * de Flow, 3 actions du jour au maximum tirées de l'existant (plan L125, proposition
 * L130, point après prestation L128, Instagram L127) et le journal « Ce que j'ai fait
 * pour vous ». Aucun mot de métier ici : les textes viennent du pack.
 */
import type { FlowBrief, FlowProposalView } from "./automation/run"
import type { FlowJournalKind, FlowPack } from "./pack"
import type { AutomationKey, AutomationMode } from "./agent/settings"
import { frontBlocked, isAutomated, proposalType, shortName, withoutAutomated, type FlowPlanAction } from "./plan"
import { rankByYield } from "./engine/rules"
import { isActionSnoozed, type FlowActionMemory } from "./types"

export const FLOW_HOME_MAX = 3
export const FLOW_JOURNAL_MAX = 5
/** Instagram proposé si rien n'a été préparé depuis ce délai. */
const QUIET_MS = 7 * 86_400_000
/** Actions du plan qui touchent l'argent (impayés, journée vide) : en tête. */
const MONEY_KEYS: ReadonlySet<string> = new Set(["invoices_followup", "empty_day"])

/* ------------------------------------ L136 ------------------------------------ */

/** Clé « présentation vue » dans `flow_profiles.actions` (aucune migration). */
export const FLOW_INTRO_KEY = "flow_intro"

/** Présentation en 3 écrans : une fois par entreprise, propriétaire / admin, jamais en assistance. */
export function shouldShowIntro(o: { canAct: boolean; isSuperAdmin: boolean; available: boolean; actions: FlowActionMemory }): boolean {
  return o.canAct && !o.isSuperAdmin && o.available && !o.actions[FLOW_INTRO_KEY]
}

/** Report de 24 h d'une ligne hors plan (proposition, point, Instagram). */
export const homeSnoozeKey = (itemKey: string) => `home:${itemKey}`

export function isHomeSnoozeTarget(v: unknown): v is string {
  return typeof v === "string" && /^(proposal:\d{1,12}|checkin|instagram)$/.test(v)
}

/** Actions qui mènent à la recherche de prospects. */
const SEARCH_KEYS: ReadonlySet<string> = new Set(["partners_outreach", "companies_outreach", "prospect_followup"])
const isSearchItem = (i: FlowHomeItem) => i.kind === "plan" && SEARCH_KEYS.has(i.action.key)

/**
 * Une seule entrée vers la recherche : l'action du jour OU la carte. Sans carte ni
 * action (prospection retirée), la semaine reste telle quelle.
 */
export function singleSearchEntry(
  items: FlowHomeItem[],
  week: FlowPlanAction[],
  cardAllowed: boolean,
): { showCard: boolean; week: FlowPlanAction[] } {
  const onHome = items.some(isSearchItem)
  const showCard = cardAllowed && !onHome
  return { showCard, week: onHome || showCard ? week.filter((a) => !SEARCH_KEYS.has(a.key)) : week }
}

export type FlowHomeItem = { key: string; title: string; detail: string; gain: string } & (
  | { kind: "plan"; action: FlowPlanAction }
  | { kind: "proposal"; proposalId: number; cta: string }
  | { kind: "link"; href: string; cta: string }
)

export type FlowHomeInput = {
  /** OWNER / ADMIN (ou super-admin) : seuls à voir des actions. */
  canAct: boolean
  plan: FlowPlanAction[]
  proposal: FlowProposalView | null
  checkinCount: number
  /** `lastPostAt` : null = jamais, undefined = inconnu (lecture impossible → rien proposé). */
  instagram: { connected: boolean; lastPostAt: Date | null | undefined }
  now: Date
  /** Plan de la semaine indisponible (formule, migration) : dit en tête plutôt que « Tout est à jour ». */
  locked?: string | null
  /** L136 — reports enregistrés (`flow_profiles.actions`). */
  memory?: FlowActionMemory
  /** L151 — modes des automatisations (null / absent : illisibles, rien n'est retiré). */
  modes?: Partial<Record<AutomationKey, AutomationMode>> | null
  /** L151 — événement nouveau d'une action (lève la règle « une fois par semaine »). */
  eventOf?: (key: string) => string
  timezone?: string | null
  /** L153 — ce que chaque famille de proposition a réellement rapporté (centimes). */
  yields?: Record<string, number>
}

/** Actions du jour (ordre fixe D2, coupé à 3) et phrase de Flow. */
export function buildFlowHome(
  input: FlowHomeInput,
  pack: FlowPack,
): { say: string; items: FlowHomeItem[]; front: FlowHomeItem | null; later: FlowHomeItem[] } {
  const t = pack.home
  if (!input.canAct) return { say: t.sayReadOnly, items: [], front: null, later: [] }
  const memory = input.memory ?? {}
  const eventOf = input.eventOf ?? (() => "")
  // L153 : la relance proposée suit la même règle ; une alerte météo (urgente) n'y est jamais soumise.
  const keyOf = (i: FlowHomeItem) => (i.kind === "plan" ? i.action.key : i.kind === "proposal" ? "empty_day" : i.key === "instagram" ? "instagram" : null)
  const blocked = (i: FlowHomeItem) => {
    const key = keyOf(i)
    return key !== null && frontBlocked(memory, key, i.kind === "proposal" ? "" : eventOf(key), input.now, input.timezone || undefined)
  }
  const yields = input.yields ?? {}
  const hasYield = Object.values(yields).some((v) => v > 0)
  const yieldOf = (i: FlowHomeItem) => {
    if (!hasYield) return 0
    if (i.kind === "link" && i.key.startsWith("proposal:")) return Infinity
    const key = keyOf(i)
    return key ? (yields[proposalType(key)] ?? 0) : 0
  }
  const planKept = withoutAutomated(input.plan, input.modes)
  const plan = (a: FlowPlanAction): FlowHomeItem => {
    const { gain, shortCta } = pack.actions[a.key]
    const action = shortCta ? { ...a, cta: shortCta } : a
    return { kind: "plan", key: `plan:${a.key}`, title: a.title, detail: a.why === gain ? "" : a.why, gain, action }
  }
  const p = input.proposal
  const ig = input.instagram
  const igDue = !isAutomated("instagram", input.modes) && ig.connected && ig.lastPostAt !== undefined && (ig.lastPostAt === null || input.now.getTime() - ig.lastPostAt.getTime() >= QUIET_MS)
  const items: FlowHomeItem[] = [
    ...planKept.filter((a) => MONEY_KEYS.has(a.key)).map(plan),
    // Météo : « Voir » vers l'écran Aujourd'hui (Oui / Non) ; relance : « Envoyer » (aperçu validé).
    ...(p?.kind === "weather"
      ? [{ kind: "link" as const, key: `proposal:${p.id}`, title: p.title, detail: p.detail, gain: t.gains.weather, href: "/admin", cta: t.see }]
      : []),
    ...(p && p.kind !== "weather"
      ? [{ kind: "proposal" as const, key: `proposal:${p.id}`, title: p.title, detail: p.detail, gain: t.gains.followup, proposalId: p.id, cta: t.send }]
      : []),
    ...(input.checkinCount > 0
      ? [{ kind: "link" as const, key: "checkin", ...t.checkin(input.checkinCount), gain: t.gains.checkin, href: "#flow-points", cta: t.see }]
      : []),
    ...planKept.filter((a) => !MONEY_KEYS.has(a.key)).map(plan),
    ...(igDue
      ? [{ kind: "link" as const, key: "instagram", ...t.instagram, gain: t.gains.instagram, href: "/admin/flow/instagram/nouvelle", cta: t.publish }]
      : []),
  ]
    .filter((i) => i.kind === "plan" || !isActionSnoozed(input.memory ?? {}, homeSnoozeKey(i.key), input.now))
    // Une seule action de recherche à la fois (la première).
    .filter((i, index, all) => !isSearchItem(i) || all.findIndex(isSearchItem) === index)
  // L151 : un type déjà passé en tête cette semaine suit les autres (il reste visible dans « Ensuite »).
  const ranked = rankByYield(items, yieldOf)
  const all = [...ranked.filter((i) => !blocked(i)), ...ranked.filter(blocked)]
  const ordered = all.slice(0, FLOW_HOME_MAX)
  // L153 : une relance qui attend l'accord du pro n'est jamais coupée de la liste.
  const waiting = all.find((i) => i.kind === "proposal")
  if (waiting && !ordered.includes(waiting)) ordered[ordered.length - 1] = waiting
  const front = ordered.find((i) => !blocked(i)) ?? null
  const say = front ? t.sayActions : ordered.length > 0 ? t.nothingNew : (input.locked ?? t.sayNothing)
  return { say, items: ordered, front, later: ordered.filter((i) => i !== front) }
}

/** Bloc L130 de l'écran Aujourd'hui : rendu seulement s'il a un contenu (sinon il n'affiche que son lien). */
export function briefHasContent(b: FlowBrief | null): b is FlowBrief {
  return b !== null && (b.proposal !== null || b.season !== null || b.sending > 0)
}

export type FlowJournalEntry = { at: Date; kind: FlowJournalKind; name: string | null }
export type FlowJournalLine = { key: string; time: string; text: string }

function safeZone(tz: string | null | undefined): string {
  try {
    return new Intl.DateTimeFormat("fr-FR", { timeZone: tz || "Europe/Paris" }).resolvedOptions().timeZone
  } catch {
    return "Europe/Paris"
  }
}

const ymd = (d: Date, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(d)

/** « 09:12 » aujourd'hui, « hier », sinon « 12 nov. », dans le fuseau du tenant. */
export function journalTime(at: Date, now: Date, tz: string | null | undefined, yesterday: string): string {
  const timeZone = safeZone(tz)
  const day = ymd(at, timeZone)
  const today = ymd(now, timeZone)
  if (day === today) return new Intl.DateTimeFormat("fr-FR", { timeZone, hour: "2-digit", minute: "2-digit" }).format(at)
  const prev = new Date(`${today}T12:00:00Z`)
  prev.setUTCDate(prev.getUTCDate() - 1)
  if (day === prev.toISOString().slice(0, 10)) return yesterday
  return new Intl.DateTimeFormat("fr-FR", { timeZone, day: "numeric", month: "short" }).format(at)
}

/** 5 dernières lignes, la plus récente d'abord. */
export function buildJournal(entries: FlowJournalEntry[], now: Date, tz: string | null | undefined, pack: FlowPack): FlowJournalLine[] {
  const t = pack.home
  return [...entries]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, FLOW_JOURNAL_MAX)
    .map((e, i) => ({
      key: `${e.kind}-${e.at.getTime()}-${i}`,
      time: journalTime(e.at, now, tz, t.yesterday),
      text: t.journal[e.kind]((e.name && shortName(e.name)) || t.someone),
    }))
}
