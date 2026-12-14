/** L184 — montants par défaut de Rozan (centimes), source unique. Modifiables par le detailer. */

import { defaultPrices, type PriceLine, type SitePrices } from "@/lib/custom-sites/prices"
import {
  ROZAN_BOOKING,
  ROZAN_SERVICES,
  formatRozanPrice,
  type RozanBookingConfig,
  type RozanPriceItem,
  type RozanServiceSlug,
} from "./content"

const AMOUNTS: Record<string, number> = {
  "rozan:nettoyage-voiture:citadine": 6000,
  "rozan:nettoyage-voiture:berline": 8000,
  "rozan:nettoyage-voiture:suv": 9500,
  "rozan:nettoyage-voiture:utilitaire": 11000,
  "rozan:nettoyage-voiture:interieur": 0,
  "rozan:nettoyage-voiture:exterieur": 3000,
  "rozan:nettoyage-voiture:complet": 5000,
  "rozan:nettoyage-voiture:odeurs": 2000,
  "rozan:nettoyage-voiture:cuir": 2500,
  "rozan:nettoyage-voiture:poils": 1500,
  "rozan:nettoyage-canape:2p": 6000,
  "rozan:nettoyage-canape:3p": 8000,
  "rozan:nettoyage-canape:angle": 11000,
  "rozan:nettoyage-canape:fauteuils": 13000,
  "rozan:nettoyage-canape:taches": 2000,
  "rozan:nettoyage-canape:odeurs": 2000,
  "rozan:nettoyage-canape:protection": 2500,
  "rozan:nettoyage-matelas:1p": 5000,
  "rozan:nettoyage-matelas:2p": 6500,
  "rozan:nettoyage-matelas:queen": 8000,
  "rozan:nettoyage-matelas:acariens": 2000,
  "rozan:nettoyage-matelas:faces": 2500,
  "rozan:nettoyage-tapis-moquette:petit": 4000,
  "rozan:nettoyage-tapis-moquette:moyen": 6000,
  "rozan:nettoyage-tapis-moquette:grand": 9000,
  "rozan:nettoyage-tapis-moquette:taches": 2000,
  "rozan:nettoyage-tapis-moquette:protection": 2500,
}

const priceKey = (slug: RozanServiceSlug, id: string) => `rozan:${slug}:${id}`

export const ROZAN_PRICE_LINES: PriceLine[] = Object.values(ROZAN_BOOKING).flatMap((cfg) => {
  const page = ROZAN_SERVICES.find((s) => s.slug === cfg.slug)?.title ?? cfg.slug
  return [
    ...cfg.variants.map((item) => ({ item, label: item.label })),
    ...(cfg.formulas ?? []).map((item) => ({ item, label: `Formule : ${item.label}` })),
    ...cfg.options.map((item) => ({ item, label: `Option : ${item.label}` })),
  ].map(({ item, label }) => {
    const key = priceKey(cfg.slug, item.id)
    return { key, page, label, def: { priceCents: AMOUNTS[key], priceKind: "exact" as const, note: "" } }
  })
})

export const ROZAN_DEFAULT_PRICES = defaultPrices(ROZAN_PRICE_LINES)

export type RozanPricedItem = RozanPriceItem & {
  /** Centimes. `null` = sur devis. */
  amount: number | null
  /** Montant « à partir de ». */
  from: boolean
  note: string
}

export function getRozanBooking(
  slug: RozanServiceSlug,
  prices: SitePrices = ROZAN_DEFAULT_PRICES,
): RozanBookingConfig<RozanPricedItem> {
  const cfg = ROZAN_BOOKING[slug]
  const priced = (item: RozanPriceItem): RozanPricedItem => {
    const p = prices[priceKey(slug, item.id)]
    return { ...item, amount: p.priceCents, from: p.priceKind === "a_partir_de", note: p.note }
  }
  return { ...cfg, variants: cfg.variants.map(priced), formulas: cfg.formulas?.map(priced), options: cfg.options.map(priced) }
}

/** Étiquette d'un choix du formulaire ; `showBase` = prix de base (sans « + »). */
export function rozanPriceLabel(item: RozanPricedItem, showBase = false): string {
  if (item.amount === null) return "Sur devis"
  if (item.amount === 0 && !item.from) return "Inclus"
  return `${showBase ? "" : "+ "}${item.from ? "à partir de " : ""}${formatRozanPrice(item.amount)}`
}
