/**
 * L184 — prix modifiables des sites sur mesure. Module PUR (client et serveur).
 * Chaque site déclare ses lignes dans `components/custom-sites/<client>/prices.ts` :
 * leur valeur `def` est celle affichée tant que rien n'est enregistré en base.
 */

export type PriceKind = "exact" | "a_partir_de" | "sur_devis"
export const PRICE_KINDS: readonly PriceKind[] = ["exact", "a_partir_de", "sur_devis"]

export type SitePrice = { priceCents: number | null; priceKind: PriceKind; note: string }
/** Indexé par identifiant de ligne (`<client>:<ligne>`). */
export type SitePrices = Record<string, SitePrice>

export type PriceLine = {
  key: string
  /** Groupe affiché dans l'espace du detailer. */
  page: string
  label: string
  def: SitePrice
  /** Ligne qui sert à un calcul (déplacement au kilomètre) : « sur devis » refusé. */
  noQuote?: boolean
  /** Types de prix que le site sait afficher pour cette ligne (tous si absent). */
  kinds?: PriceKind[]
  /** Le site n'affiche aucune note pour cette ligne. */
  noNote?: boolean
  /** Note d'origine recalculée sur les prix (elle peut citer un montant modifiable). */
  original?: (prices: SitePrices) => string
}

/** Note montrée à l'écran : celle enregistrée, ou celle d'origine à jour si elle n'a pas été changée. */
export const shownNote = (line: PriceLine, prices: SitePrices) =>
  line.original && prices[line.key].note === line.def.note ? line.original(prices) : prices[line.key].note

export const MAX_PRICE_CENTS = 10_000_000 // 100 000 €
export const MAX_NOTE = 160

export function defaultPrices(lines: PriceLine[]): SitePrices {
  return Object.fromEntries(lines.map((l) => [l.key, l.def]))
}

export function validatePrice(
  line: PriceLine,
  input: SitePrice,
): { ok: true; value: SitePrice } | { ok: false; error: string } {
  const note = line.noNote ? "" : String(input.note ?? "").trim()
  if (note.length > MAX_NOTE) return { ok: false, error: `La note ne doit pas dépasser ${MAX_NOTE} caractères.` }
  if (!PRICE_KINDS.includes(input.priceKind)) return { ok: false, error: "Choisissez un type de prix." }
  if (line.kinds && !line.kinds.includes(input.priceKind)) return { ok: false, error: "Ce type de prix n'est pas proposé ici." }
  if (input.priceKind === "sur_devis") {
    if (line.noQuote) return { ok: false, error: "Ce prix sert à un calcul : indiquez un montant." }
    return { ok: true, value: { priceCents: null, priceKind: "sur_devis", note } }
  }
  const cents = input.priceCents
  if (cents == null || !Number.isInteger(cents) || cents < 0 || cents > MAX_PRICE_CENTS) {
    return { ok: false, error: "Saisissez un montant entre 0 et 100 000 €." }
  }
  return { ok: true, value: { priceCents: cents, priceKind: input.priceKind, note } }
}

/** Valeurs du code, remplacées par les lignes enregistrées valides. */
export function mergePrices(
  lines: PriceLine[],
  rows: { cle: string; priceCents: number | null; priceKind: string; note: string }[],
): SitePrices {
  const prices = defaultPrices(lines)
  const byKey = new Map(lines.map((l) => [l.key, l]))
  for (const row of rows) {
    const line = byKey.get(row.cle)
    if (!line) continue
    const v = validatePrice(line, { priceCents: row.priceCents, priceKind: row.priceKind as PriceKind, note: row.note })
    if (v.ok) prices[row.cle] = v.value
  }
  return prices
}

/** « 50 » ou « 12,50 » (sans symbole). */
export function amountText(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace(".", ",")
}

export const euros = (cents: number) => `${amountText(cents)} €`

/** « 50 € », « à partir de 150 € » ou « Sur devis ». */
export function priceText(p: SitePrice, format: (cents: number) => string = euros): string {
  if (p.priceKind === "sur_devis" || p.priceCents == null) return "Sur devis"
  return p.priceKind === "a_partir_de" ? `à partir de ${format(p.priceCents)}` : format(p.priceCents)
}

/** Plus petit montant des lignes citées ; `null` si toutes sont sur devis. */
export function minCents(prices: SitePrices, keys: string[]): number | null {
  const amounts = keys.flatMap((k) => prices[k]?.priceCents ?? [])
  return amounts.length ? Math.min(...amounts) : null
}

/** Montant saisi en euros → centimes entiers, `null` si illisible. */
export function parseEuros(input: string): number | null {
  const s = String(input ?? "").replace(/[\s€]/g, "")
  return /^\d{1,7}([.,]\d{1,2})?$/.test(s) ? Math.round(Number(s.replace(",", ".")) * 100) : null
}
