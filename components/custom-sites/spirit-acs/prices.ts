/**
 * L184 — SEULE source des montants Spirit ACS (modifiables depuis l'espace du detailer).
 * Les textes, la grille et le configurateur lisent ces lignes. Module PUR.
 */

import { amountText, defaultPrices, euros, minCents, type PriceKind, type PriceLine, type SitePrices } from "@/lib/custom-sites/prices"

const k = (id: string) => `spirit-acs:${id}`

const line = (page: string, id: string, label: string, cents: number | null, kind: PriceKind = "exact"): PriceLine => ({
  key: k(id),
  page,
  label,
  def: { priceCents: cents, priceKind: cents == null ? "sur_devis" : kind, note: "" },
})

export const SPIRIT_VEHICLES = [
  { id: "citadine", label: "Citadine" },
  { id: "berline", label: "Berline / Sportive" },
  { id: "suv", label: "SUV" },
  { id: "monospace5", label: "Monospace" },
  { id: "monospace7", label: "7 places / Pick-up" },
] as const

const grid = (page: string, id: string, label: string, cents: number[]) =>
  SPIRIT_VEHICLES.map((v, i) => line(page, `${id}-${v.id}`, `${label} — ${v.label}`, cents[i]))

const NET = "Nettoyage automobile"
const ENT = "Entretien régulier"
const POL = "Polissage et céramique"
const PPF = "PPF et personnalisation"
const PHA = "Rénovation de phares"
const MOTO = "Moto"
const TEX = "Nettoyage textile"

const LINES: PriceLine[] = [
  ...grid(NET, "int-indispensable", "Intérieur Indispensable", [9000, 10000, 11000, 12000, 13000]),
  ...grid(NET, "int-comme-neuf", "Intérieur Comme neuf", [11000, 12000, 13000, 15000, 16000]),
  ...grid(NET, "ext-indispensable", "Extérieur Indispensable", [6000, 7000, 8000, 8000, 8000]),
  ...grid(NET, "ext-comme-neuf", "Extérieur Comme neuf", [10000, 11000, 12000, 12000, 12000]),
  ...grid(NET, "combo", "Formule complète Intérieur + Extérieur", [16000, 18000, 20000, 22000, 24000]),
  line(NET, "tres-sale", "Option : véhicule très sale", 3000),
  line(NET, "hydratation-cuir", "Option : hydratation cuir", 3000),
  line(NET, "nettoyage-5-sieges", "Option : nettoyage 5 sièges", 5000),
  line(NET, "desinfection-vapeur", "Option : désinfection vapeur", 3000),
  line(NET, "ceramique-cuir", "Option : céramique cuir", 24900),
  line(NET, "moteur", "Nettoyage moteur", null),
  line(NET, "echappement", "Rénovation d'échappement (page prestation)", null),
  line(NET, "option-echappement", "Option : rénovation d'échappement (demande de devis)", 2000, "a_partir_de"),
  ...grid(ENT, "mensuel", "Entretien mensuel", [9000, 10000, 11000, 12000, 13000]),
  ...grid(ENT, "bimestriel", "Entretien bimestriel", [11000, 12000, 13000, 14000, 15000]),
  line(POL, "polissage-1-citadine", "Polissage niveau 1 — Citadine", 29900),
  line(POL, "polissage-1-berline", "Polissage niveau 1 — Berline", 34900),
  line(POL, "polissage-1-suv", "Polissage niveau 1 — SUV", 39900),
  line(POL, "polissage-2-citadine", "Polissage niveau 2 — Citadine", 39900),
  line(POL, "polissage-2-berline", "Polissage niveau 2 — Berline", 44900),
  line(POL, "polissage-2-suv", "Polissage niveau 2 — SUV", 49900),
  line(POL, "polissage-3-citadine", "Polissage niveau 3 — Citadine", 49900),
  line(POL, "polissage-3-berline", "Polissage niveau 3 — Berline", 54900),
  line(POL, "polissage-3-suv", "Polissage niveau 3 — SUV", 59900),
  line(POL, "cire-1-an", "Cire 1 an", 12000),
  line(POL, "ceramique-carpro", "Céramique CarPro 2 ans", 20000),
  line(POL, "ceramique-gyeon", "Céramique Gyeon 36 mois", 30000),
  line(POL, "ceramique-gtechniq", "Céramique bicouche Gtechniq 5 ans", 35000),
  line(POL, "ceramique-vitres", "Céramique surfaces vitrées", 9000),
  line(POL, "ceramique-parebrise", "Céramique pare-brise", 5000),
  line(POL, "ceramique-jantes", "Céramique jantes 1 an", null),
  line(PPF, "etriers", "Peinture d'étriers", 25000),
  line(PPF, "etriers-sticker", "Peinture d'étriers avec sticker", 27000),
  line(PPF, "ppf", "Film de protection PPF", null),
  line(PPF, "passages-roues", "Traitement des passages de roues", null),
  line(PPF, "depose-covering", "Dépose de covering", null),
  line(PPF, "destickage", "Destickage / dépose d'autocollants", null),
  line(PPF, "option-ceramique", "Option : protection céramique", null),
  line(PHA, "renovation-phares", "Rénovation de phares", 8000, "a_partir_de"),
  line(MOTO, "moto-nettoyage", "Nettoyage moto", 5000, "a_partir_de"),
  line(MOTO, "moto-polissage", "Polissage moto", 15000, "a_partir_de"),
  line(MOTO, "moto-ceramique", "Cire / céramique carrosserie moto", 7000, "a_partir_de"),
  line(MOTO, "moto-ceramique-plastique", "Céramique plastique moto", 3000, "a_partir_de"),
  line(MOTO, "moto-sellerie", "Protection sellerie", 4000, "a_partir_de"),
  line(MOTO, "moto-ppf", "PPF moto", null),
  line(MOTO, "moto-cire-3-mois", "Option : cire carrosserie (~3 mois)", 3000),
  line(MOTO, "moto-cire-1-an", "Option : cire (~1 an)", 4500),
  line(MOTO, "moto-plastique", "Option : rénovation / céramique plastique (~2 ans)", 2000),
  line(MOTO, "moto-visiere", "Option : céramique visière de casque (~1 an)", 2000),
  line(TEX, "canape-2", "Canapé 2 places", 8000),
  line(TEX, "canape-3", "Canapé 3 places", 9000),
  line(TEX, "canape-4", "Canapé 4 places ou canapé d'angle", 11000),
  line(TEX, "canape-5", "Canapé 5 places ou canapé d'angle", 12000),
  line(TEX, "fauteuil", "Fauteuil", 5000),
  line(TEX, "chaise", "Chaise", 2000),
  line(TEX, "chaises-5", "À partir de 5 chaises (prix par chaise)", 1500, "a_partir_de"),
  line(TEX, "cuir", "Nettoyage cuir", 5000),
  line(TEX, "textile-hydratation-cuir", "Option : hydratation du cuir", null),
  { ...line("Déplacement", "km", "Déplacement : prix par km au-delà de 10 km", 70), noQuote: true, kinds: ["exact"] },
]

