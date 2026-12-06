/**
 * L142 — pack métier « detailing » : textes du suivi de consommation, conseils et banque de produits.
 * Ton de collègue, jamais de reproche, aucun emoji. Aucune dilution ni chiffre inventé : la dilution
 * conseillée vient de l'étiquette (saisie par le detailer) ou de `dilution_fabricant` s'il est renseigné.
 * Un autre métier fournit sa propre banque (vide par défaut) et ses propres textes.
 */
import banque from "./banque-produits.json"
import { productKey } from "../../conso"

export type BankEntry = { id: string; nom: string; categorie?: string; conseil_terrain: string; dilution_fabricant: string | null }

export const PRODUCT_BANK: BankEntry[] = banque.produits as BankEntry[]

export const CONSO_TEXTS = {
  cardTitle: "Suivi des produits",
  labelOnPackage: "voir l'étiquette",
  settingLabel: "Suivi des produits",
  settingSentence: "Flow suit votre consommation et vous prévient.",
  formula: "Plusieurs detailers du terrain utilisent",
  advice: {
    dilution: "Vérifiez la dilution sur l'étiquette : un cran de moins peut suffire.",
    sprays: "Essayez d'en mettre un peu moins par zone : le résultat change rarement.",
    foam: "Un pulvérisateur moussant fait mieux adhérer le produit et en demande moins.",
  },
}

/** Conseil concret choisi par type de produit (un seul). */
export function adviceFor(name: string, isConcentrate: boolean): string {
  if (/mousse|foam|pr[ée]lavage|shampo/i.test(name)) return CONSO_TEXTS.advice.foam
  return isConcentrate ? CONSO_TEXTS.advice.dilution : CONSO_TEXTS.advice.sprays
}

/** Entrée de la banque correspondant au produit suivi (nom sans parenthèse contenu dans le nom saisi). */
export function findBankEntry(name: string, bank: BankEntry[] = PRODUCT_BANK): BankEntry | null {
  const key = productKey(name)
  if (!key) return null
  return (
    bank.find((e) => {
      const base = productKey(e.nom.replace(/\(.*?\)/g, ""))
      if (!base || !key.includes(base)) return false
      // Nom générique (= la catégorie, ex. « Prélavage ») : la marque doit aussi y figurer, sinon n'importe quel prélavage correspondrait.
      if (!productKey(e.categorie ?? "").includes(base)) return true
      const brand = /\(([^)]*)\)/.exec(e.nom)?.[1]
      return !!brand && key.includes(productKey(brand))
    }) ?? null
  )
}

/** Dilution à pré-remplir : seulement si le produit est dans la banque ET `dilution_fabricant` est renseigné. */
export function bankDilution(name: string, bank: BankEntry[] = PRODUCT_BANK): { bankId: string; dilution: string } | null {
  const e = findBankEntry(name, bank)
  return e?.dilution_fabricant ? { bankId: e.id, dilution: e.dilution_fabricant } : null
}

const jobsText = (n: number) => `${n} ${n > 1 ? "prestations" : "prestation"}`

export function savingMessage(o: { name: string; gapPct: number; euros: number; advice: string; bank: BankEntry | null }): string {
  const gain = o.euros >= 1 ? ` Vous économiseriez à peu près ${o.euros} € par mois.` : ""
  // Un seul conseil : l'entrée neutre de la banque (si le produit y est) remplace le conseil générique.
  // Jamais de reproche ni de marque citée à qui l'utilise déjà : on ne reprend que les conseils neutres.
  const tip = o.bank?.conseil_terrain
  // Seulement un conseil qui parle de dilution, de dose ou de pulvérisation : sinon il serait hors sujet pour cette alerte.
  const onTopic = !!tip && /dilu|dos[ée]|dosage|quantit|pulv[ée]ris|mousse|surdos/i.test(tip)
  // Pas de reproche déguisé (« mal dilué », « surdoser », « trop… ») : ces conseils-là ne sont jamais repris.
  const neutral = !!tip && !/mal dilu|surdos|\btrop\b|erreur|n'am[ée]liore pas|jamais/i.test(tip)
  const advice = tip && onTopic && neutral && !tip.startsWith("Plusieurs detailers") ?`${CONSO_TEXTS.formula} ce conseil : « ${tip} »` : o.advice
  return `Votre « ${o.name} » part un peu vite : environ ${Math.round(o.gapPct)} % au-dessus de la dose conseillée.${gain} ${advice}`
}

export function stockMessage(o: { name: string; jobs: number; days: number | null }): string {
  const d = o.days
  const approx = !d ? "" : d >= 8 && d <= 12 ? "une dizaine de jours" : d >= 13 && d <= 17 ? "une quinzaine de jours" : `environ ${d} ${d > 1 ? "jours" : "jour"}`
  const when = approx ? `, soit ${approx}` : ""
  return `Il vous reste environ ${jobsText(o.jobs)} avec votre ${o.name.toLowerCase()}${when} : pensez à commander.`
}
