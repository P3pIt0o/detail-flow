/**
 * L158 — Fenêtre « offre de lancement » : logique pure (aucun accès base, aucun Stripe).
 *
 * Montants, date et textes viennent UNIQUEMENT de `lib/pricing/plans.ts` ; les prix réellement facturés
 * (Checkout) sont passés par l'appelant (`getAllInOfferDisplay`). Rien n'est écrit en dur ici.
 */

import {
  ALL_IN_PLAN,
  ALL_IN_REGULAR_MONTHLY_PRICE_CENTS,
  ALL_IN_REGULAR_YEARLY_PRICE_CENTS,
  LAUNCH_PRICE_COPY,
  LAUNCH_PRICE_ENDS_AT,
  PRICING_COPY,
  formatPriceCents,
  isLaunchPeriod,
} from "@/lib/pricing/plans"

/* --------------------------------- Éligibilité -------------------------------- */

export type LaunchOfferEligibilityInput = {
  now: Date
  /** Réglage `OFFRE_UNIQUE` : faux → l'offre de lancement n'existe pas. */
  singleOffer: boolean
  /** Membre réel de l'entreprise (jamais un super-admin en assistance non membre). */
  isMember: boolean
  /** `stripeSubscriptionId` renseigné : même critère que la page Abonnement. */
  hasSubscription: boolean
  /** Fermeture déjà mémorisée pour CE couple (utilisateur, entreprise). */
  dismissed: boolean
}

export function shouldShowLaunchOffer(input: LaunchOfferEligibilityInput): boolean {
  return (
    input.singleOffer &&
    input.isMember &&
    !input.hasSubscription &&
    !input.dismissed &&
    isLaunchPeriod(input.now)
  )
}

/* ------------------------------------ Vue ------------------------------------- */

/** Données sérialisables passées au composant client : tout est déjà calculé côté serveur. */
export type LaunchOfferView = {
  monthlyCents: number
  yearlyCents: number
  monthlyLabel: string
  yearlyLabel: string
  regularMonthlyCents: number
  regularMonthlyLabel: string
  /** Remise mensuelle (régulier − lancement), `null` si ≤ 0. */
  monthlyDiscountCents: number | null
  monthlyDiscountLabel: string | null
  /** Économie sur 12 mois ((régulier − lancement) × 12), `null` si ≤ 0. */
  yearlySavingCents: number | null
  yearlySavingLabel: string | null
  /** Prix annuel après le lancement, affiché en face du prix annuel. */
  regularYearlyLabel: string
  /** Économie en mode Annuel (annuel régulier − annuel de lancement), `null` si ≤ 0. */
  annualSavingCents: number | null
  annualSavingLabel: string | null
  /** Mention fiscale des tarifs. */
  taxNote: string
  yearlyNote: string | null
  yearlyAvailable: boolean
  endsAtMs: number
  deadlineLabel: string
  deadlineDayLabel: string
  guarantee: string
  next: string
  countdownLabel: string
  condition: string
  highlights: string[]
}

/** Économie annuelle en centimes ; `null` si elle n'est pas positive (jamais affichée à 0 ou négative). */
export function computeYearlySavingCents(regularMonthlyCents: number, launchMonthlyCents: number): number | null {
  const saving = (regularMonthlyCents - launchMonthlyCents) * 12
  return Number.isFinite(saving) && saving > 0 ? saving : null
}

/** Retire des points forts les lignes à 0 (SMS) et toute mention « 0 % de commission » (décision de la fiche). */
export function filterLaunchHighlights(highlights: readonly string[]): string[] {
  return highlights.filter((line) => {
    if (/:\s*0\s+offerts?/i.test(line)) return false
    if (/(^|[^\d.,])0\s*%\s*de commission/i.test(line)) return false
    return true
  })
}

/** Dernière minute du lancement (« jj mois aaaa à 23 h 59 »), heure de Paris, déduite de LAUNCH_PRICE_ENDS_AT. */
export function formatLaunchDeadline(endsAt: Date = LAUNCH_PRICE_ENDS_AT): string {
  const last = new Date(endsAt.getTime() - 60_000)
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(last)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ""
  return `${get("day")} ${get("month")} ${get("year")} à ${get("hour")} h ${get("minute")}`
}

