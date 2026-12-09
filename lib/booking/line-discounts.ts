/**
 * L159 — Remise « phares -10 % avec une formule de lavage » (Cleanyzer uniquement).
 * Module PUR (aucune I/O) : le calcul est fait côté serveur par `buildQuote`, en centimes entiers.
 * La remise est portée par le prix de l'option phares elle-même, pour que le total, l'acompte,
 * la facture et le récapitulatif restent identiques.
 */

export const HEADLIGHTS_DISCOUNT_PERCENT = 10
/** Site personnalisé dont le tenant bénéficie de la règle (clé résolue côté serveur). */
export const LINE_DISCOUNT_SITE_KEY = "cleanyzer"

export function hasLineDiscounts(customSiteKey: string | null | undefined): boolean {
  return customSiteKey?.trim() === LINE_DISCOUNT_SITE_KEY
}

/** Option phares / optiques repérée par son slug (ou son nom si le slug est absent). */
export function isHeadlightOption(o: { slug?: string | null; name?: string | null }): boolean {
  return /phare|optique/i.test(`${o.slug ?? ""} ${o.name ?? ""}`)
}

/** Formule de lavage = prestation d'intérieur ou d'extérieur (jamais le textile). */
export function isWashService(s: { slug?: string | null }): boolean {
  return /^(interieur|exterieur)-/.test(s.slug ?? "")
}

export function headlightDiscountCents(priceCents: number): number {
  return Math.round((priceCents * HEADLIGHTS_DISCOUNT_PERCENT) / 100)
}

export type DiscountableLine = {
  uid: string
  isWash: boolean
  options: { optionId: number; optionName: string; priceCents: number; isHeadlight?: boolean }[]
}

/** Véhicule d'une ligne : les lignes d'un même véhicule partagent le préfixe d'uid « véhicule:… ». */
export function vehicleGroupKey(uid: string): string {
  const i = uid.indexOf(":")
  return i < 0 ? uid : uid.slice(0, i)
}

/**
 * Applique la remise en place : par véhicule ayant une formule de lavage ET l'option phares.
 * Sans formule de lavage sur ce véhicule : plein tarif. Retourne le total remisé (centimes).
 */
export function applyHeadlightDiscount(lines: DiscountableLine[]): number {
  const washByVehicle = new Set(lines.filter((l) => l.isWash).map((l) => vehicleGroupKey(l.uid)))
  let total = 0
  for (const l of lines) {
    if (!washByVehicle.has(vehicleGroupKey(l.uid))) continue
    for (const o of l.options) {
      if (!o.isHeadlight || o.priceCents <= 0) continue
      const cents = Math.min(o.priceCents, headlightDiscountCents(o.priceCents))
      o.priceCents -= cents
      o.optionName = `${o.optionName} (−${HEADLIGHTS_DISCOUNT_PERCENT} % avec une formule)`
      total += cents
    }
  }
  return total
}
