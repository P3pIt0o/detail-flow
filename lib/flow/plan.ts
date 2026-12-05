/**
 * L125 — Plan de la semaine de Flow, généré par RÈGLES (aucune IA).
 *
 * Fichier PUR : reçoit le profil (questionnaire) et quelques données du tenant
 * courant, rend 3 à 5 actions concrètes. Aucun mot de métier ici : les textes
 * viennent du pack (`getFlowPack()`).
 */

import { FLOW_ACTION_KEYS, type FlowActionKey, type FlowPack, type FlowTextContext } from "./pack"
import { isActionSnoozed, type FlowPermission, type FlowProfile } from "./types"

export const FLOW_PLAN_MIN = 3
export const FLOW_PLAN_MAX = 5

/** Données du tenant courant utiles aux règles (déjà filtrées par companyId). */
export type FlowContext = {
  businessName: string
  city: string | null
  openDayCount: number
  serviceCount: number
  /** 3 derniers clients venus (noms courts). */
  recentClients: string[]
  /** L136 — mêmes clients, noms entiers (y compris vides), pour la liste abrégée. */
  recentClientNames?: string[]
  hasPastClients: boolean
  /** Premier jour ouvert sans rendez-vous dans les 7 prochains jours. */
  emptyDay: { date: string; label: string } | null
  unpaidCount: number
  /** Paiement en ligne possible (Stripe Connect actif ET paiements activés) : condition de l'acompte. */
  paymentsReady: boolean
  /** L126 — prospects Flow « Contacté » dont la relance (J+3) est due. */
  prospectFollowups?: number
  /** L126 — jours entiers écoulés depuis « Contacté » pour ces relances (null si inconnu). */
  prospectDays?: { min: number; max: number } | null
}

export type FlowPlanAction = {
  key: FlowActionKey
  domain: FlowPermission
  /** Domaine autorisé : le message prêt à envoyer peut être montré. */
  allowed: boolean
  title: string
  why: string
  cta: string
  /** Lien interne (chemin admin) quand l'action ouvre un écran. */
  href: string | null
  /** Message prêt à envoyer à la main (seulement si `allowed`). */
  message: string | null
  /** Recherche sur la carte (prospection locale). */
  mapsUrl: string | null
}

/** Domaine d'autorisation de chaque action. */
const DOMAIN: Record<FlowActionKey, FlowPermission> = {
  setup_hours: "suggestions",
  setup_service: "suggestions",
  partners_outreach: "prospecting",
  companies_outreach: "prospecting",
  linkedin_post: "prospecting",
  review_requests: "reviews",
  empty_day: "followups",
  share_work: "suggestions",
  word_of_mouth: "suggestions",
  pricing_check: "suggestions",
  no_show_deposit: "suggestions",
  quick_replies: "suggestions",
  invoices_followup: "suggestions",
  prospect_followup: "prospecting",
}

/** Écran ouvert par l'action (null = feuille avec message / carte). */
const HREF: Record<FlowActionKey, string | null> = {
  setup_hours: "/admin/parametres?tab=hours",
  setup_service: "/admin/prestations",
  // L136 : écran de recherche (domaine autorisé seulement, voir `toAction`).
  partners_outreach: "/admin/flow/prospects",
  companies_outreach: "/admin/flow/prospects",
  linkedin_post: null,
  review_requests: null,
  empty_day: null,
  share_work: "/admin/parametres?tab=gallery",
  word_of_mouth: "/admin/offres",
  pricing_check: "/admin/prestations",
  no_show_deposit: "/admin/parametres?tab=deposit",
  quick_replies: "/admin/ma-reservation",
  invoices_followup: "/admin/factures",
  prospect_followup: "/admin/flow/prospects",
}

/** L126 — une relance de prospect due passe en tête du plan (et du bloc Aujourd'hui). */
const PROSPECT_FOLLOWUP_SCORE = 1000

/** Actions toujours possibles : garantissent au moins 3 propositions. */
const BASE_SCORE: Partial<Record<FlowActionKey, number>> = {
  partners_outreach: 5,
  share_work: 4,
  word_of_mouth: 3,
  quick_replies: 2,
}

