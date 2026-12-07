/**
 * L65 — Tableau de bord d'acquisition (calcul PUR, sans base ni effet de bord).
 * Les requêtes sont dans `acquisition-queries.ts` ; ici on ne fait que des maths
 * sur des « faits par tenant » déjà agrégés.
 */

import { COMMERCIAL_PLANS, LEGACY_COMMERCIAL_PLANS } from "@/lib/pricing/plans"

export const DAY_MS = 86_400_000
export const WEEKS_SHOWN = 12
export const RELAUNCH_UNCONFIGURED_AFTER_DAYS = 3
export const ACTIVE_WINDOW_DAYS = 30

export type TenantFacts = {
  companyId: number
  name: string
  createdAt: Date
  licensePlan: string | null
  /** `companies.status` : BETA | ACTIVE | SUSPENDED | ARCHIVED. */
  status?: string | null
  /** ≥ 1 service visible ET ≥ 1 jour d'ouverture. */
  pageConfigured: boolean
  firstBookingAt: Date | null
  /** Dernière activité connue : réservation ou session d'un membre. */
  lastActivityAt: Date | null
  ownerEmail: string | null
}

export type Stage = "Inscrit" | "Page configurée" | "1re réservation"

export function stageOf(t: TenantFacts): Stage {
  if (t.firstBookingAt) return "1re réservation"
  if (t.pageConfigured) return "Page configurée"
  return "Inscrit"
}

/** Libellés publics : `lib/pricing/plans.ts` fait foi ; FOUNDER n'est pas une offre vendue. */
// Les comptes existants peuvent encore être sur une ancienne formule (offre unique depuis L101) :
// on garde tous les noms, l'offre actuelle l'emportant pour une même licence.
const PLAN_LABELS: Record<string, string> = {
  ...Object.fromEntries(LEGACY_COMMERCIAL_PLANS.map((p) => [p.licensePlan, p.name])),
  ...Object.fromEntries(COMMERCIAL_PLANS.map((p) => [p.licensePlan, p.name])),
  FOUNDER: "Fondateur",
}

export function planLabel(licensePlan: string | null): string {
  if (!licensePlan) return "Autre"
  return PLAN_LABELS[licensePlan] ?? "Autre"
}

/** Date AAAA-MM-JJ à l'heure de Paris. */
const parisDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Europe/Paris" })

/** Lundi (à l'heure de Paris) de la semaine contenant `d`, porté par une date à 00:00 UTC. */
export function weekStart(d: Date): Date {
  const x = new Date(`${parisDate(d)}T00:00:00Z`)
  const dow = (x.getUTCDay() + 6) % 7 // lundi = 0
  return new Date(x.getTime() - dow * DAY_MS)
}

export type WeekRow = {
  start: Date
  signups: number
  configured: number
  firstBookings: number
}

/**
 * 12 semaines, de la plus ancienne à la courante. Inscriptions et pages configurées
 * sont comptées par semaine d'inscription (cohorte) ; 1res réservations par semaine
 * de la 1re réservation.
 */
export function buildWeeks(tenants: TenantFacts[], now: Date): WeekRow[] {
  const current = weekStart(now).getTime()
  const rows: WeekRow[] = []
  for (let i = WEEKS_SHOWN - 1; i >= 0; i--) {
    rows.push({ start: new Date(current - i * 7 * DAY_MS), signups: 0, configured: 0, firstBookings: 0 })
  }
  const index = (d: Date) => {
    const w = weekStart(d).getTime()
    const i = (w - (current - (WEEKS_SHOWN - 1) * 7 * DAY_MS)) / (7 * DAY_MS)
    return Number.isInteger(i) && i >= 0 && i < WEEKS_SHOWN ? i : -1
  }
  for (const t of tenants) {
    const s = index(t.createdAt)
    if (s >= 0) {
      rows[s].signups++
      if (t.pageConfigured) rows[s].configured++
    }
    if (t.firstBookingAt) {
      const b = index(t.firstBookingAt)
      if (b >= 0) rows[b].firstBookings++
    }
  }
  return rows
}