/** Valeurs du code sans les notes (les notes d'origine se calculent à partir d'elles). */
const BASE_PRICES = defaultPrices(LINES)

/** Lignes dont le site n'affiche que le montant. */
const NO_NOTE = new Set([
  ...["int-indispensable", "int-comme-neuf", "ext-indispensable", "ext-comme-neuf", "bimestriel"].flatMap((g) =>
    SPIRIT_VEHICLES.map((v) => `${g}-${v.id}`),
  ),
  "tres-sale",
  "hydratation-cuir",
  "nettoyage-5-sieges",
  "desinfection-vapeur",
  "ceramique-cuir",
  "option-echappement",
  "option-ceramique",
  "ceramique-parebrise",
  "etriers-sticker",
  "moto-cire-3-mois",
  "moto-cire-1-an",
  "moto-plastique",
  "moto-visiere",
  "textile-hydratation-cuir",
  "km",
])

/** Ligne enregistrée (par identifiant court, sans le préfixe `spirit-acs:`). */
export const spiritPrice = (prices: SitePrices, id: string) => prices[k(id)] ?? SPIRIT_DEFAULT_PRICES[k(id)]

export const spiritCents = (prices: SitePrices, id: string) => spiritPrice(prices, id).priceCents

export const spiritMin = (prices: SitePrices, ids: string[]) => minCents(prices, ids.map(k))

export const spiritGridIds = (id: string) => SPIRIT_VEHICLES.map((v) => `${id}-${v.id}`)

