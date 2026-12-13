/**
 * ============================================================================
 *  CONFIGURATEUR SPIRIT ACS — DONNÉES & TARIFS DU PARCOURS 9 ÉTAPES (module PUR)
 * ============================================================================
 *
 *  Ce module alimente le parcours de demande en production (UI reproduite à
 *  l'identique de la maquette validée `app/mockups/spirit-request`). Il ne
 *  contient AUCUNE UI ni logique serveur : uniquement les familles de
 *  prestations, la grille tarifaire NETTOYAGE fournie par Spirit ACS, les
 *  suppléments/options, les fonctions PURES de calcul d'estimation et la
 *  projection de la sélection vers le champ `description` de `custom_requests`.
 *
 *  MOTEUR UNIQUE : le configurateur ne fait qu'ALIMENTER la Server Action
 *  existante `submitCustomRequest`. L'estimation affichée est PARTIELLE et
 *  jamais un devis ferme : Spirit ACS confirme toujours après étude/analyse.
 *
 *  SOURCE DE VÉRITÉ TARIFAIRE :
 *   - NETTOYAGE : grille officielle Spirit ACS (ci-dessous), qui remplace toute
 *     valeur d'exemple. Intérieur + Extérieur = (Int + Ext − 10 €).
 *   - Polissage / Céramique / Phares / Moto : prix réels dérivés de
 *     `seo-content.ts` (« dès » = prix d'entrée, « exact » = ferme,
 *     « quote » = sur devis). Rien n'est inventé.
 * ============================================================================
 */

import { amountText, type SitePrices } from "@/lib/custom-sites/prices"
import {
  SPIRIT_DEFAULT_PRICES,
  spiritAmount,
  spiritAt,
  spiritCents,
  spiritFromLabel,
  spiritGridIds,
  spiritKm,
  spiritMin,
  spiritNote,
  spiritPrice,
} from "../prices"

export const BASE = "/custom-sites/spirit-acs"

export type PriceKind = "from" | "exact" | "quote"

export type Formula = {
  label: string
  priceCents?: number
  kind: PriceKind
  note?: string
  /**
   * Protection céramique CARROSSERIE : ne peut être choisie qu'après un
   * polissage (§4). Les céramiques vitres / pare-brise / jantes en sont
   * exemptes (elles vivent dans les options).
   */
  requiresPolish?: boolean
  /** Explication commerciale « En savoir plus » (accordéon, §5). */
  blurb?: string
}

export type Option = {
  id: string
  label: string
  benefit: string
  /** Libellé affiché (« 30 € », « dès 80 € », « Sur devis »). */
  price: string
  /** Montant pris en compte dans l'estimation (absent → non chiffré). */
  priceCents?: number
  kind?: PriceKind
  /**
   * Option de nettoyage rattachée à un périmètre : n'est proposée que si le
   * client a choisi ce périmètre (ou « Intérieur + Extérieur »). Absente →
   * option toujours proposée (§9).
   */
  scope?: "interieur" | "exterieur"
}

/** Familles particulières nécessitant un rendu/tarif dédié. */
export type FamilyKind = "nettoyage" | "formulas" | "devis" | "textile" | "entretien"

export type Family = {
  key: string
  /** Slug canonique réel transmis au moteur (`custom_requests`). */
  serviceSlug: string
  title: string
  tagline: string
  priceLabel: string
  image: string
  alt: string
  kind: FamilyKind
  included: string[]
  formulaGroups: { title?: string; note?: string; formulas: Formula[] }[]
  caveat?: string
  options: Option[]
  /** Question contextuelle courte (étape « Votre demande »). */
  contextual?: { question: string; choices: string[]; multi?: boolean }
  /**
   * Prestation dont le tarif ne dépend PAS du véhicule → l'étape « Véhicule »
   * est retirée du parcours (parcours court, ex. rénovation de phares) ou
   * inutile (le textile est déjà identifié par les éléments choisis).
   */
  skipVehicle?: boolean
}

/* -------------------------------------------------------------------------- */
/*  GRILLE TARIFAIRE NETTOYAGE (officielle Spirit ACS — en centimes)          */
/* -------------------------------------------------------------------------- */

export type CleaningLevel = "indispensable" | "comme-neuf"
export type CleaningZone = "interieur" | "exterieur" | "les-deux"
/** Clés tarifaires de la grille nettoyage (gabarits officiels Spirit ACS). */
export type CleaningVehicleKey = "citadine" | "berline" | "sportive" | "suv" | "monospace5" | "monospace7"

// Les montants vivent dans `../prices` (modifiables par Spirit ACS). Une
// sportive suit la ligne « Berline / Sportive ».
const gridLine = (grid: string, vk: CleaningVehicleKey) => `${grid}-${vk === "sportive" ? "berline" : vk}`

/** Ligne de prix d'un nettoyage. La formule combinée (§8) est indépendante du niveau. */
function cleaningLine(zone: CleaningZone, level: CleaningLevel, vk: CleaningVehicleKey): string {
  if (zone === "les-deux") return gridLine("combo", vk)
  return gridLine(`${zone === "interieur" ? "int" : "ext"}-${level}`, vk)
}

/** Prix de base nettoyage (centimes) pour un couple zone/niveau/gabarit ; `null` = sur devis. */
export function cleaningBaseCents(
  zone: CleaningZone,
  level: CleaningLevel,
  vk: CleaningVehicleKey,
  prices: SitePrices = SPIRIT_DEFAULT_PRICES,
): number | null {
  return spiritCents(prices, cleaningLine(zone, level, vk))
}

/** Plus petit prix chiffré d'une grille (tous gabarits) ; `null` = tout sur devis. */
export function cleaningFloorCents(
  zone: CleaningZone,
  level: CleaningLevel,
  prices: SitePrices = SPIRIT_DEFAULT_PRICES,
): number | null {
  return spiritMin(prices, spiritGridIds(zone === "les-deux" ? "combo" : `${zone === "interieur" ? "int" : "ext"}-${level}`))
}