export function mapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/${encodeURIComponent(query)}`
}

function scores(profile: FlowProfile, ctx: FlowContext): Map<FlowActionKey, number> {
  const s = new Map<FlowActionKey, number>()
  const add = (k: FlowActionKey, n: number) => s.set(k, (s.get(k) ?? 0) + n)
  for (const [k, n] of Object.entries(BASE_SCORE)) add(k as FlowActionKey, n)

  if (ctx.openDayCount === 0) add("setup_hours", 100)
  if (ctx.serviceCount === 0) add("setup_service", 95)

  const b = new Set(profile.blockers)
  if (b.has("find_clients")) {
    add("partners_outreach", profile.stage === "regular" ? 10 : 30)
    add("review_requests", 15)
    add("empty_day", 20)
    add("word_of_mouth", 10)
    if (profile.stage === "growing") add("companies_outreach", 10)
  }
  if (b.has("pricing")) add("pricing_check", 40)
  if (b.has("no_shows")) add("no_show_deposit", 40)
  if (b.has("phone_time")) add("quick_replies", 40)
  if (b.has("reviews")) add("review_requests", 40)
  if (b.has("admin")) add("invoices_followup", ctx.unpaidCount > 0 ? 50 : 40)

  const c = new Set(profile.channels)
  if (c.has("partners")) add("partners_outreach", 25)
  if (c.has("companies")) add("companies_outreach", 25)
  if (c.has("google")) add("review_requests", 20)
  if (c.has("instagram")) add("share_work", 25)
  if (c.has("linkedin")) add("linkedin_post", 25)
  if (c.has("word_of_mouth")) add("word_of_mouth", 20)

  if (profile.stage === "starting") {
    add("partners_outreach", 10)
    add("review_requests", 5)
  } else if (profile.stage === "regular") {
    add("empty_day", 15)
    add("review_requests", 10)
    add("word_of_mouth", 10)
  } else {
    add("companies_outreach", 20)
    add("partners_outreach", 10)
  }

  // Règles d'éligibilité : pas de relance sans ancien client, pas d'avis sans client récent.
  if (!ctx.emptyDay || !ctx.hasPastClients) s.delete("empty_day")
  if ((ctx.recentClientNames ?? ctx.recentClients).length === 0) s.delete("review_requests")
  if (ctx.openDayCount > 0) s.delete("setup_hours")
  if (ctx.serviceCount > 0) s.delete("setup_service")
  // Pas d'acompte proposé tant que le paiement en ligne n'est pas possible.
  if (!ctx.paymentsReady) s.delete("no_show_deposit")
  if ((ctx.prospectFollowups ?? 0) > 0) add("prospect_followup", PROSPECT_FOLLOWUP_SCORE)
  return s
}

function toAction(key: FlowActionKey, profile: FlowProfile, pack: FlowPack, text: FlowTextContext): FlowPlanAction {
  const t = pack.actions[key]
  const domain = DOMAIN[key]
  const allowed = profile.permissions[domain] === true
  return {
    key,
    domain,
    allowed,
    title: t.title(text),
    why: t.why(text),
    cta: t.cta,
    // Recherche de prospects refusée : pas de lien, le bouton demande l'autorisation.
    href: !allowed && (key === "partners_outreach" || key === "companies_outreach") ? null : HREF[key],
    message: allowed && t.message ? t.message(text) : null,
    mapsUrl: t.mapsQuery ? mapsSearchUrl(t.mapsQuery(text)) : null,
  }
}

/**
 * 3 à 5 actions à la génération, de la plus utile à la moins utile. Une action
 * « faite » (7 j), « plus tard » (1 j) ou « pas pour moi » (14 j) est écartée
 * pendant sa pause. S'il en reste moins de 3, le plan montre seulement celles
 * qui existent (2, 1 ou aucune) : aucune action de remplissage (fiche).
 */
export function buildWeekPlan(profile: FlowProfile, ctx: FlowContext, pack: FlowPack, now: Date): FlowPlanAction[] {
  const s = scores(profile, ctx)
  const order = (k: FlowActionKey) => FLOW_ACTION_KEYS.indexOf(k)
  const ranked = [...s.entries()]
    .filter(([k]) => !isActionSnoozed(profile.actions, k, now))
    .sort((a, b) => b[1] - a[1] || order(a[0]) - order(b[0]))
    .map(([k]) => k)
    .slice(0, FLOW_PLAN_MAX)

  const text: FlowTextContext = {
    businessName: ctx.businessName,
    city: ctx.city,
    recentClients: ctx.recentClientNames ?? ctx.recentClients,
    emptyDayLabel: ctx.emptyDay?.label ?? null,
    prospectFollowups: ctx.prospectFollowups ?? 0,
    prospectDays: ctx.prospectDays ?? null,
  }
  return ranked.map((k) => toAction(k, profile, pack, text))
}

/* --------------------------- Données du contexte -------------------------- */

const WEEKDAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"]

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Premier jour ouvert (demain → J+7) sans aucun rendez-vous. */
export function findEmptyDay(
  today: string,
  openWeekdays: number[],
  bookedDates: string[],
): { date: string; label: string } | null {
  const open = new Set(openWeekdays)
  const booked = new Set(bookedDates)
  for (let i = 1; i <= 7; i++) {
    const date = addDays(today, i)
    const dow = new Date(`${date}T12:00:00Z`).getUTCDay()
    if (open.has(dow) && !booked.has(date)) return { date, label: WEEKDAYS[dow] }
  }
  return null
}

/** « Marc Dupont » → « Marc D. » (le pro voit ses propres clients, en court). */
export function shortName(full: string): string {
  const parts = full.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return ""
  if (parts.length === 1) return parts[0]
  return `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`
}
