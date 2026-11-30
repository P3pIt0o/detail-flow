/**
 * L132 — Page d'accueil de Flow, fichier PUR (aucune base) : « Bonjour », la phrase
 * de Flow, 3 actions du jour au maximum tirées de l'existant (plan L125, proposition
 * L130, point après prestation L128, Instagram L127) et le journal « Ce que j'ai fait
 * pour vous ». Aucun mot de métier ici : les textes viennent du pack.
 */
import type { FlowBrief, FlowProposalView } from "./automation/run"
import type { FlowJournalKind, FlowPack } from "./pack"
import { shortName, type FlowPlanAction } from "./plan"

export const FLOW_HOME_MAX = 3
export const FLOW_JOURNAL_MAX = 5
/** Instagram proposé si rien n'a été préparé depuis ce délai. */
const QUIET_MS = 7 * 86_400_000
/** Actions du plan qui touchent l'argent (impayés, journée vide) : en tête. */
const MONEY_KEYS: ReadonlySet<string> = new Set(["invoices_followup", "empty_day"])

export type FlowHomeItem = { key: string; title: string; detail: string } & (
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
}

/** Actions du jour (ordre fixe D2, coupé à 3) et phrase de Flow. */
export function buildFlowHome(input: FlowHomeInput, pack: FlowPack): { say: string; items: FlowHomeItem[] } {
  const t = pack.home
  if (!input.canAct) return { say: t.sayReadOnly, items: [] }
  const plan = (a: FlowPlanAction): FlowHomeItem => ({ kind: "plan", key: `plan:${a.key}`, title: a.title, detail: a.why, action: a })
  const p = input.proposal
  const ig = input.instagram
  const igDue = ig.connected && ig.lastPostAt !== undefined && (ig.lastPostAt === null || input.now.getTime() - ig.lastPostAt.getTime() >= QUIET_MS)
  const items: FlowHomeItem[] = [
    ...input.plan.filter((a) => MONEY_KEYS.has(a.key)).map(plan),
    // Météo : « Voir » vers l'écran Aujourd'hui (Oui / Non) ; relance : « Envoyer » (aperçu validé).
    ...(p?.kind === "weather" ? [{ kind: "link" as const, key: `proposal:${p.id}`, title: p.title, detail: p.detail, href: "/admin", cta: t.see }] : []),
    ...(p && p.kind !== "weather" ? [{ kind: "proposal" as const, key: `proposal:${p.id}`, title: p.title, detail: p.detail, proposalId: p.id, cta: t.send }] : []),
    ...(input.checkinCount > 0 ? [{ kind: "link" as const, key: "checkin", ...t.checkin(input.checkinCount), href: "#flow-points", cta: t.see }] : []),
    ...input.plan.filter((a) => !MONEY_KEYS.has(a.key)).map(plan),
    ...(igDue ? [{ kind: "link" as const, key: "instagram", ...t.instagram, href: "/admin/flow/instagram/nouvelle", cta: t.publish }] : []),
  ].slice(0, FLOW_HOME_MAX)
  return { say: items.length > 0 ? t.sayActions : (input.locked ?? t.sayNothing), items }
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