/** Plancher « dès » affiché à l'étape Formules (véhicule inconnu), tarifs d'origine. */
export const CLEANING_FLOOR: Record<CleaningLevel, number> = {
  indispensable: cleaningFloorCents("interieur", "indispensable")!,
  "comme-neuf": cleaningFloorCents("interieur", "comme-neuf")!,
}

/** Plancher « dès » de la formule combinée Intérieur + Extérieur, tarifs d'origine. */
export const CLEANING_COMBO_FLOOR = cleaningFloorCents("les-deux", "indispensable")!

/** Tarif de la formule combinée Intérieur + Extérieur complet pour un gabarit. */
export function cleaningComboCents(vk: CleaningVehicleKey, prices: SitePrices = SPIRIT_DEFAULT_PRICES): number | null {
  return spiritCents(prices, gridLine("combo", vk))
}

/**
 * Tarif de l'option « Nettoyage intérieur » (§3) selon le TYPE de véhicule
 * sélectionné : nettoyage intérieur « Indispensable » du gabarit. `null` si le
 * gabarit est hors grille (→ sur devis). Sert au libellé de l'option ET à
 * l'estimation.
 */
export function interiorAddonCentsFor(vehType: string | null, prices: SitePrices = SPIRIT_DEFAULT_PRICES): number | null {
  const vk = cleaningVehicleKey(vehType)
  return vk ? cleaningBaseCents("interieur", "indispensable", vk, prices) : null
}

export const CLEANING_LEVEL_LABEL: Record<CleaningLevel, string> = {
  indispensable: "Indispensable",
  "comme-neuf": "Comme neuf",
}

export const CLEANING_ZONE_LABEL: Record<CleaningZone, string> = {
  interieur: "Intérieur",
  exterieur: "Extérieur",
  "les-deux": "Intérieur + Extérieur",
}

/**
 * Opérations détaillées incluses par périmètre et par niveau (listes fournies
 * par Spirit ACS — aucune invention). Affichées dans les cartes comparatives du
 * parcours nettoyage. La formule combinée « Intérieur + Extérieur » (§8) =
 * Intérieur « Comme neuf » + Extérieur « Indispensable » : elle réutilise donc
 * ces mêmes listes, sans nouveau contenu.
 */
export const CLEANING_DETAILS: Record<"interieur" | "exterieur", Record<CleaningLevel, string[]>> = {
  interieur: {
    indispensable: [
      "Dépoussiérage",
      "Nettoyage des plastiques",
      "Aspiration de l'habitacle et du coffre",
      "Nettoyage du volant",
      "Nettoyage des vitres",
      "Nettoyage des tours de portes",
      "Shampoing des tapis",
    ],
    "comme-neuf": [
      "Tout le contenu de l'Indispensable",
      "Shampoing des sièges cuir / tissus / Alcantara",
      "Rénovateur plastique",
    ],
  },
  exterieur: {
    indispensable: [
      "Jantes en profondeur",
      "Pré-lavage",
      "Lavage",
      "Cire de finition toutes surfaces",
      "Brillant pneus",
    ],
    "comme-neuf": [
      "Jantes en profondeur",
      "Pré-lavage",
      "Décontamination chimique",
      "Lavage",
      "Suppression du goudron",
      "Cire de finition toutes surfaces",
      "Brillant pneus",
      "Rénovation des plastiques",
      "Rénovation des échappements",
    ],
  },
}

/**
 * Projette un type de véhicule (catégories visuelles du parcours) vers une clé
 * de la grille nettoyage. `null` = gabarit hors grille (utilitaire, moto) →
 * la prestation reste « sur devis » (aucun prix inventé).
 * Le monospace utilise le palier « 5 places » comme plancher chiffré ; un
 * 7 places est ajusté par Spirit ACS (l'estimation reste partielle).
 */
/**
 * Ids d'options nettoyage DÉJÀ COUVERTES par la formule sélectionnée : une
 * prestation incluse dans le pack ne doit jamais être reproposée (ni repayée)
 * en option. Le lien est fait par IDENTIFIANT d'option — jamais par comparaison
 * du texte affiché, volontairement fragile (« Rénovation d'échappement »
 * l'option vs « Rénovation des échappements » le pack). Règle métier réelle
 * Spirit ACS : seule la formule Extérieur « Comme neuf » embarque la rénovation
 * des échappements ; la formule combinée fixe l'extérieur à « Indispensable »
 * (§8) et ne la couvre donc pas.
 */
export function includedCleaningOptionIds(
  zone: CleaningZone | null,
  level: CleaningLevel | null,
): string[] {
  // Niveau extérieur réellement appliqué au périmètre choisi.
  const exteriorLevel: CleaningLevel | null =
    zone === "les-deux" ? "indispensable" : zone === "exterieur" ? level : null
  const ids: string[] = []
  if (exteriorLevel === "comme-neuf") ids.push("renovation-echappement")
  return ids
}

export function cleaningVehicleKey(vehType: string | null): CleaningVehicleKey | null {
  switch (vehType) {
    case "Citadine":
      return "citadine"
    case "Berline":
      return "berline"
    case "Sportive":
      return "sportive"
    case "SUV":
      return "suv"
    case "Monospace 5 places":
      return "monospace5"
    case "Monospace 7 places":
      return "monospace7"
    default:
      return null
  }
}

/* -------------------------------------------------------------------------- */
/*  GRILLE ENTRETIEN RÉGULIER (officielle Spirit ACS — en centimes)           */
/* -------------------------------------------------------------------------- */

export type EntretienFrequency = "mensuel" | "bimestriel"

/** Plus petit prix d'une fréquence (tous gabarits) ; `null` = tout sur devis. */
export function entretienFloorCents(freq: EntretienFrequency, prices: SitePrices = SPIRIT_DEFAULT_PRICES): number | null {
  return spiritMin(prices, spiritGridIds(freq))
}

export const ENTRETIEN_FLOOR: Record<EntretienFrequency, number> = {
  mensuel: entretienFloorCents("mensuel")!,
  bimestriel: entretienFloorCents("bimestriel")!,
}

