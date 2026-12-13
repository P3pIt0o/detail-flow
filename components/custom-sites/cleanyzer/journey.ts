/**
 * PARCOURS CLEANYZER — source de données unique reliant :
 * zone de la visite (Porsche) ↔ formules ↔ options ↔ séquence du film ↔ page de prestation ↔ action.
 *
 * Origine : maquette `visit3d.js` (Z2S, F2S, CLZ_VISIT_DATA.Z) et `film.js` (STEPS).
 * L55 : tout bouton lié à UNE formule présélectionne la formule (`clzBookingHref`).
 * Tarifs : TOUJOURS `content.ts` ou les prix saisis (`prices.ts`), aucun prix ici. Scopé au tenant CLEANYZER.
 *
 * Film : chaque « séquence » est un clip découpé en bandes d'images, lu au
 * défilement (pas de vidéo à timecodes). La séquence exacte = l'index d'étape.
 */

import type { Formula } from "./content"
import { buildClzContent } from "./prices"
import type { SitePrices } from "@/lib/custom-sites/prices"
import { CLZ_BOOKING_HREF, CLZ_DEMANDE_HREF, CLZ_HOME_HREF, clzBookingHref, clzPath } from "./tokens"

export type ZoneKey = "body" | "optics" | "rims" | "engine" | "entry" | "seats" | "mats" | "vents" | "leather"
export type FormulaRef = "eco_int" | "premium" | "excellence" | "eco_ext" | "exc_ext" | "diamond"
export type FilmStepId = "exterieur" | "jantes" | "optiques" | "habitacle" | "sieges" | "tapis" | "moteur" | "diamond"
export type Side = "int" | "ext" | "both"
export type ClzAction = { label: string; href: string }

const INT_PAGE = clzPath("/prestations/nettoyage-interieur-voiture-annecy")
const EXT_PAGE = clzPath("/prestations/lavage-exterieur-voiture-annecy")
export const CLZ_SERVICE_SLUG = { interieur: "nettoyage-interieur-voiture-annecy", exterieur: "lavage-exterieur-voiture-annecy" } as const

const BOOK: ClzAction = { label: "Réserver", href: CLZ_BOOKING_HREF }
const ASK: ClzAction = { label: "Faire une demande", href: CLZ_DEMANDE_HREF }
/** Réservation avec la formule présélectionnée (BookingV2 `?service=`). */
const bookFormula = (kind: "interieur" | "exterieur", key: string): ClzAction => ({ label: "Réserver", href: clzBookingHref(kind, key) })
export const CLZ_OPTIQUES_PAGE = clzPath("/prestations/renovation-optiques-phares-annecy")

const pick = (list: Formula[], key: string) => {
  const f = list.find((x) => x.key === key)
  if (!f) throw new Error(`[cleanyzer] formule inconnue : ${key}`)
  return f
}

export type JourneyFormula = {
  side: Side
  name: string
  full: string
  formula: Formula
  /** Page de prestation réelle du dépôt. */
  href: string
  action: ClzAction
  note?: string
  film: FilmStepId
}