export function isActive(t: TenantFacts, now: Date): boolean {
  return !!t.lastActivityAt && t.lastActivityAt.getTime() >= now.getTime() - ACTIVE_WINDOW_DAYS * DAY_MS
}

export function countActive(tenants: TenantFacts[], now: Date): number {
  return tenants.filter((t) => isActive(t, now)).length
}

/** Toutes les formules dans l'ordre de la gamme (zéros compris), puis « Autre ». */
export function countByPlan(tenants: TenantFacts[]): { label: string; count: number }[] {
  const map = new Map<string, number>([...Object.values(PLAN_LABELS), "Autre"].map((label) => [label, 0]))
  for (const t of tenants) {
    const l = planLabel(t.licensePlan)
    map.set(l, (map.get(l) ?? 0) + 1)
  }
  return [...map.entries()].map(([label, count]) => ({ label, count }))
}

export type RelaunchRow = {
  companyId: number
  name: string
  createdAt: Date
  stage: Stage
  email: string | null
  reason: "sans page configurée" | "sans activité 30 j"
}

/** Comptes suspendus ou fermés : jamais relancés (ils restent comptés dans les indicateurs). */
const NEVER_RELAUNCH = new Set(["SUSPENDED", "ARCHIVED"])

const MAX_NAME_LENGTH = 120

/**
 * Le nom est saisi librement (donnée non fiable) : il ne doit fabriquer ni ligne ni colonne,
 * ni être évalué comme une formule de tableur, et sa longueur est bornée (texte copié et export).
 */
const safeName = (s: string) =>
  s
    .replace(/[\p{Cc}\p{Zl}\p{Zp}·]+/gu, " ")
    .trim()
    .replace(/^(?=[=+\-@])/, "'")
    .slice(0, MAX_NAME_LENGTH)

/** Inscrits > 3 j sans page configurée, ou sans activité depuis 30 j. */
export function relaunchList(tenants: TenantFacts[], now: Date): RelaunchRow[] {
  const out: RelaunchRow[] = []
  for (const t of tenants) {
    if (NEVER_RELAUNCH.has(t.status ?? "")) continue
    const age = now.getTime() - t.createdAt.getTime()
    let reason: RelaunchRow["reason"] | null = null
    if (!t.pageConfigured && age > RELAUNCH_UNCONFIGURED_AFTER_DAYS * DAY_MS) reason = "sans page configurée"
    else if (!isActive(t, now) && age > ACTIVE_WINDOW_DAYS * DAY_MS) reason = "sans activité 30 j"
    if (reason) {
      out.push({ companyId: t.companyId, name: t.name, createdAt: t.createdAt, stage: stageOf(t), email: t.ownerEmail, reason })
    }
  }
  return out.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()) // plus récents en tête
}

/** Une ligne par tenant : entreprise, date, étape, e-mail. Aucun message commercial. */
export function relaunchCopyText(rows: RelaunchRow[]): string {
  return rows
    .map((r) => [safeName(r.name), parisDate(r.createdAt), r.stage, r.email ?? "—"].join(" · "))
    .join("\n")
}

export function buildReport(tenants: TenantFacts[], now: Date) {
  return {
    generatedAt: now.toISOString(),
    weeks: buildWeeks(tenants, now).map((w) => ({ ...w, start: w.start.toISOString().slice(0, 10) })),
    active30d: countActive(tenants, now),
    totalTenants: tenants.length,
    byPlan: countByPlan(tenants),
    toRelaunch: relaunchList(tenants, now).map((r) => ({
      company: safeName(r.name),
      signedUpAt: parisDate(r.createdAt),
      stage: r.stage,
      reason: r.reason,
      ownerEmail: r.email,
    })),
  }
}