export const ENTRETIEN_FREQUENCY_LABEL: Record<EntretienFrequency, string> = {
  mensuel: "Entretien mensuel",
  bimestriel: "Entretien bimestriel",
}

/** Prix entretien (centimes) pour une fréquence + gabarit, ou `null` hors grille / sur devis. */
export function entretienBaseCents(
  freq: EntretienFrequency,
  vk: CleaningVehicleKey | null,
  prices: SitePrices = SPIRIT_DEFAULT_PRICES,
): number | null {
  return vk ? spiritCents(prices, gridLine(freq, vk)) : null
}

/* -------------------------------------------------------------------------- */
/*  FAMILLES DE PRESTATIONS                                                    */
/* -------------------------------------------------------------------------- */

const kindOf = (prices: SitePrices, id: string): PriceKind => {
  const kind = spiritPrice(prices, id).priceKind
  return kind === "sur_devis" ? "quote" : kind === "a_partir_de" ? "from" : "exact"
}

/** Profils de prestation (niveau 2) chiffrés avec les tarifs donnés. */
export function buildFamilies(prices: SitePrices): Family[] {
  /** Formule chiffrée par une ligne de prix. */
  const f = (id: string, label: string, extra: Partial<Formula> = {}): Formula => {
    const cents = spiritCents(prices, id)
    const note = spiritNote(prices, id, extra.note)
    return { ...extra, label, kind: kindOf(prices, id), ...(cents == null ? {} : { priceCents: cents }), note: note || undefined }
  }
  /** Niveau de polissage : « dès » le plus petit gabarit, détail en note. */
  const polish = (level: 1 | 2 | 3, label: string): Formula => {
    const ids = [`polissage-${level}-citadine`, `polissage-${level}-berline`, `polissage-${level}-suv`]
    const min = spiritMin(prices, ids)
    const [citadine, berline, suv] = ids.map((id) => (spiritCents(prices, id) == null ? "Sur devis" : spiritAmount(prices, id)))
    const amounts = `Citadine ${citadine} · Berline ${berline} · SUV ${suv}`
    return {
      label,
      kind: min == null ? "quote" : "from",
      ...(min == null ? {} : { priceCents: min }),
      note: [amounts, ...ids.map((id) => spiritPrice(prices, id).note).filter(Boolean)].join(" "),
    }
  }
  /** Option chiffrée par une ligne de prix (`prefix` : « + » pour un supplément ferme). */
  const o = (id: string, line: string, label: string, benefit: string, extra: Partial<Option> = {}, prefix = ""): Option => {
    const cents = spiritCents(prices, line)
    const kind = kindOf(prices, line)
    const price = cents == null ? "Sur devis" : kind === "from" ? `dès ${euros(cents)}` : `${prefix}${euros(cents)}`
    return { id, label, benefit, price, ...(cents == null ? {} : { priceCents: cents }), kind, ...extra }
  }
  const km = spiritKm(prices)

  return [
  {
    key: "nettoyage",
    serviceSlug: "nettoyage-automobile",
    title: "Nettoyage intérieur et extérieur",
    tagline: "Habitacle et extérieur nettoyés avec soin",
    priceLabel: spiritFromLabel(prices, spiritGridIds("int-indispensable")),
    image: `${BASE}/nettoyage-interieur-cuir.jpg`,
    alt: "Habitacle cuir nettoyé et soigné par Spirit ACS",
    kind: "nettoyage",
    included: [
      "Habitacle : textiles, plastiques, vitres et finitions",
      "Extérieur : carrosserie, jantes et détails",
      "Deux niveaux : Indispensable ou Comme neuf",
    ],
    formulaGroups: [],
    caveat:
      "Le tarif dépend du type de véhicule et du périmètre choisi ; il est confirmé par Spirit ACS après étude de votre demande.",
    // Options rattachées à un périmètre (§9) : les options « intérieur » ne sont
    // proposées que pour un nettoyage intérieur ou la formule complète ; « très
    // sale » reste pertinent quel que soit le périmètre (aucun `scope`).
    options: [
      o("tres-sale", "tres-sale", "Véhicule très sale / sable / poils", "Nettoyage renforcé", {}, "+"),
      o("hydratation-cuir", "hydratation-cuir", "Hydratation cuir", "Cuir nourri et protégé", { scope: "interieur" }, "+"),
      o("nettoyage-5-sieges", "nettoyage-5-sieges", "Nettoyage 5 sièges", "Sièges détachés en profondeur", { scope: "interieur" }, "+"),
      o("desinfection-vapeur", "desinfection-vapeur", "Désinfection vapeur", "Habitacle assaini", { scope: "interieur" }, "+"),
      o("ceramique-cuir", "ceramique-cuir", "Céramique cuir", "Protection durable du cuir", { scope: "interieur" }),
      // « Moteur & échappement » n'est plus une prestation distincte : ce sont des
      // compléments proposés en option du nettoyage (tarifs réels Spirit ACS).
      o("nettoyage-moteur", "moteur", "Nettoyage moteur", "Compartiment moteur dégraissé et nettoyé"),
      o("renovation-echappement", "option-echappement", "Rénovation d'échappement", "Sorties d'échappement ravivées", { scope: "exterieur" }),
    ],
  },
  {
    key: "polissage-ceramique",
    serviceSlug: "polissage-automobile",
    title: "Polissage & Céramique",
    tagline: "Correction de la carrosserie puis protection durable",
    priceLabel: spiritFromLabel(
      prices,
      [1, 2, 3].flatMap((n) => ["citadine", "berline", "suv"].map((v) => `polissage-${n}-${v}`)),
    ),
    image: `${BASE}/polissage-porsche-911.jpg`,
    alt: "Porsche 911 noire à la carrosserie brillante après polissage par Spirit ACS",
    kind: "formulas",
    included: [
      "Lavage + décontamination",
      "Correction des défauts et gain de brillance",
      "Surface préparée pour une protection durable",
      "Protection céramique adaptée au véhicule",
      "Sealant durée 2 mois offert",
    ],
    formulaGroups: [
      {
        title: "Polissage",
        note: "Citadine · Berline · SUV — le niveau est déterminé après inspection.",
        formulas: [
          polish(1, "Niveau 1 — éclat"),
          polish(2, "Niveau 2 — correction en deux étapes"),
          polish(3, "Niveau 3 — correction en trois étapes"),
        ],
      },
      {
        // §4 : les protections céramiques CARROSSERIE nécessitent un polissage
        // préalable (verrouillé côté UI). Les céramiques vitres / pare-brise /
        // jantes en sont exemptées et vivent dans les options ci-dessous.
        title: "Protection céramique (carrosserie)",
        note: "Nécessite un polissage préalable — sélectionnez d'abord un niveau ci-dessus.",
        formulas: [
          f("cire-1-an", "Cire 1 an", {
            requiresPolish: true,
            blurb:
              "Une cire de protection qui ravive la brillance et fait perler l'eau. Protection d'entrée idéale, d'une durée d'environ 1 an, à renouveler ensuite.",
          }),
          f("ceramique-carpro", "Céramique CarPro 2 ans", {
            requiresPolish: true,
            blurb:
              "Une protection céramique qui facilite l'entretien et préserve l'aspect du vernis, pour une tenue d'environ 2 ans. Bon compromis entre durée et budget.",
          }),
          f("ceramique-gyeon", "Céramique Gyeon 36 mois", {
            requiresPolish: true,
            blurb:
              "Une protection céramique haut de gamme, d'une durée annoncée d'environ 36 mois. Pour ceux qui veulent une protection longue durée et un entretien simplifié.",
          }),
          f("ceramique-gtechniq", "Céramique bicouche Gtechniq 5 ans", {
            requiresPolish: true,
            blurb:
              "Notre protection céramique la plus durable : une pose bicouche Gtechniq garantie environ 5 ans, pour une tranquillité maximale sur la durée.",
          }),
        ],
      },
    ],
    caveat:
      "Une protection céramique carrosserie nécessite un polissage préalable (déterminé par Spirit ACS après examen). Les céramiques surfaces vitrées, pare-brise et jantes peuvent, elles, être ajoutées sans polissage.",
    // §3 : options proposées après le choix d'un niveau de polissage. La
    // « Céramique jantes 1 an » est sur devis ; le « Nettoyage intérieur » est
    // chiffré selon le gabarit sélectionné (cf. computeEstimate).
    options: [
      o("ceramique-vitres", "ceramique-vitres", "Céramique surfaces vitrées (dont pare-brise)", "Vision et entretien facilités par tous temps"),
      o("ceramique-parebrise", "ceramique-parebrise", "Céramique pare-brise", "Pare-brise protégé, meilleure vision sous la pluie"),
      o("renovation-echappements", "option-echappement", "Rénovation des échappements", "Sorties d'échappement ravivées"),
      { id: "nettoyage-interieur", label: "Nettoyage intérieur", benefit: "Habitacle nettoyé — tarif selon le véhicule", price: "Selon véhicule", kind: "from" },
      o("renovation-optiques", "renovation-phares", "Rénovation des optiques de phare", "Optiques plus claires"),
      o("ceramique-jantes-1an", "ceramique-jantes", "Céramique jantes 1 an", "Jantes protégées un an, entretien facilité"),
    ],
  },
  {
    key: "ppf-personnalisation",
    serviceSlug: "protection-ppf",
    title: "PPF & Personnalisation",
    tagline: "Film transparent de protection et personnalisation",
    priceLabel: "Sur devis",
    image: `${BASE}/ppf-porsche-911.jpg`,
    alt: "Avant de Porsche 911 aux surfaces exposées préservées",
    kind: "devis",
    included: [
      "PPF : film transparent sur les zones exposées de la carrosserie",
      "Personnalisation : peinture d'étriers, passages de roues, dépose covering…",
      "Pose et personnalisation définies selon le véhicule",
    ],
    formulaGroups: [],
    caveat:
      `Le PPF est ${spiritCents(prices, "ppf") == null ? "réalisé sur devis" : `proposé ${spiritAt(prices, "ppf")}`}, après analyse des zones à traiter. Sélectionnez ci-dessous les zones PPF et/ou les prestations de personnalisation souhaitées.`,
    options: [
      o("peinture-etriers", "etriers", "Peinture d'étriers", "Étriers repeints, aspect sportif"),
      o("peinture-etriers-sticker", "etriers-sticker", "Peinture d'étriers avec sticker", "Étriers repeints + logo/sticker"),
      o("passages-roues", "passages-roues", "Traitement des passages de roues", "Passages de roues protégés et nets"),
      o("depose-covering", "depose-covering", "Dépose de covering", "Retrait du covering sans abîmer la peinture"),
      o("destickage", "destickage", "Destickage / dépose d'autocollants", "Retrait des autocollants et adhésifs"),
      o("ceramique-jantes", "ceramique-jantes", "Céramique jantes 1 an", "Jantes protégées, entretien facilité"),
      o("ceramique", "option-ceramique", "Protection céramique", "Entretien facilité en complément"),
    ],
    contextual: {
      question: "Zones PPF souhaitées :",
      choices: ["Phares", "Montants de portes", "Vitres", "Bas de coffre", "Pare-pierre latéraux"],
      multi: true,
    },
  },
  {
    key: "renovation-phares",
    serviceSlug: "renovation-phares",
    title: "Rénovation de phares",
    tagline: "Optiques ternies rendues plus claires",
    priceLabel: spiritFromLabel(prices, ["renovation-phares"]),
    image: `${BASE}/renovation-phares-apres.jpg`,
    alt: "Optique de phare rénovée et de nouveau claire par Spirit ACS",
    kind: "formulas",
    included: ["Optiques plus claires", "Aspect de l'avant amélioré", "Intervention adaptée à l'état des phares"],
    formulaGroups: [{ formulas: [f("renovation-phares", "Rénovation de phares")] }],
    caveat: "Le tarif final dépend de l'état initial des optiques, évalué avant l'intervention.",
    // Parcours court (§10) : prix unique quel que soit le modèle → ni étape
    // véhicule ni options superflues. On ne demande que l'essentiel pour
    // transmettre la demande.
    options: [],
    skipVehicle: true,
  },
  {
    key: "moto",
    serviceSlug: "detailing-moto",
    title: "Moto",
    tagline: "Entretien esthétique et protection deux-roues",
    priceLabel: spiritFromLabel(prices, ["moto-nettoyage", "moto-polissage"]),
    image: `${BASE}/detailing-moto-kymco.jpg`,
    alt: "Scooter trois-roues Kymco entretenu par Spirit ACS",
    kind: "formulas",
    included: ["Prestations adaptées aux motos", "Protection et personnalisation selon le véhicule", "Soin défini après analyse"],
    formulaGroups: [
      {
        formulas: [
          f("moto-nettoyage", "Nettoyage moto"),
          f("moto-polissage", "Polissage moto", { note: "Sur devis selon l'état de la carrosserie" }),
          f("moto-ceramique", "Cire / céramique carrosserie (1 à 5 ans)", { note: "Sur devis selon la protection retenue" }),
          f("moto-ceramique-plastique", "Céramique plastique", { note: "Sur devis selon la moto" }),
          f("moto-sellerie", "Protection sellerie", { note: "Sur devis selon la moto" }),
          f("moto-ppf", "PPF moto"),
        ],
      },
    ],
    caveat: "Les prestations moto sont ajustées à la moto et au résultat recherché ; le tarif final est confirmé après analyse.",
    options: [
      o("cire3", "moto-cire-3-mois", "Cire carrosserie (~3 mois)", "Brillance et protection courte"),
      o("cire12", "moto-cire-1-an", "Cire (~1 an)", "Protection prolongée"),
      o("visiere", "moto-visiere", "Céramique visière de casque (~1 an)", "Vision facilitée par tous temps"),
      o("plastique", "moto-plastique", "Rénovation / céramique plastique (~2 ans)", "Plastiques ravivés et protégés"),
    ],
  },
  {
    key: "nettoyage-textile",
    serviceSlug: "nettoyage-textile",
    title: "Nettoyage textile",
    tagline: "Canapés, fauteuils et chaises nettoyés en profondeur",
    priceLabel: spiritFromLabel(prices, ["canape-2", "canape-3", "canape-4", "canape-5", "fauteuil", "cuir"]),
    image: `${BASE}/nettoyage-textile.png`,
    alt: "Canapé et textiles d'ameublement nettoyés en profondeur par Spirit ACS",
    kind: "textile",
    // §16 : la famille « Nettoyage textile » ne concerne QUE les textiles
    // d'ameublement (aucun textile de véhicule ici — le nettoyage intérieur
    // auto reste dans la famille « Nettoyage automobile »).
    included: [
      "Aspiration puis nettoyage en profondeur des textiles",
      "Canapés, fauteuils, chaises et assises",
      "Soin et protection du cuir en complément si besoin",
    ],
    formulaGroups: [
      {
        title: "Élément à nettoyer",
        note: `Déplacement offert à moins de 10 km, puis ${km} au-delà.`,
        formulas: [
          f("canape-2", "Canapé 2 places"),
          f("canape-3", "Canapé 3 places"),
          f("canape-4", "Canapé 4 places ou canapé d'angle"),
          f("canape-5", "Canapé 5 places ou canapé d'angle"),
          f("fauteuil", "Fauteuil"),
          f("chaise", "Chaise"),
          f("chaises-5", "À partir de 5 chaises", {
            note: spiritCents(prices, "chaises-5") == null ? undefined : `${euros(spiritCents(prices, "chaises-5")!)} par chaise`,
          }),
          f("cuir", "Nettoyage cuir"),
        ],
      },
    ],
    caveat:
      `Le tarif dépend des éléments à traiter et de leur état ; il est confirmé par Spirit ACS après étude. Déplacement offert à moins de 10 km, puis ${km}.`,
    options: [o("hydratation-cuir", "textile-hydratation-cuir", "Hydratation du cuir", "Cuir nourri et protégé")],
    // Les éléments choisis identifient déjà ce qui est traité → pas d'étape
    // « type de véhicule » (le textile n'est pas rattaché à un gabarit).
    skipVehicle: true,
  },
  {
    key: "entretien-regulier",
    serviceSlug: "entretien-regulier",
    title: "Entretien régulier",
    tagline: "Véhicule entretenu toute l'année à tarif préférentiel",
    priceLabel: spiritFromLabel(prices, spiritGridIds("mensuel")),
    image: `${BASE}/nettoyage-interieur-cuir.jpg`,
    alt: "Véhicule entretenu régulièrement par Spirit ACS",
    kind: "entretien",
    included: [
      "Entretien récurrent à tarif préférentiel",
      "Fréquence mensuelle ou bimestrielle au choix",
      "Véhicule maintenu propre toute l'année",
    ],
    formulaGroups: [],
    caveat:
      "L'entretien régulier maintient votre véhicule propre toute l'année à un tarif préférentiel. Le tarif dépend de la fréquence et du type de véhicule.",
    options: [],
  },
  {
    key: "moteur-echappement",
    serviceSlug: "nettoyage-moteur",
    title: "Moteur & échappement",
    tagline: "Nettoyage moteur et rénovation d'échappement",
    priceLabel: "Sur devis",
    image: `${BASE}/echappement-titane.jpg`,
    alt: "Sorties d'échappement en titane rénovées par Spirit ACS",
    kind: "devis",
    included: [
      "Nettoyage du compartiment moteur",
      "Rénovation des sorties d'échappement",
      "Intervention adaptée après analyse",
    ],
    formulaGroups: [],
    caveat: "Ces prestations sont réalisées sur devis, après analyse de l'état du véhicule.",
    options: [],
    contextual: {
      question: "Prestation souhaitée :",
      choices: ["Nettoyage moteur", "Rénovation d'échappement"],
      multi: true,
    },
  },
  ]
}