/** « dès 90 € » à partir des lignes citées, « Sur devis » si aucune n'a de montant. */
export function spiritFromLabel(prices: SitePrices, ids: string[]): string {
  const min = spiritMin(prices, ids)
  return min == null ? "Sur devis" : `dès ${euros(min)}`
}

/** Montant seul, pour les textes : « 250 € », « à partir de 250 € » (si modifié ainsi) ou « sur devis ». */
export function spiritAmount(prices: SitePrices, id: string): string {
  const p = spiritPrice(prices, id)
  if (p.priceCents == null) return "sur devis"
  const changedToFrom = p.priceKind === "a_partir_de" && BASE_PRICES[k(id)].priceKind !== "a_partir_de"
  return changedToFrom ? `à partir de ${euros(p.priceCents)}` : euros(p.priceCents)
}

/** « à 50 € » ou « sur devis ». */
export function spiritAt(prices: SitePrices, id: string): string {
  const amount = spiritAmount(prices, id)
  return spiritCents(prices, id) == null || amount.startsWith("à partir") ? amount : `à ${amount}`
}

/** Prix au kilomètre : « 0,70 €/km ». */
export const spiritKm = (prices: SitePrices) => `${amountText(spiritCents(prices, "km") ?? 0)} €/km`

/**
 * Note affichée : celle du detailer s'il a changé la note préremplie (vide = aucune), sinon celle
 * d'origine — sauf si la ligne était « sur devis » et a maintenant un montant (elle dirait le contraire).
 */
export function spiritNote(prices: SitePrices, id: string, original?: string): string | undefined {
  const p = spiritPrice(prices, id)
  if (p.note !== SPIRIT_DEFAULT_PRICES[k(id)].note) return p.note || undefined
  return SPIRIT_DEFAULT_PRICES[k(id)].priceKind === "sur_devis" && p.priceKind !== "sur_devis" ? undefined : original
}

/** Notes d'origine du site, préremplies à l'écran et affichées, avec les montants du moment. */
const NOTES: Record<string, (prices: SitePrices) => string> = {
  ...Object.fromEntries(SPIRIT_VEHICLES.map((v) => [`combo-${v.id}`, () => "Intérieur complet et extérieur dans le détail."])),
  moteur: () => "Sur devis, après analyse du compartiment moteur.",
  echappement: () => "Sur devis, selon l'état et le type de véhicule.",
  etriers: (p) => (spiritCents(p, "etriers-sticker") == null ? "" : `${spiritAmount(p, "etriers-sticker")} avec sticker/logo.`),
  "chaises-5": (p) => (spiritCents(p, "chaises-5") == null ? "" : `${spiritAmount(p, "chaises-5")} par chaise.`),
  cuir: (p) => `Hydratation du cuir en complément : ${spiritAmount(p, "textile-hydratation-cuir")}.`,
  "moto-nettoyage": (p) =>
    `Options : cire carrosserie (~3 mois) ${spiritAmount(p, "moto-cire-3-mois")} · cire (~1 an) ${spiritAmount(p, "moto-cire-1-an")} · rénovation plastique / céramique (~2 ans) ${spiritAmount(p, "moto-plastique")} · céramique visière casque (~1 an) ${spiritAmount(p, "moto-visiere")}.`,
  "moto-polissage": () => "Sur devis selon l'état de la carrosserie.",
  "moto-ceramique": () => "Sur devis selon la protection retenue.",
  "moto-ceramique-plastique": () => "Sur devis selon la moto",
  "moto-sellerie": () => "Sur devis selon la moto",
}

/** Note d'origine à jour ; vide si la ligne était « sur devis » et a maintenant un montant. */
export function spiritOriginalNote(prices: SitePrices, id: string): string {
  if (BASE_PRICES[k(id)].priceKind === "sur_devis" && spiritPrice(prices, id).priceKind !== "sur_devis") return ""
  return NOTES[id]?.(prices) ?? ""
}

export const SPIRIT_PRICE_LINES: PriceLine[] = LINES.map((l) => {
  const id = l.key.replace("spirit-acs:", "")
  const note = NOTES[id]?.(BASE_PRICES) ?? ""
  const original = NOTES[id] ? (prices: SitePrices) => spiritOriginalNote(prices, id) : undefined
  return { ...l, noNote: NO_NOTE.has(id), original, def: { ...l.def, note } }
})

export const SPIRIT_DEFAULT_PRICES: SitePrices = defaultPrices(SPIRIT_PRICE_LINES)
