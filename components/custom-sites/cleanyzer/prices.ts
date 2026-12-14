/**
 * L184 — lignes de prix CLEANYZER modifiables. Les montants par défaut sont LUS dans `content.ts`
 * (barème de Tom, seule source) ; `buildClzContent` y applique les prix enregistrés.
 */
import { amountText, defaultPrices, euros, priceText, type PriceLine, type SitePrice, type SitePrices } from "@/lib/custom-sites/prices"
import {
  EXTERIEUR_FORMULAS,
  EXTERIEUR_OPTIONS,
  INTERIEUR_FORMULAS,
  INTERIEUR_OPTIONS,
  TEXTILE_ITEMS,
  TEXTILE_SUPPLEMENTS,
  TRAVEL,
  VEHICLES,
  type Formula,
  type Option,
  type TextileItem,
} from "./content"

const INT = "Nettoyage intérieur"
const EXT = "Lavage extérieur"
const TEXTILE = "Canapé et textile"
const SUPPLEMENT_KEYS = ["cuir", "impermeabilisation"]
const KM_KEY = "cleanyzer:deplacement-km"

const line = (key: string, page: string, label: string, amount: number, note = "", kind: SitePrice["priceKind"] = "exact"): PriceLine => ({
  key,
  page,
  label,
  def: { priceCents: amount * 100, priceKind: kind, note },
})

const amounts = (label: string | undefined) => (label?.match(/\d+/g) ?? []).map(Number)
/** « 30 à 70 € » : deux lignes (minimum et maximum). « … au lieu de … » : prix et prix barré. */
const isRange = (label: string | undefined) => /\d+ à \d+/.test(label ?? "")
const isStruck = (label: string | undefined) => (label ?? "").includes("au lieu de")

const formulaKey = (f: Formula, vehicle: string) => `cleanyzer:${f.kind === "interieur" ? "int" : "ext"}-${f.key}-${vehicle}`

function formulaLines(formulas: Formula[], page: string): PriceLine[] {
  return formulas.flatMap((f) =>
    VEHICLES.flatMap((v) => {
      const price = f.prices[v.key]
      return price == null ? [] : [line(formulaKey(f, v.key), page, `${f.name}, ${v.label}`, price)]
    }),
  )
}

/** Ligne dont le site ne reprend que le montant (maximum d'une fourchette, prix barré). */
const AMOUNT_ONLY: Pick<PriceLine, "kinds" | "noNote"> = { kinds: ["exact"], noNote: true }

function optionLines(options: Option[], page: string): PriceLine[] {
  return options.flatMap((o): PriceLine[] => {
    const key = `cleanyzer:option-${o.key}`
    const [first, second] = amounts(o.priceLabel)
    if (isRange(o.priceLabel)) {
      return [
        { ...line(`${key}-min`, page, `${o.label} (minimum)`, first, o.note), kinds: ["exact", "sur_devis"] },
        { ...line(`${key}-max`, page, `${o.label} (maximum)`, second), ...AMOUNT_ONLY },
      ]
    }
    const main = line(key, page, o.label, o.price!, o.note)
    return isStruck(o.priceLabel) ? [main, { ...line(`${key}-barre`, page, `${o.label} (prix barré)`, second), ...AMOUNT_ONLY }] : [main]
  })
}

export const CLZ_PRICE_LINES: PriceLine[] = [
  ...formulaLines(INTERIEUR_FORMULAS, INT),
  ...optionLines(INTERIEUR_OPTIONS, INT),
  ...formulaLines(EXTERIEUR_FORMULAS, EXT),
  ...optionLines(EXTERIEUR_OPTIONS, EXT),
  ...TEXTILE_ITEMS.flatMap((t) =>
    t.price == null
      ? []
      : [line(`cleanyzer:textile-${t.key}`, TEXTILE, t.label, t.price, t.hint, t.priceLabel.startsWith("à partir") ? "a_partir_de" : "exact")],
  ),
  ...TEXTILE_SUPPLEMENTS.map((s, i) => line(`cleanyzer:supplement-${SUPPLEMENT_KEYS[i]}`, TEXTILE, s.label, amounts(s.priceLabel)[0])),
  { ...line(KM_KEY, "Déplacement", "Kilomètre supplémentaire", TRAVEL.pricePerExtraKm), noQuote: true, kinds: ["exact"] },
]