export const FAMILIES: Family[] = buildFamilies(SPIRIT_DEFAULT_PRICES)

export function getFamily(key: string | null): Family | undefined {
  return FAMILIES.find((f) => f.key === key)
}

/** Slug (URL `?prestation=`) → clé de PROFIL de prestation (usage interne). */
export function familyKeyForSlug(slug: string | null | undefined): string | null {
  if (!slug) return null
  // La céramique carrosserie ne se commande jamais seule → ramenée au polissage.
  if (slug === "protection-ceramique") return "polissage-ceramique"
  const match = FAMILIES.find((f) => f.serviceSlug === slug)
  return match?.key ?? null
}

/* -------------------------------------------------------------------------- */
/*  NIVEAU 1 — LES 6 GRANDES FAMILLES DE PRESTATIONS                          */
/* -------------------------------------------------------------------------- */
/*
 *  Le parcours suit une hiérarchie stricte (cf. cahier des charges) :
 *    NIVEAU 1  → choix de l'UNE des 6 familles ci-dessous ;
 *    NIVEAU 2  → choix de la prestation / formule de cette famille ;
 *    NIVEAU 3+ → uniquement les étapes pertinentes pour cette prestation.
 *
 *  Une famille regroupe une ou plusieurs PRESTATIONS (profils `Family`
 *  ci-dessus). La famille « Nettoyage intérieur & extérieur » regroupe ainsi
 *  la prestation ponctuelle, l'entretien régulier et les prestations
 *  complémentaires moteur & échappement — qui ne sont donc PAS des familles.
 */