/** Formules et zones avec les prix saisis (sans argument : barème du code). */
export function buildClzJourney(prices?: SitePrices) {
const content = buildClzContent(prices)
const INTERIEUR_FORMULAS = content.interieur
const EXTERIEUR_FORMULAS = content.exterieur

const formulas: Record<FormulaRef, JourneyFormula> = {
  eco_int: { side: "int", name: "Éco", full: "Nettoyage intérieur Éco", formula: pick(INTERIEUR_FORMULAS, "eco"), href: INT_PAGE, action: bookFormula("interieur", "eco"), note: "Seulement après une première intervention CLEANYZER.", film: "habitacle" },
  premium: { side: "int", name: "Premium", full: "Nettoyage intérieur Premium", formula: pick(INTERIEUR_FORMULAS, "premium"), href: INT_PAGE, action: bookFormula("interieur", "premium"), film: "habitacle" },
  excellence: { side: "int", name: "Excellence", full: "Nettoyage intérieur Excellence", formula: pick(INTERIEUR_FORMULAS, "excellence"), href: INT_PAGE, action: bookFormula("interieur", "excellence"), film: "sieges" },
  eco_ext: { side: "ext", name: "Éco", full: "Lavage extérieur Éco", formula: pick(EXTERIEUR_FORMULAS, "eco"), href: EXT_PAGE, action: bookFormula("exterieur", "eco"), film: "exterieur" },
  exc_ext: { side: "ext", name: "Excellence", full: "Lavage extérieur Excellence", formula: pick(EXTERIEUR_FORMULAS, "excellence"), href: EXT_PAGE, action: bookFormula("exterieur", "excellence"), film: "exterieur" },
  // Pas de page Diamond dans le dépôt : la formule sur mesure passe par la demande.
  diamond: { side: "both", name: "Diamond", full: "Formule Diamond sur mesure", formula: pick(INTERIEUR_FORMULAS, "diamond"), href: CLZ_DEMANDE_HREF, action: ASK, note: "Sur devis : le prix est établi après votre demande.", film: "diamond" },
}

const optPrice = (key: string) => {
  const o = [...content.interieurOptions, ...content.exterieurOptions].find((x) => x.key === key)
  return o ? (o.priceLabel ?? `${o.price} €`) : "Sur demande"
}

/** Ordre des clés = ordre de la visite (L55). */
const zones: Record<ZoneKey, JourneyZone> = {
  body: { name: "Carrosserie", title: "Carrosserie", side: "ext", film: "exterieur", options: [], formulas: { eco_ext: "Lavage complet de la carrosserie, séchage à la main", exc_ext: "+ détails au pinceau et double séchage", diamond: "Sur devis" } },
  optics: {
    name: "Optiques",
    title: "Rénovation des optiques",
    side: "ext",
    film: "optiques",
    description: "Des phares jaunis ou ternis ? Redonnez de la transparence à vos optiques et améliorez l'apparence de votre véhicule.",
    options: [{ label: "Rénovation optiques de phares", price: optPrice("renovation-optiques") }],
    formulas: {},
    link: { label: "Découvrir la rénovation des phares", href: CLZ_OPTIQUES_PAGE },
  },
  rims: { name: "Jantes", title: "Jantes", side: "ext", film: "jantes", options: [], formulas: { exc_ext: "Jantes approfondies", diamond: "Sur devis" } },
  engine: { name: "Moteur", title: "Compartiment moteur", side: "ext", film: "moteur", options: [{ label: "Nettoyage moteur", price: "Sur demande" }], formulas: {} },
  // Textes repris de l'ancienne zone « Volant, commandes & portières » (L55, D2).
  entry: { name: "Portières & seuils", title: "Portières & seuils", side: "int", film: "habitacle", options: [], formulas: { premium: "Portières et seuils", excellence: "+ finition détaillée", diamond: "Sur devis" } },
  seats: { name: "Sièges", title: "Sièges", side: "int", film: "sieges", options: [{ label: "Imperméabilisation sièges", price: optPrice("imper-sieges") }], formulas: { premium: "Aspiration complète", excellence: "Shampoing et traitement des sièges", diamond: "Sur devis" } },
  mats: { name: "Tapis", title: "Tapis & moquettes", side: "int", film: "tapis", options: [{ label: "Shampoing moquettes", price: optPrice("shampoing-moquettes") }, { label: "Imperméabilisation tapis", price: optPrice("imper-tapis") }], formulas: { premium: "Tapis", excellence: "Shampoing et traitement des tapis", diamond: "Sur devis" } },
  vents: { name: "Aérations", title: "Aérations & plastiques", side: "int", film: "habitacle", options: [], formulas: { eco_int: "Dépoussiérage et nettoyage des plastiques", premium: "Plastiques et tableau de bord", excellence: "+ traitement anti-UV des plastiques", diamond: "Sur devis" } },
  leather: { name: "Volant & commandes", title: "Volant & commandes", side: "int", film: "sieges", options: [], formulas: { premium: "Volant et commandes", excellence: "+ finition détaillée", diamond: "Sur devis" } },
}

return { formulas, zones }
}