export const CLZ_DEFAULT_PRICES: SitePrices = defaultPrices(CLZ_PRICE_LINES)

/* Bouts de phrases autour d'un prix saisi (« sur devis », « à partir de »). */

/** Montant en euros (nombre) → « 50 € ». */
export const amount = (n: number) => euros(Math.round(n * 100))
/** « à 65 € », « à partir de 65 € » ou le repli sur devis. */
export const at = (p: SitePrice, quote = "sur devis") =>
  p.priceCents == null ? quote : p.priceKind === "a_partir_de" ? priceText(p) : `à ${priceText(p)}`
export const cost = (p: SitePrice) => (p.priceCents == null ? "est sur devis" : `coûte ${priceText(p)}`)
/** Supplément : « +39 € ». */
export const plus = (p: SitePrice) =>
  p.priceCents == null ? "sur devis" : `${p.priceKind === "a_partir_de" ? "à partir de " : ""}+${euros(p.priceCents)}`

const units = (p: SitePrice) => (p.priceCents == null ? null : p.priceCents / 100)

/** Remplace le premier montant du libellé d'origine (« 5 € / tapis », « +39 € »). */
function relabel(template: string, p: SitePrice): string {
  if (p.priceCents == null) return "Sur devis"
  const s = template.replace(/^à partir de /, "").replace(/\d+/, amountText(p.priceCents))
  return p.priceKind === "a_partir_de" ? `à partir de ${s}` : s
}

export function buildClzContent(prices: SitePrices = CLZ_DEFAULT_PRICES) {
  const get = (key: string): SitePrice => prices[key] ?? CLZ_DEFAULT_PRICES[key]

  const formulas = (list: Formula[]): Formula[] =>
    list.map((f) => {
      const out: Formula = { ...f, prices: { ...f.prices }, labels: {}, notes: {} }
      for (const v of VEHICLES) {
        if (f.prices[v.key] == null) continue // Diamond : sur mesure, aucune ligne
        const p = get(formulaKey(f, v.key))
        out.prices[v.key] = units(p)
        out.labels![v.key] = priceText(p)
        out.notes![v.key] = p.note
      }
      return out
    })

  const options = (list: Option[]): Option[] =>
    list.map((o) => {
      const key = `cleanyzer:option-${o.key}`
      if (isRange(o.priceLabel)) {
        const [min, max] = [get(`${key}-min`), get(`${key}-max`)]
        const priceLabel =
          min.priceCents == null
            ? "Sur devis"
            : max.priceCents == null || max.priceCents <= min.priceCents
              ? `à partir de ${euros(min.priceCents)}`
              : o.priceLabel!.replace(/\d+ à \d+/, `${amountText(min.priceCents)} à ${amountText(max.priceCents)}`)
        return { ...o, priceLabel, note: min.note || undefined }
      }
      const p = get(key)
      let template = o.priceLabel ?? `${o.price} €`
      if (isStruck(o.priceLabel)) {
        const struck = get(`${key}-barre`).priceCents
        // Prix barré masqué s'il n'est pas supérieur au prix : pas de fausse promotion.
        template = struck == null || struck <= (p.priceCents ?? 0) ? `${o.price} €` : template.replace(/\d+(?=\D*$)/, amountText(struck))
      }
      return { ...o, price: units(p), priceLabel: relabel(template, p), note: p.note || undefined }
    })

  const textile: TextileItem[] = TEXTILE_ITEMS.map((t) => {
    if (t.price == null) return t
    const p = get(`cleanyzer:textile-${t.key}`)
    return { ...t, price: units(p), priceLabel: priceText(p), hint: p.note || undefined }
  })

  const supplements = TEXTILE_SUPPLEMENTS.map((s, i) => {
    const p = get(`cleanyzer:supplement-${SUPPLEMENT_KEYS[i]}`)
    return { label: s.label, priceLabel: relabel(s.priceLabel, p), note: p.note }
  })

  return {
    get,
    interieur: formulas(INTERIEUR_FORMULAS),
    exterieur: formulas(EXTERIEUR_FORMULAS),
    interieurOptions: options(INTERIEUR_OPTIONS),
    exterieurOptions: options(EXTERIEUR_OPTIONS),
    textile,
    supplements,
    /** `noQuote` : toujours un montant. */
    km: get(KM_KEY),
  }
}