export type MainFamily = {
  key: string
  title: string
  tagline: string
  priceLabel: string
  image: string
  alt: string
  /** Slug de la page SEO dédiée (« En savoir plus »). */
  seoSlug: string
  /** Clés des profils `Family` (niveau 2) rattachés à cette famille. */
  prestationKeys: string[]
}

function buildMainFamily(
  families: Family[],
  key: string,
  seoSlug: string,
  prestationKeys: string[],
  overrides?: Partial<Pick<MainFamily, "title" | "tagline">>,
): MainFamily {
  const p = families.find((f) => f.key === key)
  if (!p) throw new Error(`MainFamily: profil introuvable « ${key} »`)
  return {
    key,
    title: overrides?.title ?? p.title,
    tagline: overrides?.tagline ?? p.tagline,
    priceLabel: p.priceLabel,
    image: p.image,
    alt: p.alt,
    seoSlug,
    prestationKeys,
  }
}

/** LES 6 FAMILLES — exactement, dans l'ordre affiché. Aucune autre. */
export function buildMainFamilies(prices: SitePrices): MainFamily[] {
  const families = buildFamilies(prices)
  return [
    // « Nettoyage intérieur & extérieur » va directement au parcours nettoyage :
    // le type de véhicule d'abord, puis le choix de la formule. « Entretien
    // régulier » a été retiré du parcours ; « Moteur & échappement » devient une
    // option (cf. profil « nettoyage »). Une seule sous-prestation → aucun écran
    // intermédiaire de choix de prestation.
    buildMainFamily(families, "nettoyage", "nettoyage-automobile", ["nettoyage"], {
      title: "Nettoyage intérieur & extérieur",
      tagline: "Intérieur et extérieur, deux niveaux au choix",
    }),
    buildMainFamily(families, "polissage-ceramique", "polissage-automobile", ["polissage-ceramique"], {
      title: "Polissage & protection céramique",
    }),
    buildMainFamily(families, "ppf-personnalisation", "protection-ppf", ["ppf-personnalisation"], {
      title: "PPF & personnalisation",
    }),
    buildMainFamily(families, "renovation-phares", "renovation-phares", ["renovation-phares"]),
    buildMainFamily(families, "moto", "detailing-moto", ["moto"]),
    buildMainFamily(families, "nettoyage-textile", "nettoyage-textile", ["nettoyage-textile"]),
  ]
}