export type JourneyZone = {
  name: string
  title: string
  side: "int" | "ext"
  /** Ce que chaque formule fait sur cette zone (maquette CLZ_VISIT_DATA.Z). */
  formulas: Partial<Record<FormulaRef, string>>
  options: { label: string; price: string }[]
  /** Séquence du film ; `null` quand aucune séquence ne montre la zone. */
  film: FilmStepId | null
  description?: string
  /** Page de prestation dédiée : remplace l'action par défaut de la zone. */
  link?: ClzAction
}

export const { formulas: JOURNEY_FORMULAS, zones: JOURNEY_ZONES } = buildClzJourney()

/** Ordre des séquences du film (= ordre des étapes dans `prestations-film.tsx`). */
export const FILM_SEQUENCES: { id: FilmStepId; clip: string; strips: number; zone: ZoneKey | null; action: ClzAction }[] = [
  { id: "exterieur", clip: "lavage", strips: 8, zone: "body", action: BOOK },
  { id: "jantes", clip: "jantes", strips: 8, zone: "rims", action: bookFormula("exterieur", "excellence") },
  { id: "optiques", clip: "optiques", strips: 8, zone: "optics", action: { label: "Découvrir la rénovation des phares", href: CLZ_OPTIQUES_PAGE } },
  { id: "habitacle", clip: "habitacle", strips: 6, zone: "vents", action: BOOK },
  { id: "sieges", clip: "sieges911", strips: 6, zone: "seats", action: bookFormula("interieur", "excellence") },
  { id: "tapis", clip: "tapis911", strips: 4, zone: "mats", action: BOOK },
  { id: "moteur", clip: "moteur911", strips: 6, zone: "engine", action: ASK },
  { id: "diamond", clip: "porsche911", strips: 6, zone: null, action: ASK },
]

export const filmIndex = (id: FilmStepId) => FILM_SEQUENCES.findIndex((s) => s.id === id)

/** Formules qui traitent une zone, sans Diamond, la plus complète en dernier. */
export const zoneFormulas = (z: ZoneKey) => Object.keys(JOURNEY_ZONES[z].formulas) as FormulaRef[]

/** Lien de la zone : page dédiée, sinon formule présélectionnée si une seule la traite, sinon réservation (ou demande). */
export function zoneAction(z: ZoneKey): ClzAction {
  const link = JOURNEY_ZONES[z].link
  if (link) return link
  const bookable = zoneFormulas(z).filter((k) => k !== "diamond")
  if (bookable.length === 1) return JOURNEY_FORMULAS[bookable[0]].action
  return bookable.length ? BOOK : ASK
}

export const ZONE_KEYS = Object.keys(JOURNEY_ZONES) as ZoneKey[]

/** Zones montrées sur une page de prestation automobile. */
export const zonesForSide = (side: "int" | "ext") => ZONE_KEYS.filter((k) => JOURNEY_ZONES[k].side === side)

/* ---------- Liens profonds (page de prestation → accueil) ---------- */
export const CLZ_FILM_ANCHOR = "prestations-video"
export const CLZ_VISIT_ANCHOR = "visite-3d"

export function filmDeepLink(step: FilmStepId, fromSlug?: string) {
  return `${CLZ_HOME_HREF}#video=${step}${fromSlug ? `&from=${fromSlug}` : ""}`
}
export function visitDeepLink(zone: ZoneKey, fromSlug?: string) {
  return `${CLZ_HOME_HREF}#zone=${zone}${fromSlug ? `&from=${fromSlug}` : ""}`
}
