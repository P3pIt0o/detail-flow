/**
 * L175 — Calculateurs de la formation. Tout est en CENTIMES ENTIERS et en points de base (1 % = 100) : aucun flottant d'argent.
 * Fichier pur (testé aux cas limites). Les valeurs affichées par défaut sont des EXEMPLES, jamais des prix imposés.
 */

import type { Formula } from "./types"

/** Cotisations micro, prestations de services BIC 2026 (21,2 %). Modifiable. Source : service-public.gouv.fr/vosdroits/F36232. */
export const DEFAULT_CONTRIBUTION_BP = 2120
/** Au-delà de 90 %, la formule n'a plus de sens : le taux est borné. */
export const MAX_CONTRIBUTION_BP = 9000
export const MAX_HOURS = 744
const MAX_CENTS = 10_000_000_000 // 100 millions d'euros : borne anti-valeurs absurdes

export type HourlyInput = { chargesCents: number; revenuCents: number; tauxBp: number; heures: number }
export type HourlyResult = {
  /** Taux horaire avec cotisations. */
  rateCents: number
  /** Même calcul sans cotisations. */
  rateWithoutContributionCents: number
  /** Écart à chaque heure si on oublie les cotisations. */
  gapCents: number
  tauxBp: number
}

/**
 * Enregistrement automatique : seulement quand plus aucun champ n'affiche un exemple (chaque champ saisi, repris d'une
 * réponse gardée ou relu avec « Garder »). Sinon on garderait un résultat que la personne n'a pas calculé.
 */
export function autoSavePayload<T>(payload: T | null, fields: readonly string[], own: ReadonlySet<string>): T | null {
  return fields.every((f) => own.has(f)) ? payload : null
}

function isMoney(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= MAX_CENTS
}

/** Borne le taux de cotisations entre 0 et 90 % ; valeur invalide → 0. */
export function clampContributionBp(n: unknown): number {
  if (typeof n !== "number" || !Number.isFinite(n)) return 0
  return Math.min(MAX_CONTRIBUTION_BP, Math.max(0, Math.round(n)))
}

/**
 * Taux horaire réel = (charges + revenu net voulu × 10000 / (10000 − taux)) / heures facturées.
 * 0 heure (ou hors bornes) → null : on n'affiche aucun résultat plutôt qu'un chiffre faux.
 */
export function computeHourlyRate(input: HourlyInput): HourlyResult | null {
  const { chargesCents, revenuCents, heures } = input
  if (!isMoney(chargesCents) || !isMoney(revenuCents)) return null
  if (typeof heures !== "number" || !Number.isFinite(heures) || heures <= 0 || heures > MAX_HOURS) return null
  // Taux vide ou illisible : aucun résultat (jamais compté comme 0 %).
  if (!Number.isFinite(input.tauxBp)) return null
  const tauxBp = clampContributionBp(input.tauxBp)
  const gross = Math.round((revenuCents * 10_000) / (10_000 - tauxBp))
  const rateCents = Math.round((chargesCents + gross) / heures)
  const rateWithoutContributionCents = Math.round((chargesCents + revenuCents) / heures)
  return { rateCents, rateWithoutContributionCents, gapCents: rateCents - rateWithoutContributionCents, tauxBp }
}

export type CeramicInput = { productCostCents: number; laborMinutes: number; hourlyRateCents: number }

/** Prix d'une céramique = produit + main-d'œuvre au taux horaire. Négatif ou absurde → null. */
export function computeCeramicPrice(input: CeramicInput): { productCents: number; laborCents: number; totalCents: number } | null {
  const { productCostCents, laborMinutes, hourlyRateCents } = input
  if (!isMoney(productCostCents) || !isMoney(hourlyRateCents)) return null
  if (typeof laborMinutes !== "number" || !Number.isFinite(laborMinutes) || laborMinutes < 0 || laborMinutes > 60 * 200) return null
  const laborCents = Math.round((laborMinutes * hourlyRateCents) / 60)
  return { productCents: productCostCents, laborCents, totalCents: productCostCents + laborCents }
}

export type TravelInput = { distanceKm: number; costPerKmCents: number; freeKm: number; travelMinutes: number; hourlyRateCents: number }