export const MAIN_FAMILIES: MainFamily[] = buildMainFamilies(SPIRIT_DEFAULT_PRICES)

export function getMainFamily(key: string | null): MainFamily | undefined {
  return MAIN_FAMILIES.find((f) => f.key === key)
}

/**
 * Slug (URL `?prestation=<seoSlug>`) → clé de la GRANDE FAMILLE (niveau 1).
 * Une carte de la homepage ne présélectionne QUE la famille, jamais une
 * prestation interne. Les anciens slugs (entretien, moteur) sont rattachés à
 * la famille « Nettoyage » — le client choisit ensuite la prestation.
 */
export function mainFamilyKeyForSlug(slug: string | null | undefined): string | null {
  if (!slug) return null
  if (slug === "protection-ceramique") return "polissage-ceramique"
  if (slug === "entretien-regulier" || slug === "nettoyage-moteur") return "nettoyage"
  const match = MAIN_FAMILIES.find((f) => f.seoSlug === slug)
  return match?.key ?? null
}

/** Profils (niveau 2) d'une famille, dans l'ordre. */
export function prestationsForFamily(familyKey: string | null): Family[] {
  const mf = getMainFamily(familyKey)
  if (!mf) return []
  return mf.prestationKeys.map((k) => getFamily(k)).filter((p): p is Family => Boolean(p))
}

/**
 * Catégories de véhicule du parcours AUTO (§10) : Citadine, Berline, Sportive,
 * SUV, Monospace 5 places, Monospace 7 places. Ni moto ni scooter (la moto a
 * son propre parcours), ni « Utilitaire / Van » (remplacé par Monospace 7).
 */
export const AUTO_VEHICLE_TYPES = ["Citadine", "Berline", "Sportive", "SUV", "Monospace 5 places", "Monospace 7 places"] as const
/** Parcours Moto (§13) : le type de véhicule ne propose que « Moto ». */
export const MOTO_VEHICLE_TYPES = ["Moto"] as const
/** Liste par défaut (auto) — conservée pour compat d'import. */
export const VEHICLE_TYPES = AUTO_VEHICLE_TYPES