/** Dernier jour du lancement sans l'année (titre de la carte « Avant le … »), heure de Paris. */
export function formatLaunchDeadlineDay(endsAt: Date = LAUNCH_PRICE_ENDS_AT): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long" }).format(
    new Date(endsAt.getTime() - 60_000),
  )
}

/** Temps restant, recalculé chaque minute par le composant. Jamais négatif. */
export function splitCountdown(remainingMs: number): { days: number; hours: number; minutes: number } {
  const totalMinutes = Math.max(0, Math.floor(remainingMs / 60_000))
  return {
    days: Math.floor(totalMinutes / 1440),
    hours: Math.floor((totalMinutes % 1440) / 60),
    minutes: totalMinutes % 60,
  }
}

export function buildLaunchOfferView(input: {
  monthlyCents: number
  yearlyCents: number
  yearlyAvailable: boolean
}): LaunchOfferView {
  const regular = ALL_IN_REGULAR_MONTHLY_PRICE_CENTS
  const discount = regular - input.monthlyCents
  const saving = computeYearlySavingCents(regular, input.monthlyCents)
  const annualGap = ALL_IN_REGULAR_YEARLY_PRICE_CENTS - input.yearlyCents
  const annualSaving = annualGap > 0 ? annualGap : null
  return {
    monthlyCents: input.monthlyCents,
    yearlyCents: input.yearlyCents,
    monthlyLabel: formatPriceCents(input.monthlyCents),
    yearlyLabel: formatPriceCents(input.yearlyCents),
    regularMonthlyCents: regular,
    regularMonthlyLabel: formatPriceCents(regular),
    monthlyDiscountCents: discount > 0 ? discount : null,
    monthlyDiscountLabel: discount > 0 ? formatPriceCents(discount) : null,
    yearlySavingCents: saving,
    yearlySavingLabel: saving === null ? null : formatPriceCents(saving),
    regularYearlyLabel: formatPriceCents(ALL_IN_REGULAR_YEARLY_PRICE_CENTS),
    annualSavingCents: annualSaving,
    annualSavingLabel: annualSaving === null ? null : formatPriceCents(annualSaving),
    taxNote: PRICING_COPY.note,
    yearlyNote: ALL_IN_PLAN.yearly?.note ?? null,
    yearlyAvailable: input.yearlyAvailable,
    endsAtMs: LAUNCH_PRICE_ENDS_AT.getTime(),
    deadlineLabel: formatLaunchDeadline(),
    deadlineDayLabel: formatLaunchDeadlineDay(),
    guarantee: LAUNCH_PRICE_COPY.guarantee,
    next: LAUNCH_PRICE_COPY.next,
    countdownLabel: LAUNCH_PRICE_COPY.countdownLabel,
    condition: LAUNCH_PRICE_COPY.condition,
    highlights: filterLaunchHighlights(ALL_IN_PLAN.highlights).slice(0, LAUNCH_HIGHLIGHTS_MAX),
  }
}

/** Nombre de points « Tout est inclus » montrés dans la fenêtre (aperçu validé : 4). */
export const LAUNCH_HIGHLIGHTS_MAX = 4

/**
 * Vue de la fenêtre à partir de l'affichage calculé comme le Checkout (éligibilité réelle, L138).
 * `null` si l'affichage est indisponible/invérifiable, sans Price mensuel, ou si le prix de lancement n'est PAS applicable
 * (prix mensuel non réduit) : on ne promet jamais un prix que le Checkout ne facturera pas.
 */
export function buildLaunchOfferFromDisplay(
  display: { monthlyPriceCents: number; yearlyPriceCents: number; monthlyAvailable?: boolean; yearlyAvailable: boolean } | null,
): LaunchOfferView | null {
  // L89 : sans Price mensuel, l'offre est « Bientôt disponible ».
  if (!display || display.monthlyAvailable === false) return null
  if (!(display.monthlyPriceCents < ALL_IN_REGULAR_MONTHLY_PRICE_CENTS)) return null
  return buildLaunchOfferView({
    monthlyCents: display.monthlyPriceCents,
    yearlyCents: display.yearlyPriceCents,
    yearlyAvailable: display.yearlyAvailable,
  })
}
