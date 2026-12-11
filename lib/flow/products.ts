/**
 * L131 — calculs purs de suivi des consommables (aucun mot du métier ici : le
 * pack `lib/flow/packs/<métier>/` fournit les produits et quantités proposés).
 * Volumes en ml (stock décimal), montants en centimes entiers.
 */

export type Tracking = {
  /** Contenance d'un bidon, en ml. */
  containerMl: number
  /** Concentré (dilué avant usage) ou prêt à l'emploi. */
  isConcentrate: boolean
  /** Dilution 1:N (ignorée si prêt à l'emploi). */
  dilutionParts: number | null
  /** Quantité de produit DILUÉ utilisée par prestation, en ml. */
  usagePerJobMl: number
  /** Reste estimé, en ml de produit tel qu'acheté. */
  stockMl: number
  /** Alerte quand il reste moins de N prestations. */
  alertJobs: number
}

export const CONTAINER_CHOICES_ML = [1000, 5000, 10000, 20000, 25000]
export const DILUTION_CHOICES = [5, 10, 20, 50, 100]
export const DEFAULT_ALERT_JOBS = 10
export const MIN_JOBS_TO_LEARN = 5
export const LEARN_MAX_FACTOR = 1.5

type Dilution = Pick<Tracking, "isConcentrate" | "dilutionParts">

function dilutionFactor(t: Dilution): number {
  return t.isConcentrate && t.dilutionParts && t.dilutionParts > 0 ? 1 + t.dilutionParts : 1
}

/** ml de produit tel qu'acheté consommés par une prestation. */
export function pureMlPerJob(t: Dilution & Pick<Tracking, "usagePerJobMl">): number {
  return t.usagePerJobMl > 0 ? t.usagePerJobMl / dilutionFactor(t) : 0
}

/** Prestations restantes = stock × (concentré ? 1+N : 1) / quantité par prestation (arrondi inférieur). */
export function remainingJobs(t: Dilution & Pick<Tracking, "usagePerJobMl" | "stockMl">): number {
  if (!(t.usagePerJobMl > 0) || !(t.stockMl > 0)) return 0
  // Petite marge contre les erreurs d'arrondi flottant (ex. 4800 × 11 / 1100).
  return Math.floor((t.stockMl * dilutionFactor(t)) / t.usagePerJobMl + 1e-9)
}

/** Nouveau stock après `jobs` prestations ; jamais négatif. */
export function consumeJobs(t: Dilution & Pick<Tracking, "usagePerJobMl" | "stockMl">, jobs = 1): number {
  return Math.max(0, t.stockMl - pureMlPerJob(t) * Math.max(0, jobs))
}

/** Coût produit d'une prestation = arrondi(prix d'un bidon × ml pur par prestation / contenance). */
export function costPerJobCents(unitPriceCents: number, t: Dilution & Pick<Tracking, "usagePerJobMl" | "containerMl">): number | null {
  if (!(t.containerMl > 0)) return null
  return Math.round((Math.max(0, unitPriceCents) * pureMlPerJob(t)) / t.containerMl)
}

export function isLow(t: Dilution & Pick<Tracking, "usagePerJobMl" | "stockMl" | "alertJobs">): boolean {
  return remainingJobs(t) < t.alertJobs
}

/**
 * Apprentissage au rachat quand l'ancien bidon est fini : le reste estimé a en fait
 * été consommé. quantité × (consommé + reste) / consommé, borné à ×1,5 ; inchangé
 * sous 5 prestations décomptées.
 */
export function learnUsagePerJob(t: Dilution & Pick<Tracking, "usagePerJobMl" | "stockMl"> & { jobsSincePurchase: number }): number {
  const consumed = t.jobsSincePurchase * pureMlPerJob(t)
  if (t.jobsSincePurchase < MIN_JOBS_TO_LEARN || !(consumed > 0)) return t.usagePerJobMl
  const factor = Math.min(LEARN_MAX_FACTOR, (consumed + Math.max(0, t.stockMl)) / consumed)
  return Math.round(t.usagePerJobMl * factor)
}

export type TrackingInput = {
  containerMl: number
  isConcentrate: boolean
  dilutionParts?: number | null
  usagePerJobMl: number
  alertJobs?: number | null
  serviceIds?: unknown[] | null
}

export type ParsedTracking = {
  containerMl: number
  isConcentrate: boolean
  dilutionParts: number | null
  usagePerJobMl: number
  alertJobs: number
  serviceIds: number[]
}

const posInt = (n: unknown, max: number) => typeof n === "number" && Number.isInteger(n) && n > 0 && n <= max

/** Validation des saisies (frontière de confiance : valeurs venues du navigateur). */
export function parseTracking(input: TrackingInput): { ok: true; value: ParsedTracking } | { ok: false; error: string } {
  if (!posInt(input.containerMl, 1_000_000)) return { ok: false, error: "Indiquez la contenance du bidon." }
  const isConcentrate = input.isConcentrate === true
  if (isConcentrate && !posInt(input.dilutionParts, 10_000)) return { ok: false, error: "Indiquez la dilution." }
  if (!posInt(input.usagePerJobMl, 1_000_000)) return { ok: false, error: "Indiquez la quantité utilisée par prestation." }
  const alertJobs = input.alertJobs ?? DEFAULT_ALERT_JOBS
  if (!(Number.isInteger(alertJobs) && alertJobs >= 0 && alertJobs <= 1000)) return { ok: false, error: "Seuil d'alerte invalide." }
  const serviceIds = [...new Set((input.serviceIds ?? []).filter((id): id is number => posInt(id, 2 ** 31 - 1)))]
  return {
    ok: true,
    value: {
      containerMl: input.containerMl,
      isConcentrate,
      dilutionParts: isConcentrate ? (input.dilutionParts as number) : null,
      usagePerJobMl: input.usagePerJobMl,
      alertJobs,
      serviceIds,
    },
  }
}