/**
 * Frais de déplacement : kilomètres aller-retour au-delà de la zone offerte × coût au km, plus le temps de trajet
 * facturé au taux horaire (0 minute = non facturé). Valeur négative ou absurde → null.
 */
export function computeTravelFee(input: TravelInput): { kmCents: number; timeCents: number; totalCents: number; billedKm: number } | null {
  const { distanceKm, costPerKmCents, freeKm, travelMinutes, hourlyRateCents } = input
  const nums = [distanceKm, freeKm, travelMinutes]
  if (nums.some((n) => typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 5000)) return null
  if (!isMoney(costPerKmCents) || !isMoney(hourlyRateCents)) return null
  // Au dixième de kilomètre : pas de « 14.600000000000001 km » à l'écran, et le montant suit le chiffre affiché.
  const billedKm = Math.round(Math.max(0, distanceKm * 2 - freeKm) * 10) / 10
  const kmCents = Math.round(billedKm * costPerKmCents)
  const timeCents = Math.round((travelMinutes * hourlyRateCents) / 60)
  return { kmCents, timeCents, totalCents: kmCents + timeCents, billedKm }
}

/** Saisie « 21,2 » ou « 1 200 » → nombre. Champ vide ou illisible (« 21,2% ») → NaN, jamais 0. */
export function parseDecimalInput(raw: string): number {
  const s = raw.replace(/\s/g, "").replace(",", ".")
  if (!s) return Number.NaN
  const n = Number(s)
  return Number.isFinite(n) ? n : Number.NaN
}

/** « 62,50 € » à partir de centimes entiers. */
export function formatEuroCents(cents: number): string {
  const sign = cents < 0 ? "-" : ""
  const abs = Math.abs(Math.round(cents))
  const euros = Math.floor(abs / 100)
  const rest = String(abs % 100).padStart(2, "0")
  return `${sign}${String(euros).replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${rest} €`
}

/** Saisie « 1 250,5 » → centimes entiers (125050). Invalide ou négatif → null. */
export function parseEuroInput(raw: string): number | null {
  const s = raw.replace(/[\s  €]/g, "").replace(",", ".")
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null
  const [e, c = ""] = s.split(".")
  const cents = Number(e) * 100 + Number(c.padEnd(2, "0"))
  return Number.isSafeInteger(cents) && cents <= MAX_CENTS ? cents : null
}

/** Le prix d'une formule finit dans `services.basePriceCents` (entier SQL). */
export const MAX_SERVICE_PRICE_CENTS = 2_147_483_647

export type FormulaRow = { nom: string; contenu: string; prix: string; duree: string }

const isEmptyRow = (r: FormulaRow) => !`${r.nom}${r.contenu}${r.prix}${r.duree}`.trim()

/** Lit une ligne de formule : la formule si elle est complète, sinon ce qu'il faut compléter. Ligne vide : rien à dire. */
export function readFormulaRow(r: FormulaRow): { formula: Formula | null; problemes: string[] } {
  if (isEmptyRow(r)) return { formula: null, problemes: [] }
  const prix = parseEuroInput(r.prix)
  const duree = Number(r.duree)
  const prixOk = prix !== null && prix <= MAX_SERVICE_PRICE_CENTS
  const dureeOk = Number.isInteger(duree) && duree > 0 && duree <= 1440
  const problemes: string[] = []
  if (!r.nom.trim()) problemes.push("Indique le nom pour garder cette formule.")
  if (!prixOk) problemes.push("Indique le prix en euros (ex. 49,90) pour garder cette formule.")
  if (!dureeOk) problemes.push("Indique la durée en minutes (ex. 120) pour garder cette formule.")
  const formula = problemes.length ? null : { nom: r.nom, contenu: r.contenu, prixCents: prix as number, dureeMin: duree }
  return { formula, problemes }
}

/**
 * Liste à enregistrer (elle remplace toute la précédente). `kept` : par ligne, la version déjà gardée. Une ligne
 * incomplète garde cette version ; une ligne entièrement vidée est retirée. `null` : rien à garder.
 */
export function formulasToKeep(rows: FormulaRow[], kept: Array<Formula | null>): Formula[] | null {
  const out = rows.flatMap((r, i) => {
    if (isEmptyRow(r)) return []
    const formula = readFormulaRow(r).formula ?? kept[i]
    return formula ? [formula] : []
  })
  return out.length ? out : null
}
