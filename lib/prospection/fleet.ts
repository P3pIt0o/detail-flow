/**
 * L121 — calculateur « prix pour une flotte » (fichier PUR, centimes entiers).
 *
 * Forfait mensuel = véhicules × passages par mois × prix par passage. Aucune
 * remise, aucun montant inventé : le prix par passage est saisi ou repris d'une
 * prestation du catalogue, le coût du salarié est saisi par le detailer.
 * Bornes = garde-fous de saisie (pas des règles commerciales).
 */

export const FLEET_MAX_VEHICLES = 1000
export const FLEET_MAX_VISITS_PER_MONTH = 31
/** 10 000 € par passage au plus. */
export const FLEET_MAX_UNIT_CENTS = 1_000_000
/** 1 000 000 € par mois au plus. */
export const FLEET_MAX_EMPLOYEE_CENTS = 100_000_000

export type FleetInput = {
  vehicles: number
  visitsPerMonth: number
  unitPriceCents: number
  /** Coût mensuel d'un salarié, saisi par le detailer ; null = pas de comparaison. */
  employeeMonthlyCostCents: number | null
}

export type FleetResult =
  | { ok: true; monthlyCents: number; visitsPerMonthTotal: number; differenceCents: number | null }
  | { ok: false; field: "vehicles" | "visitsPerMonth" | "unitPriceCents" | "employeeMonthlyCostCents" }

function intIn(v: number, min: number, max: number): boolean {
  return Number.isInteger(v) && v >= min && v <= max
}

export function computeFleetPrice(input: FleetInput): FleetResult {
  if (!intIn(input.vehicles, 1, FLEET_MAX_VEHICLES)) return { ok: false, field: "vehicles" }
  if (!intIn(input.visitsPerMonth, 1, FLEET_MAX_VISITS_PER_MONTH)) return { ok: false, field: "visitsPerMonth" }
  if (!intIn(input.unitPriceCents, 0, FLEET_MAX_UNIT_CENTS)) return { ok: false, field: "unitPriceCents" }
  const emp = input.employeeMonthlyCostCents
  if (emp !== null && !intIn(emp, 0, FLEET_MAX_EMPLOYEE_CENTS)) return { ok: false, field: "employeeMonthlyCostCents" }
  const visitsPerMonthTotal = input.vehicles * input.visitsPerMonth
  const monthlyCents = visitsPerMonthTotal * input.unitPriceCents
  return { ok: true, monthlyCents, visitsPerMonthTotal, differenceCents: emp === null ? null : emp - monthlyCents }
}

/**
 * Convertit une saisie en euros (« 49 », « 49,90 », « 1 200.5 ») en centimes.
 * Vide → null. Invalide (négatif, plus de 2 décimales, texte) → NaN.
 */
export function parseEurosToCents(raw: string): number | null {
  const s = raw.replace(/[\s  €]/g, "").replace(",", ".")
  if (s === "") return null
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return Number.NaN
  const [int, dec = ""] = s.split(".")
  return Number(int) * 100 + Number((dec + "00").slice(0, 2))
}