/** Types de véhicule proposés selon la famille (moto → « Moto » uniquement). */
export function vehicleTypesForFamily(familyKey: string | null | undefined): readonly string[] {
  return familyKey === "moto" ? MOTO_VEHICLE_TYPES : AUTO_VEHICLE_TYPES
}

/** Préférences de disponibilité (NON confirmées — Spirit ACS valide ensuite). */
export const AVAILABILITY_CHOICES = ["En semaine", "Week-end", "Matin", "Après-midi", "Flexible"] as const

/* -------------------------------------------------------------------------- */
/*  FORMATAGE & ESTIMATION                                                    */
/* -------------------------------------------------------------------------- */

/** « 90 € » / « 12,50 € ». */
export function euros(cents: number): string {
  return `${amountText(cents)} €`
}

/** « dès 299 € » / « 350 € » / « Sur devis ». */
export function priceText(f: Formula): string {
  if (f.kind === "quote" || f.priceCents == null) return "Sur devis"
  return f.kind === "from" ? `dès ${euros(f.priceCents)}` : euros(f.priceCents)
}

/** Prix affiché d'une formule nettoyage : celui du gabarit, sinon le plancher « dès ». */
export function cleaningPriceLabel(
  zone: CleaningZone,
  level: CleaningLevel,
  vehType: string | null,
  prices: SitePrices = SPIRIT_DEFAULT_PRICES,
): string {
  const vk = cleaningVehicleKey(vehType)
  if (vk) {
    const id = cleaningLine(zone, level, vk)
    return priceText({ label: "", kind: kindOf(prices, id), priceCents: spiritCents(prices, id) ?? undefined })
  }
  const floor = cleaningFloorCents(zone, level, prices)
  return floor == null ? "Sur devis" : `dès ${euros(floor)}`
}

export type EstimateLine = { label: string; value: string }

export type Estimate = {
  lines: EstimateLine[]
  /** Total chiffré (centimes) des composantes fermes + options chiffrées. */
  totalCents: number
  /** Réduction Intérieur + Extérieur appliquée (centimes). */
  discountCents: number
  /**
   * `true` si une partie n'est pas ferme (« dès », « sur devis », gabarit hors
   * grille) : l'affichage indique alors « à partir de » / estimation partielle.
   */
  partial: boolean
  /** `true` si aucune composante n'est chiffrable → « Sur devis ». */
  quoteOnly: boolean
}

export type FlowSelection = {
  family: Family
  vehType: string | null
  /** Formule choisie par index de groupe (polissage/céramique/moto/phares). */
  formulas: Record<number, string>
  inspection: boolean
  /** Nettoyage : niveau + zone. */
  cleaningLevel: CleaningLevel | null
  cleaningZone: CleaningZone | null
  /** Entretien régulier : fréquence choisie. */
  entretienFrequency: EntretienFrequency | null
  /** Nettoyage textile : éléments à traiter (MULTI-sélection, libellés). */
  textileItems: string[]
  /** Ids d'options sélectionnées. */
  options: string[]
  /** Tarifs du site (absent → tarifs d'origine) ; `family` doit en être issue. */
  prices?: SitePrices
}

/**
 * Calcule l'estimation PARTIELLE affichée au client. Ne renvoie jamais un devis
 * ferme : toute composante « dès » / « sur devis » rend l'estimation partielle.
 */
export function computeEstimate(sel: FlowSelection): Estimate {
  const { family } = sel
  const lines: EstimateLine[] = []
  let total = 0
  let discount = 0
  let partial = false
  let priced = false
  const prices = sel.prices ?? SPIRIT_DEFAULT_PRICES
  /** Ajoute une composante lue dans une grille (nettoyage, entretien). */
  const addGrid = (label: string, id: string) => {
    const cents = spiritCents(prices, id)
    const from = spiritPrice(prices, id).priceKind === "a_partir_de"
    if (cents == null) {
      partial = true
      lines.push({ label, value: "Sur devis" })
      return
    }
    total += cents
    priced = true
    if (from) partial = true
    lines.push({ label, value: from ? `dès ${euros(cents)}` : euros(cents) })
  }

  if (family.kind === "nettoyage") {
    const level = sel.cleaningLevel
    const zone = sel.cleaningZone
    const vk = cleaningVehicleKey(sel.vehType)
    // La formule combinée (§8) n'exige pas de niveau ; les périmètres simples oui.
    if (zone && (zone === "les-deux" || level)) {
      if (!vk) {
        // Gabarit hors grille → sur devis (aucun prix inventé).
        partial = true
        const lbl = zone === "les-deux" ? "Intérieur + Extérieur complet" : `${CLEANING_ZONE_LABEL[zone]} · ${CLEANING_LEVEL_LABEL[level!]}`
        lines.push({ label: lbl, value: "Sur devis" })
      } else if (zone === "les-deux") {
        addGrid("Formule Intérieur + Extérieur complet", gridLine("combo", vk))
      } else {
        const side = zone === "interieur" ? "intérieur" : "extérieur"
        addGrid(`Nettoyage ${side} · ${CLEANING_LEVEL_LABEL[level!]}`, cleaningLine(zone, level!, vk))
      }
    }
  } else if (family.kind === "textile") {
    // MULTI-sélection : somme des éléments choisis (§6).
    const flatFormulas = family.formulaGroups.flatMap((g) => g.formulas)
    for (const label of sel.textileItems) {
      const f = flatFormulas.find((x) => x.label === label)
      if (!f) continue
      if (f.kind === "quote" || f.priceCents == null) {
        partial = true
        lines.push({ label: f.label, value: "Sur devis" })
      } else {
        total += f.priceCents
        priced = true
        if (f.kind === "from") partial = true
        lines.push({ label: f.label, value: priceText(f) })
      }
    }
  } else if (family.kind === "formulas") {
    sel.family.formulaGroups.forEach((g, gi) => {
      const label = sel.formulas[gi]
      if (!label) return
      const f = g.formulas.find((x) => x.label === label)
      if (!f) return
      if (f.kind === "quote" || f.priceCents == null) {
        partial = true
        lines.push({ label: f.label, value: "Sur devis" })
      } else {
        total += f.priceCents
        priced = true
        if (f.kind === "from") partial = true
        lines.push({ label: f.label, value: priceText(f) })
      }
    })
    if (sel.inspection) {
      partial = true
      lines.push({ label: "Formule", value: "À déterminer après inspection" })
    }
  } else if (family.kind === "entretien") {
    const freq = sel.entretienFrequency
    if (freq) {
      const vk = cleaningVehicleKey(sel.vehType)
      if (!vk) {
        partial = true
        lines.push({ label: ENTRETIEN_FREQUENCY_LABEL[freq], value: "Sur devis" })
      } else {
        addGrid(ENTRETIEN_FREQUENCY_LABEL[freq], gridLine(freq, vk))
      }
    }
  } else {
    // Famille « sur devis » (PPF & personnalisation, moteur & échappement).
    partial = true
  }

  // Options / suppléments chiffrés.
  for (const id of sel.options) {
    const opt = family.options.find((o) => o.id === id)
    if (!opt) continue
    // Option « Nettoyage intérieur » du polissage (§3) : prix = nettoyage
    // intérieur « Indispensable » du gabarit sélectionné (jamais un prix
    // générique). Hors grille → sur devis.
    if (opt.id === "nettoyage-interieur") {
      const vk = cleaningVehicleKey(sel.vehType)
      if (!vk) {
        partial = true
        lines.push({ label: opt.label, value: "Sur devis" })
      } else {
        addGrid(opt.label, gridLine("int-indispensable", vk))
      }
      continue
    }
    if (opt.priceCents == null || opt.kind === "quote") {
      partial = true
      lines.push({ label: opt.label, value: "Sur devis" })
    } else {
      total += opt.priceCents
      priced = true
      if (opt.kind === "from") partial = true
      lines.push({ label: opt.label, value: opt.price })
    }
  }

  return { lines, totalCents: Math.max(0, total), discountCents: discount, partial, quoteOnly: !priced }
}

/** Libellé de synthèse du total (« 130 € », « À partir de 90 € », « Sur devis »). */
export function estimateHeadline(est: Estimate): string {
  if (est.quoteOnly) return "Sur devis"
  return est.partial ? `À partir de ${euros(est.totalCents)}` : euros(est.totalCents)
}

/* -------------------------------------------------------------------------- */
/*  SÉRIALISATION VERS `description` (approche ZÉRO-MIGRATION)                 */
/* -------------------------------------------------------------------------- */

export type SerializeInput = FlowSelection & {
  description: string
  contextual: string[]
  availability: string[]
  availabilityNote: string
  photoCount: number
}

/**
 * Projette la sélection complète du parcours vers le champ `description` de
 * `custom_requests`. Lisible tel quel dans la fiche admin, sans nouvelle
 * colonne. L'estimation est explicitement notée PARTIELLE.
 */
export function serializeFlow(input: SerializeInput): string {
  const { family } = input
  const lines: string[] = []
  lines.push(`Prestation : ${family.title}`)

  if (family.kind === "nettoyage") {
    if (input.cleaningZone === "les-deux") {
      lines.push("Périmètre : Intérieur + Extérieur complet")
      lines.push("Formule : Intérieur comme neuf + Extérieur indispensable (formule unique)")
    } else {
      if (input.cleaningZone) lines.push(`Périmètre : ${CLEANING_ZONE_LABEL[input.cleaningZone]}`)
      if (input.cleaningLevel) lines.push(`Formule : ${CLEANING_LEVEL_LABEL[input.cleaningLevel]}`)
    }
  } else if (family.kind === "entretien") {
    if (input.entretienFrequency) lines.push(`Fréquence : ${ENTRETIEN_FREQUENCY_LABEL[input.entretienFrequency]}`)
  } else if (family.kind === "textile") {
    const flatFormulas = family.formulaGroups.flatMap((g) => g.formulas)
    for (const label of input.textileItems) {
      const f = flatFormulas.find((x) => x.label === label)
      lines.push(`Élément : ${label}${f ? ` (${priceText(f)})` : ""}`)
    }
  } else if (family.kind === "formulas") {
    if (input.inspection) {
      lines.push("Formule : à déterminer par Spirit ACS après inspection")
    } else {
      family.formulaGroups.forEach((g, gi) => {
        const label = input.formulas[gi]
        if (!label) return
        const f = g.formulas.find((x) => x.label === label)
        lines.push(`${g.title ?? "Formule"} : ${label}${f ? ` (${priceText(f)})` : ""}`)
      })
    }
  }

  if (input.contextual.length) lines.push(`Précisions : ${input.contextual.join(", ")}`)

  const optionLabels = input.options
    .map((id) => family.options.find((o) => o.id === id))
    .filter((o): o is Option => Boolean(o))
    .map((o) => `${o.label} (${o.price})`)
  if (optionLabels.length) lines.push(`Options : ${optionLabels.join(", ")}`)

  const est = computeEstimate(input)
  if (!est.quoteOnly) {
    lines.push(
      `Estimation ${est.partial ? "partielle (à partir de) " : ""}: ${estimateHeadline(est)} — à confirmer par Spirit ACS après étude.`,
    )
    if (est.discountCents > 0) lines.push(`(Réduction Intérieur + Extérieur : −${euros(est.discountCents)})`)
  } else {
    lines.push("Estimation : sur devis (confirmée par Spirit ACS après étude).")
  }

  if (input.availability.length || input.availabilityNote.trim()) {
    const avail = [input.availability.join(", "), input.availabilityNote.trim()].filter(Boolean).join(" — ")
    lines.push(`Disponibilités souhaitées (non confirmées) : ${avail}`)
  }

  if (input.photoCount > 0) lines.push(`Photos jointes : ${input.photoCount}`)

  lines.push("")
  lines.push("Message du client :")
  lines.push(input.description.trim() || "(aucun message ajouté)")
  return lines.join("\n")
}
