/**
 * ============================================================================
 *  CONTENU ÉDITORIAL SEO — SPÉCIFIQUE À SPIRIT ACS (isolé, remplaçable)
 * ============================================================================
 *
 *  Ce fichier centralise TOUT le contenu rédactionnel SEO propre à Spirit ACS :
 *  métadonnées des pages, présentation locale, prestations, étapes, zone
 *  d'intervention, FAQ et pages de prestations dédiées.
 *
 *  POURQUOI EN CODE ET NON EN BASE ?
 *  L'architecture actuelle ne permet pas de stocker ce contenu éditorial dans
 *  Neon sans migration. Conformément à la consigne, ce contenu est donc défini
 *  ici, CLAIREMENT ISOLÉ et strictement limité au tenant « spirit-acs », afin
 *  d'être facilement remplacé plus tard par du contenu administrable (une
 *  future table éditoriale) SANS toucher au reste du code.
 *
 *  RÈGLES DE RÉDACTION (impératives) :
 *   - Aucune donnée inventée : ni années d'expérience, ni certification, ni
 *     partenariat, ni marque de produit, ni garantie, ni tarif, ni délai, ni
 *     ville non confirmée.
 *   - Français correct, naturel et utile. Pas de bourrage de mots-clés.
 *   - Les FAQ restent prudentes : lorsqu'une réponse dépend de l'état du
 *     véhicule, on renvoie vers une analyse / un devis.
 * ============================================================================
 */

import { euros, type SitePrices } from "@/lib/custom-sites/prices"
import {
  SPIRIT_DEFAULT_PRICES,
  SPIRIT_VEHICLES,
  spiritAmount,
  spiritAt,
  spiritCents,
  spiritGridIds,
  spiritKm,
  spiritMin,
  spiritNote,
  spiritPrice,
} from "./prices"

/** Slug du tenant concerné — ce contenu ne doit servir QUE pour lui. */
export const SPIRIT_TENANT_SLUG = "spirit-acs"

/** Ville confirmée (présente dans l'identité du site). Aucune autre inventée. */
export const SPIRIT_CITY = "Lagny-sur-Marne"

/**
 * Coordonnées professionnelles VÉRIFIÉES de Spirit ACS (repli SEO isolé).
 * Utilisées uniquement lorsque les données Neon du tenant sont incomplètes,
 * pour le JSON-LD et l'affichage des coordonnées. Aucune écriture en base,
 * aucune donnée inventée (adresse, téléphone et région réels et publics).
 */
export const SPIRIT_BUSINESS = {
  name: "Spirit Auto Clean Service",
  alternateName: "Spirit ACS",
  phone: "+33699901303",
  streetAddress: "53 Rue Pierre Semard",
  postalCode: "77400",
  addressLocality: "Lagny-sur-Marne",
  addressRegion: "Île-de-France",
  addressCountry: "FR",
} as const

/* -------------------------------------------------------------------------- */
/*  MÉTADONNÉES DES PAGES PRINCIPALES                                         */
/* -------------------------------------------------------------------------- */

export type PageMeta = { title: string; description: string }

export const SPIRIT_PAGE_META = {
  home: {
    title: "Detailing automobile à Lagny-sur-Marne | Spirit ACS",
    description:
      "Spirit ACS, detailing automobile à Lagny-sur-Marne : nettoyage, polissage, protection céramique, PPF et prestations moto. Demandez votre devis dès maintenant.",
  },
  avis: {
    title: "Avis clients Spirit ACS | Detailing à Lagny-sur-Marne",
    description:
      "Découvrez les avis Google des clients de Spirit ACS pour ses prestations de nettoyage, polissage et detailing automobile à Lagny-sur-Marne en Seine-et-Marne.",
  },
  contact: {
    title: "Contact et devis | Spirit ACS Lagny-sur-Marne",
    description:
      "Contactez Spirit ACS à Lagny-sur-Marne pour une demande de devis : nettoyage automobile, polissage, protection céramique, PPF et prestations moto.",
  },
} satisfies Record<string, PageMeta>

/* -------------------------------------------------------------------------- */
/*  HERO (accueil)                                                            */
/* -------------------------------------------------------------------------- */

/** H1 précis pour le référencement local (accroche visuelle conservée à part). */
export const SPIRIT_HERO_H1 = "Detailing automobile à Lagny-sur-Marne"
/** Accroche visuelle secondaire (surtitre élégant conservé). */
export const SPIRIT_HERO_KICKER = "Prenez soin de votre véhicule"
/** Sous-titre — retours à la ligne conservés (une phrase par ligne côté rendu). */
export const SPIRIT_HERO_SUBTITLE =
  "Nettoyage, polissage, protection céramique : un detailing réalisé avec exigence. Demandez votre devis personnalisé en quelques instants."

/* -------------------------------------------------------------------------- */
/*  PRÉSENTATION LOCALE (« Qui sommes-nous ? »)                               */
/* -------------------------------------------------------------------------- */

export const SPIRIT_ABOUT_PARAGRAPHS = [
  "Spirit ACS accompagne les particuliers et les professionnels pour l'entretien esthétique, la rénovation et la protection de leurs véhicules à Lagny-sur-Marne. Chaque prestation est adaptée à l'état du véhicule et au résultat recherché, du nettoyage intérieur et extérieur au polissage, à la protection céramique, au PPF et aux prestations pour motos.",
  "Les prestations peuvent être réalisées à l'atelier ou à domicile selon la nature de la demande. Avant chaque intervention, Spirit ACS étudie le véhicule et propose une solution adaptée.",
] as const

/* -------------------------------------------------------------------------- */
/*  ÉTAPES (« Comment se déroule une prestation ? »)                          */
/* -------------------------------------------------------------------------- */

export type ProcessStep = { title: string; description: string }

export const SPIRIT_PROCESS_STEPS: ProcessStep[] = [
  { title: "Choisissez votre prestation", description: "Sélectionnez le service adapté à votre véhicule." },
  {
    title: "Précisez votre demande",
    description: "Indiquez votre véhicule, vos besoins et les informations utiles.",
  },
  {
    title: "Choisissez vos disponibilités",
    description: "Indiquez les créneaux qui vous conviennent.",
  },
  {
    title: "Validation par Spirit ACS",
    description: "Spirit ACS valide votre demande et vous confirme le rendez-vous.",
  },
]

/* -------------------------------------------------------------------------- */
/*  ZONE D'INTERVENTION                                                       */
/* -------------------------------------------------------------------------- */

export const SPIRIT_ZONE_TEXT =
  "Spirit ACS est basé à Lagny-sur-Marne et se déplace à domicile pour les prestations compatibles, à Lagny-sur-Marne et dans les communes voisines du secteur de Marne-la-Vallée."

/** Précision déplacement pour le nettoyage textile (règle confirmée par Spirit ACS). */
export const spiritZoneTextileNote = (prices: SitePrices) =>
  `Pour le nettoyage textile, le déplacement est offert à moins de 10 km, puis facturé ${spiritKm(prices)} au-delà.`
export const SPIRIT_ZONE_TEXTILE_NOTE = spiritZoneTextileNote(SPIRIT_DEFAULT_PRICES)

/* -------------------------------------------------------------------------- */
/*  RÉSEAUX SOCIAUX OFFICIELS                                                  */
/* -------------------------------------------------------------------------- */

/** Profils sociaux officiels de Spirit ACS (URL Facebook fournie par Corentin le 03/12/2026). */
export const SPIRIT_SOCIALS: { instagram: string | null; tiktok: string | null; facebook: string | null } = {
  instagram: "https://www.instagram.com/spiritacs?stkn=eDZkZ3BmMjhocTRh",
  tiktok: "https://tiktok.com/@spiritacs",
  facebook: "https://www.facebook.com/share/19A8aeRPXs/",
}

/** Horaires officiels (Corentin, 03/12/2026). Forme de `PublicHours` (0 = dimanche), affichage lundi → dimanche. */
export const SPIRIT_OPENING_HOURS = [
  { day: 1, label: "Lundi", open: true, from: "09:00", to: "18:00" },
  { day: 2, label: "Mardi", open: true, from: "09:00", to: "18:00" },
  { day: 3, label: "Mercredi", open: true, from: "09:00", to: "18:00" },
  { day: 4, label: "Jeudi", open: true, from: "09:00", to: "18:00" },
  { day: 5, label: "Vendredi", open: true, from: "09:00", to: "18:00" },
  { day: 6, label: "Samedi", open: true, from: "10:00", to: "17:00" },
  { day: 0, label: "Dimanche", open: false, from: null, to: null },
]

export const SPIRIT_OPENING_NOTE = "Sur rendez-vous"

/**
 * Communes où Spirit ACS intervient RÉELLEMENT (liste confirmée par Corentin le
 * 26/11/2026, orthographe officielle). SOURCE UNIQUE : section « Zone
 * d'intervention » de l'accueil, page /zone-intervention et `areaServed` du
 * JSON-LD. « Marne-la-Vallée » n'est pas une commune : elle n'apparaît que dans
 * les textes (« secteur de Marne-la-Vallée »), jamais ici.
 */
export const SPIRIT_CITIES = [
  "Lagny-sur-Marne",
  "Chelles",
  "Jossigny",
  "Serris",
  "Crécy-la-Chapelle",
  "Jablines",
  "Collégien",
  "Villevaudé",
  "Pomponne",
  "Saint-Thibault-des-Vignes",
  "Gouvernes",
  "Conches-sur-Gondoire",
  "Montévrain",
  "Bussy-Saint-Georges",
] as const

export type SpiritCity = (typeof SPIRIT_CITIES)[number]

/* -------------------------------------------------------------------------- */
/*  PAGES ZONE D'INTERVENTION ET VILLES (L85)                                 */
/* -------------------------------------------------------------------------- */

/** Chemin de la page « Zone d'intervention ». */
export const SPIRIT_ZONE_PATH = "/zone-intervention"
/** Segment d'URL de la page zone (route `[localSlug]`). */
export const SPIRIT_ZONE_SLUG = "zone-intervention"

export const SPIRIT_ZONE_PAGE = {
  metaTitle: "Zone d'intervention autour de Lagny-sur-Marne | Spirit ACS",
  metaDescription:
    `Découvrez les ${SPIRIT_CITIES.length} communes desservies par Spirit ACS autour de Lagny-sur-Marne, dans le secteur de Marne-la-Vallée, avec les prestations et tarifs de départ.`,
  h1: "Zone d'intervention de Spirit ACS",
  intro:
    "Basé à Lagny-sur-Marne, Spirit ACS se déplace à domicile ou sur votre lieu de travail, pour les prestations compatibles, dans le secteur de Marne-la-Vallée.",
} as const

/**
 * Page dédiée à une commune. Aucune information locale inventée : le texte se
 * différencie seulement par la formulation et les communes voisines (prises
 * dans `SPIRIT_CITIES`, sans distance ni temps de trajet).
 */
export type SpiritCityPage = {
  /** Segment d'URL sous /detailing (ex. « chelles »). */
  slug: string
  city: SpiritCity
  metaTitle: string
  metaDescription: string
  h1: string
  intro: string
  /** Communes proches desservies (toutes dans `SPIRIT_CITIES`, jamais la ville elle-même). */
  nearby: SpiritCity[]
}

/** Les 5 plus grandes communes uniquement (Lagny-sur-Marne = l'accueil, pas de doublon). */
export const SPIRIT_CITY_PAGES: SpiritCityPage[] = [
  {
    slug: "chelles",
    city: "Chelles",
    metaTitle: "Detailing à Chelles à domicile | Spirit ACS",
    metaDescription:
      "Detailing à Chelles par Spirit ACS : nettoyage intérieur et extérieur, polissage, protection céramique et PPF, à domicile ou au travail selon la prestation.",
    h1: "Detailing à Chelles à domicile",
    intro:
      "Vous habitez ou travaillez à Chelles ? Spirit ACS vient à vous pour les prestations compatibles : votre véhicule est pris en charge à domicile ou sur votre lieu de travail, selon la demande.",
    nearby: ["Villevaudé", "Pomponne", "Lagny-sur-Marne"],
  },
  {
    slug: "bussy-saint-georges",
    city: "Bussy-Saint-Georges",
    metaTitle: "Detailing à Bussy-Saint-Georges à domicile | Spirit ACS",
    metaDescription:
      "Spirit ACS intervient à Bussy-Saint-Georges pour le detailing de votre véhicule : nettoyage, polissage, céramique et rénovation de phares. Demandez un devis.",
    h1: "Detailing à Bussy-Saint-Georges à domicile",
    intro:
      "À Bussy-Saint-Georges, confiez l'entretien esthétique de votre véhicule à Spirit ACS : pour les prestations compatibles, l'intervention se fait chez vous ou à votre travail.",
    nearby: ["Collégien", "Jossigny", "Conches-sur-Gondoire", "Gouvernes"],
  },
  {
    slug: "serris",
    city: "Serris",
    metaTitle: "Detailing à Serris à domicile | Spirit ACS",
    metaDescription:
      "Nettoyage auto, polissage et protection de carrosserie à Serris : Spirit ACS étudie votre demande et se déplace chez vous lorsque la prestation le permet.",
    h1: "Detailing à Serris à domicile",
    intro:
      "Nettoyage, polissage ou protection de carrosserie : à Serris, Spirit ACS étudie votre demande puis propose une intervention à domicile ou au travail lorsque la prestation s'y prête.",
    nearby: ["Montévrain", "Jossigny", "Bussy-Saint-Georges"],
  },
  {
    slug: "montevrain",
    city: "Montévrain",
    metaTitle: "Detailing à Montévrain à domicile | Spirit ACS",
    metaDescription:
      "Detailing automobile à Montévrain avec Spirit ACS, basé à Lagny-sur-Marne : nettoyage, polissage, protection céramique et prestations moto sur demande.",
    h1: "Detailing à Montévrain à domicile",
    intro:
      "Basé à Lagny-sur-Marne, Spirit ACS intervient aussi à Montévrain. Décrivez votre véhicule et le résultat attendu : la solution adaptée vous est proposée, sur place lorsque c'est possible.",
    nearby: ["Serris", "Lagny-sur-Marne", "Jossigny", "Conches-sur-Gondoire"],
  },
  {
    slug: "saint-thibault-des-vignes",
    city: "Saint-Thibault-des-Vignes",
    // Sans « à domicile » : avec, le titre dépasserait 60 caractères (D4).
    metaTitle: "Detailing à Saint-Thibault-des-Vignes | Spirit ACS",
    metaDescription:
      "Spirit ACS, detailing à Saint-Thibault-des-Vignes : nettoyage, polissage, céramique, PPF et nettoyage textile, avec déplacement possible selon la prestation.",
    h1: "Detailing à Saint-Thibault-des-Vignes à domicile",
    intro:
      "Vous cherchez un spécialiste du detailing à Saint-Thibault-des-Vignes ? Spirit ACS nettoie, rénove et protège votre véhicule, avec un déplacement possible selon la prestation.",
    nearby: ["Lagny-sur-Marne", "Pomponne", "Gouvernes", "Collégien"],
  },
]

/** Chemin d'une page ville. */
export function spiritCityPath(slug: string): string {
  return `/detailing/${slug}`
}

/** Retrouve une page ville par son slug (undefined pour toute autre commune, dont Lagny). */
export function getSpiritCityPage(slug: string): SpiritCityPage | undefined {
  return SPIRIT_CITY_PAGES.find((p) => p.slug === slug)
}

/** Page ville d'une commune, si elle en a une. */
export function spiritCityPageFor(city: string): SpiritCityPage | undefined {
  return SPIRIT_CITY_PAGES.find((p) => p.city === city)
}

/* -------------------------------------------------------------------------- */
/*  FAQ (accueil) — le contenu du JSON-LD FAQPage doit être IDENTIQUE          */
/* -------------------------------------------------------------------------- */

export type FaqItem = { question: string; answer: string }

export const buildSpiritFaq = (prices: SitePrices): FaqItem[] => [
  {
    question: "Quelle différence entre le detailing et un lavage automobile classique ?",
    answer:
      "Le detailing va au-delà du lavage : il s'agit d'un entretien approfondi et méthodique des surfaces intérieures et extérieures, pouvant inclure la correction et la protection de la carrosserie. Un lavage classique se limite au nettoyage de surface.",
  },
  {
    question: "Combien de temps dure une prestation ?",
    answer:
      "La durée dépend de la prestation choisie et de l'état du véhicule. Après analyse de votre demande, Spirit ACS vous indique le déroulement adapté à votre véhicule.",
  },
  {
    question: "Comment obtenir un devis ?",
    answer:
      "Décrivez votre véhicule et la prestation souhaitée via le formulaire de demande de devis. Spirit ACS étudie votre besoin et vous propose une solution adaptée.",
  },
  {
    question: "Le polissage peut-il retirer toutes les rayures ?",
    answer:
      "Le polissage permet de corriger de nombreux défauts légers et d'améliorer la brillance. Les rayures profondes ne peuvent pas toujours être totalement supprimées : une analyse du véhicule est nécessaire pour évaluer le résultat possible.",
  },
  {
    question: "À quoi sert une protection céramique ?",
    answer:
      "Une protection céramique forme une couche protectrice sur la carrosserie afin de faciliter l'entretien du véhicule et de préserver son aspect. Le choix de la protection est adapté au véhicule et à l'usage.",
  },
  {
    question: "Quelle différence entre une protection céramique et un film PPF ?",
    answer:
      "La protection céramique est un traitement appliqué sur la carrosserie pour en faciliter l'entretien. Le film PPF est un film transparent posé sur les surfaces afin de limiter les impacts sur les zones exposées. Les deux approches répondent à des besoins différents et peuvent être conseillées après analyse.",
  },
  {
    question: "Spirit ACS travaille-t-il sur les motos ?",
    answer:
      "Oui, Spirit ACS propose des prestations esthétiques adaptées aux motos, définies selon le véhicule et le résultat recherché.",
  },
  {
    question: "Les prestations peuvent-elles être réalisées à domicile ?",
    answer:
      "Selon la nature de la prestation, l'intervention peut être réalisée à l'atelier ou à domicile. La solution adaptée est proposée après étude de votre demande.",
  },
  {
    question: "Peut-on préparer un véhicule avant sa vente ?",
    answer:
      "Oui, une remise en état esthétique peut être réalisée pour préparer un véhicule avant sa vente. La prestation est adaptée à l'état du véhicule après analyse.",
  },
  {
    question: "Proposez-vous des prestations pour les véhicules professionnels ?",
    answer:
      "Oui, Spirit ACS accompagne aussi bien les particuliers que les professionnels. La prestation est définie selon le véhicule et le besoin.",
  },
  {
    question: "Spirit ACS nettoie-t-il aussi les canapés et textiles ?",
    answer:
      `Oui. Spirit ACS propose un nettoyage textile d'ameublement en profondeur : canapés, fauteuils, chaises et assises, ainsi que le soin du cuir. Le déplacement est offert à moins de 10 km de Lagny-sur-Marne, puis ${spiritKm(prices)} au-delà.`,
  },
  {
    question: "Proposez-vous un entretien régulier du véhicule ?",
    answer:
      "Oui, avec des formules d'entretien mensuel ou bimestriel à tarif préférentiel pour garder votre véhicule propre toute l'année. Le tarif dépend du type de véhicule et de la fréquence choisie.",
  },
]
export const SPIRIT_FAQ: FaqItem[] = buildSpiritFaq(SPIRIT_DEFAULT_PRICES)

/* -------------------------------------------------------------------------- */
/*  PRESTATIONS — cartes accueil + pages dédiées                              */
/* -------------------------------------------------------------------------- */

/**
 * Nature d'un tarif affiché sur une page prestation.
 *   - `exact` → prix ferme confirmé (ex. formule Gtechniq bicouche 5 ans).
 *   - `from`  → « dès X » (point d'entrée, le total dépend du véhicule).
 *   - `quote` → sur devis (aucun montant : PPF et prestations analysées au cas
 *               par cas). JAMAIS de faux total lorsqu'une partie est sur devis.
 */
export type PriceKind = "exact" | "from" | "quote"

/**
 * Formule tarifaire RÉELLEMENT confirmée par Spirit ACS. Aucun prix n'est
 * inventé : `priceCents` n'est renseigné que pour un montant validé.
 */
export type ServiceFormula = {
  label: string
  /** Montant en CENTIMES (absent si `priceKind === "quote"`). */
  priceCents?: number
  priceKind: PriceKind
  /** Précision courte et factuelle (optionnelle). */
  note?: string
  /** Unité du montant (« par mois », « par chaise »), affichée avec le prix « dès ». */
  priceUnit?: string
  /** Condition affichée après le nom de la formule dans la liste des prix « dès ». */
  startingCondition?: string
}

/** Modes de conversion connus (cf. lib/public-site/types.ts). Copié localement
 *  en union de chaînes pour éviter tout couplage du contenu à la couche
 *  publique ; les valeurs sont strictement identiques. */
export type SpiritConversionMode = "quote_request" | "booking" | "booking_deposit" | "booking_full"

export type ServiceContent = {
  /** Segment d'URL sous /prestations (ex. « nettoyage-automobile »). */
  slug: string
  /** Nom court affiché sur la carte d'accueil. */
  cardTitle: string
  /**
   * Accroche TRÈS courte affichée sous le titre de la carte d'accueil (grille
   * « Nos prestations »). Distincte de `cardTitle`/`cardText` : c'est le libellé
   * commercial bref de la vitrine. Source éditoriale unique (consommée via le
   * `PublicSiteCatalog`, plus aucune liste en dur dans le composant).
   */
  cardTagline: string
  /** Texte court sous la carte d'accueil. */
  cardText: string
  /** Image illustrative réelle du dépôt (ou null → pas d'image). */
  image: string | null
  /** Texte alternatif descriptif de l'image (jamais bourré de mots-clés). */
  imageAlt: string | null

  /* --- Contenu de la page dédiée --- */
  /** Titre de la balise <title> (unique). */
  metaTitle: string
  /** Meta description (unique). */
  metaDescription: string
  /** H1 unique de la page. */
  h1: string
  /** Libellé court du fil d'Ariane. */
  breadcrumbLabel: string
  /** Introduction utile (1-2 paragraphes). */
  intro: string[]
  /** Bénéfices de la prestation. */
  benefits: string[]
  /** Déroulement général (étapes). */
  steps: string[]
  /** Véhicules concernés. */
  vehicles: string[]
  /** FAQ spécifique à la prestation. */
  faq: FaqItem[]

  /* --- Tarifs (jamais inventés) --- */
  /**
   * Nature globale de la tarification. Par défaut « quote » (sur devis) :
   * conforme au modèle Spirit ACS (analyse → proposition). Ne passe à
   * `exact`/`from` que si des `formules` confirmées existent.
   */
  priceKind: PriceKind
  /** Formules tarifaires confirmées (sinon la page affiche « Sur devis »). */
  formules?: ServiceFormula[]
  /**
   * Précision courte affichée sous la grille tarifaire (ex. « Le niveau exact
   * est déterminé après examen du véhicule »). Jamais un total inventé.
   */
  priceCaveat?: string

  /* --- Conversion & CTA (préparation Phase 5) --- */
  /**
   * Mode de conversion PAR PAGE. Spirit n'utilise aujourd'hui que
   * `quote_request` ; ce champ permet d'en changer une seule sans toucher au
   * provider (cf. cahier des charges §19). Optionnel → défaut `quote_request`.
   */
  conversionMode?: SpiritConversionMode
  /** Libellé du CTA contextualisé (repli : « Demander un devis »). */
  ctaLabel?: string
  /** Titre de l'encart CTA de bas de page (repli : « Un projet pour votre véhicule ? »). */
  ctaHeading?: string
  /** Texte de l'encart CTA (repli : « Décrivez votre véhicule et la prestation souhaitée. »). */
  ctaText?: string

  /* --- Maillage interne --- */
  /**
   * Prestations complémentaires (slugs) mises en avant en bas de page. Repli :
   * les 3 premières autres prestations. Améliore la pertinence du maillage et
   * évite l'effet « pages clones ».
   */
  related?: string[]
}

/** Formule affichée à partir d'une ligne de prix (« sur devis » → `quote`, sans montant). */
function serviceFormula(
  prices: SitePrices,
  id: string,
  label: string,
  extra: Pick<ServiceFormula, "note" | "priceUnit" | "startingCondition"> = {},
): ServiceFormula {
  const p = spiritPrice(prices, id)
  const note = spiritNote(prices, id, extra.note)
  return {
    label,
    priceKind: p.priceKind === "sur_devis" ? "quote" : p.priceKind === "a_partir_de" ? "from" : "exact",
    ...(p.priceCents == null ? {} : { priceCents: p.priceCents }),
    ...(note ? { note } : {}),
    ...(extra.priceUnit ? { priceUnit: extra.priceUnit } : {}),
    ...(extra.startingCondition ? { startingCondition: extra.startingCondition } : {}),
  }
}

/** Niveau de polissage : « dès » le plus petit gabarit, détail par gabarit en note. */
function polishFormula(prices: SitePrices, level: 1 | 2 | 3, label: string, suffix = ""): ServiceFormula {
  const ids = [`polissage-${level}-citadine`, `polissage-${level}-berline`, `polissage-${level}-suv`]
  const min = spiritMin(prices, ids)
  const [citadine, berline, suv] = ids.map((id) => spiritAmount(prices, id))
  const custom = ids.map((id) => spiritPrice(prices, id).note).filter(Boolean)
  return {
    label,
    priceKind: min == null ? "quote" : "from",
    ...(min == null ? {} : { priceCents: min }),
    note: [`Citadine ${citadine} · Berline ${berline} · SUV ${suv}.${suffix}`, ...custom].join(" "),
  }
}

/**
 * Les 6 prestations demandées. Les 4 premières correspondent aux cartes
 * visuelles de l'accueil ; « renovation-phares » complète l'ensemble des pages
 * SEO dédiées demandées.
 */
export function buildSpiritServices(prices: SitePrices): ServiceContent[] {
  const sf = (id: string, label: string, extra?: Parameters<typeof serviceFormula>[3]) => serviceFormula(prices, id, label, extra)
  const comboIds = spiritGridIds("combo")
  const comboMin = spiritMin(prices, comboIds)
  const comboEnds = [comboIds[0], comboIds[comboIds.length - 1]]
  /** Un montant seul, qui peut suivre « de » ou « à ». */
  const plain = (id: string) => /^\d/.test(spiritAmount(prices, id))
  const firm = comboIds.every((id) => spiritCents(prices, id) != null && spiritPrice(prices, id).priceKind === "exact")
  const comboRange = comboEnds.every(plain)
    ?`de ${spiritAmount(prices, comboEnds[0])} pour une citadine à ${spiritAmount(prices, comboEnds[1])} pour une familiale 7 places ou un pick-up`
    : comboMin == null
      ? "sur devis"
      : `à partir de ${euros(comboMin)}`
  const monthly = spiritCents(prices, "mensuel-citadine")
  const citadineMonthly =
    monthly == null ? "sur devis pour une citadine" : `à partir de ${euros(monthly)} par mois pour une citadine`

  const extrasOnQuote = ["moteur", "echappement"].every((id) => spiritCents(prices, id) == null)
  const extras = `Le nettoyage moteur est ${spiritAt(prices, "moteur")} et la rénovation d'échappement ${spiritAt(prices, "echappement")}.`
  const customIds = ["ppf", "passages-roues", "depose-covering", "destickage"]
  const customQuoted = customIds.filter((id) => spiritCents(prices, id) == null).length
  const otherCustom =
    customQuoted === 0
      ? ""
      : ` ${customQuoted === customIds.length ? "Les" : "Certaines"} autres prestations de personnalisation sont établies sur devis.`
  const [sofa2, sofa5] = [spiritAmount(prices, "canape-2"), spiritAmount(prices, "canape-5")]
  const sofas =
    plain("canape-2") && plain("canape-5")
      ? `va de ${sofa2} (2 places) à ${sofa5} (5 places ou canapé d'angle)`
      : `dépend de sa taille : ${sofa2} (2 places), ${sofa5} (5 places ou canapé d'angle)`

  return [
  {
    slug: "nettoyage-automobile",
    cardTitle: "Nettoyage intérieur & extérieur",
    cardTagline: "Nettoyage, entretien régulier, moteur & échappement.",
    cardText:
      "Nettoyage soigné de l'habitacle et de l'extérieur, formules d'entretien régulier, nettoyage moteur et rénovation d'échappement : surfaces, textiles, plastiques, vitres, carrosserie, jantes et finitions.",
    image: "/custom-sites/spirit-acs/nettoyage-interieur-cuir.jpg",
    imageAlt: "Habitacle cuir nettoyé et soigné par Spirit ACS",
    metaTitle: "Nettoyage auto à Lagny-sur-Marne | Spirit ACS",
    metaDescription:
      "Nettoyage automobile intérieur et extérieur, entretien régulier, nettoyage moteur et rénovation d'échappement par Spirit ACS à Lagny-sur-Marne.",
    h1: "Nettoyage automobile intérieur et extérieur",
    breadcrumbLabel: "Nettoyage automobile",
    intro: [
      "Le nettoyage automobile de Spirit ACS traite l'habitacle et l'extérieur du véhicule de façon méthodique. L'objectif est de retrouver des surfaces propres et soignées, en adaptant le soin à l'état du véhicule.",
      "Cette famille regroupe trois besoins complémentaires : le nettoyage ponctuel intérieur et extérieur, l'entretien régulier (mensuel ou bimestriel) à tarif préférentiel, et les prestations complémentaires de nettoyage moteur et de rénovation d'échappement.",
      "Chaque étape est ajustée après observation du véhicule, qu'il s'agisse d'un entretien récurrent ou d'un nettoyage plus approfondi.",
    ],
    benefits: [
      "Habitacle assaini : textiles, plastiques, vitres et finitions.",
      "Extérieur nettoyé : carrosserie, jantes et détails.",
      "Entretien régulier mensuel ou bimestriel à tarif préférentiel.",
      "Prestations complémentaires : nettoyage moteur et rénovation d'échappement.",
      "Rendu soigné adapté à l'état du véhicule.",
    ],
    steps: [
      "Observation du véhicule et des zones à traiter.",
      "Nettoyage intérieur : surfaces, textiles et plastiques.",
      "Nettoyage extérieur : carrosserie, vitres et jantes.",
      "Contrôle des finitions avant restitution.",
    ],
    vehicles: ["Citadines et berlines", "SUV et monospaces", "Véhicules professionnels"],
    priceKind: "from",
    // Grille FUSIONNÉE (ex-pages « entretien régulier » et « moteur & échappement »
    // fusionnées ici lors du regroupement en 6 familles). Les tarifs d'entretien
    // récurrent sont distincts des prestations ponctuelles : les notes précisent
    // mensuel/bimestriel pour ne jamais mélanger les prix (§7 du cahier des charges).
    formules: [
      // 01/12/2026 — demande de Spirit ACS : formule complète « Intérieur comme neuf + Extérieur indispensable » (intérieur complet et
      // extérieur dans le détail), tarifs par type de véhicule, affichés en tête des formules et tarifs.
      ...SPIRIT_VEHICLES.map((v) =>
        sf(
          `combo-${v.id}`,
          `Formule Intérieur comme neuf + Extérieur indispensable — ${v.id === "monospace7" ? "Familiale 7 places et pick-up" : v.label}`,
          { note: "Intérieur complet et extérieur dans le détail." },
        ),
      ),
      ...SPIRIT_VEHICLES.map((v) =>
        ({
          ...sf(`mensuel-${v.id}`, `Entretien régulier — ${v.label}`, {
            priceUnit: "par mois",
            startingCondition: comboMin == null ? ", mensuel" : `, mensuel ; formule complète dès ${euros(comboMin)}`,
          }),
          // La note du detailer s'ajoute après les montants : le bimestriel reste affiché.
          note: [
            `Mensuel ${spiritAmount(prices, `mensuel-${v.id}`)} · Bimestriel ${spiritAmount(prices, `bimestriel-${v.id}`)}.`,
            spiritPrice(prices, `mensuel-${v.id}`).note,
          ]
            .filter(Boolean)
            .join(" "),
        }),
      ),
      sf("moteur", "Nettoyage moteur", { note: "Sur devis, après analyse du compartiment moteur." }),
      sf("echappement", "Rénovation d'échappement", { note: "Sur devis, selon l'état et le type de véhicule." }),
    ],
    priceCaveat:
      `La formule complète Intérieur comme neuf + Extérieur indispensable a un tarif ${firm ? "ferme " : ""}selon le type de véhicule (${comboRange}). Les tarifs d'entretien mensuels et bimestriels sont distincts et dépendent du type de véhicule. ${extrasOnQuote ? "Le nettoyage moteur et la rénovation d'échappement sont réalisés sur devis après analyse." : extras}`,
    ctaLabel: "Réserver cette prestation",
    related: ["polissage-automobile", "protection-ceramique", "renovation-phares"],
    faq: [
      {
        question: "Le nettoyage inclut-il l'intérieur et l'extérieur ?",
        answer:
          "Le nettoyage peut couvrir l'habitacle comme l'extérieur. Le périmètre exact est défini avec vous selon votre besoin et l'état du véhicule.",
      },
      {
        question: "Combien de temps prévoir ?",
        answer:
          "La durée dépend de l'état du véhicule et du périmètre choisi. Elle vous est précisée après étude de votre demande.",
      },
      {
        question: "Comment fonctionne l'entretien régulier ?",
        answer:
          `Spirit ACS entretient votre véhicule à fréquence mensuelle ou bimestrielle, à un tarif préférentiel (${citadineMonthly}). Les tarifs mensuels et bimestriels sont distincts et dépendent du type de véhicule.`,
      },
      {
        question: "Quelle différence entre entretien mensuel et bimestriel ?",
        answer:
          `L'entretien mensuel intervient chaque mois, l'entretien bimestriel tous les deux mois. Les tarifs sont distincts : par exemple ${spiritAmount(prices, "mensuel-citadine")} (mensuel) ou ${spiritAmount(prices, "bimestriel-citadine")} (bimestriel) pour une citadine.`,
      },
      {
        question: "Proposez-vous le nettoyage moteur et la rénovation d'échappement ?",
        answer:
          `Oui. Le nettoyage du compartiment moteur est réalisé avec précaution, en protégeant les éléments sensibles, et les sorties d'échappement peuvent être rénovées. ${extrasOnQuote ? "Ces prestations complémentaires sont établies sur devis après analyse du véhicule." : extras}`,
      },
    ],
  },
  {
    slug: "polissage-automobile",
    cardTitle: "Polissage & protection céramique",
    cardTagline: "Correction des défauts, restauration de la brillance et protection durable.",
    cardText:
      "Correction des défauts légers de la carrosserie, amélioration de la brillance et application d'une protection adaptée pour faciliter l'entretien du véhicule.",
    image: "/custom-sites/spirit-acs/polissage-porsche-911.jpg",
    imageAlt: "Porsche 911 noire à la carrosserie brillante après polissage par Spirit ACS",
    metaTitle: "Polissage carrosserie à Lagny-sur-Marne | Spirit ACS",
    metaDescription:
      "Polissage de carrosserie par Spirit ACS à Lagny-sur-Marne : correction des défauts légers, gain de brillance et protection adaptée pour un entretien facilité.",
    h1: "Polissage de carrosserie",
    breadcrumbLabel: "Polissage automobile",
    intro: [
      "Le polissage vise à corriger les défauts légers de la carrosserie et à raviver la brillance. Il prépare également la surface à l'application d'une protection adaptée.",
      "L'intensité de la correction est déterminée après analyse de la peinture et de son état.",
    ],
    benefits: [
      "Réduction des défauts légers et des micro-rayures.",
      "Gain de brillance et d'uniformité.",
      "Surface préparée pour une protection durable.",
    ],
    steps: [
      "Analyse de la peinture et des défauts.",
      "Préparation et décontamination de la carrosserie.",
      "Polissage adapté au niveau de correction possible.",
      "Application éventuelle d'une protection.",
    ],
    vehicles: ["Véhicules du quotidien", "Véhicules de collection ou soignés", "Véhicules avant revente"],
    priceKind: "from",
    formules: [
      polishFormula(prices, 1, "Polissage niveau 1 — éclat", " Inclut notamment un sealant (~2 mois) offert."),
      polishFormula(prices, 2, "Polissage niveau 2 — correction en deux étapes"),
      polishFormula(prices, 3, "Polissage niveau 3 — correction en trois étapes"),
    ],
    priceCaveat:
      "Le niveau de polissage adapté à votre véhicule est déterminé par Spirit ACS après examen de la carrosserie.",
    ctaLabel: "Réserver cette prestation",
    related: ["protection-ceramique", "nettoyage-automobile", "protection-ppf"],
    faq: [
      {
        question: "Le polissage retire-t-il toutes les rayures ?",
        answer:
          "Il corrige de nombreux défauts légers, mais les rayures profondes ne peuvent pas toujours être totalement effacées. Une analyse préalable permet d'évaluer le résultat possible.",
      },
      {
        question: "Comment est déterminé le niveau de correction ?",
        answer:
          "Le niveau de correction n'est pas décidé à l'avance : Spirit ACS examine l'état réel de la carrosserie afin d'adapter le polissage au résultat possible sans sur-solliciter le vernis.",
      },
    ],
  },
  {
    slug: "protection-ceramique",
    cardTitle: "Protection céramique",
    cardTagline: "Protection durable et entretien facilité",
    cardText:
      "Application d'une protection adaptée à la carrosserie pour faciliter l'entretien du véhicule et préserver son aspect au fil du temps.",
    image: "/custom-sites/spirit-acs/ceramique-bmw-m4.jpg",
    imageAlt: "BMW M4 verte à la carrosserie protégée et brillante par Spirit ACS",
    metaTitle: "Protection céramique à Lagny-sur-Marne | Spirit ACS",
    metaDescription:
      "Protection céramique par Spirit ACS à Lagny-sur-Marne : une protection adaptée à la carrosserie pour faciliter l'entretien et préserver l'aspect du véhicule.",
    h1: "Protection céramique",
    breadcrumbLabel: "Protection céramique",
    intro: [
      "La protection céramique forme une couche protectrice sur la carrosserie afin de faciliter l'entretien du véhicule et de préserver son aspect.",
      "Le choix et la mise en œuvre de la protection sont adaptés au véhicule et à son usage, après préparation de la surface.",
    ],
    benefits: [
      "Entretien du véhicule facilité au quotidien.",
      "Aspect de la carrosserie préservé.",
      "Surface protégée après préparation soignée.",
    ],
    steps: [
      "Analyse de la carrosserie.",
      "Préparation et correction éventuelle de la surface.",
      "Application de la protection adaptée.",
      "Contrôle final du rendu.",
    ],
    vehicles: ["Véhicules récents", "Véhicules soignés", "Véhicules après polissage"],
    priceKind: "from",
    formules: [
      sf("cire-1-an", "Cire 1 an"),
      sf("ceramique-carpro", "Céramique CarPro 2 ans"),
      sf("ceramique-gyeon", "Céramique Gyeon 36 mois"),
      sf("ceramique-gtechniq", "Céramique bicouche Gtechniq 5 ans"),
      sf("ceramique-vitres", "Céramique surfaces vitrées"),
      sf("ceramique-jantes", "Céramique jantes 1 an"),
    ],
    priceCaveat:
      "La protection la mieux adaptée dépend de l'état de la carrosserie et de l'usage du véhicule ; elle est confirmée après analyse.",
    ctaLabel: "Réserver cette prestation",
    related: ["polissage-automobile", "protection-ppf", "nettoyage-automobile"],
    faq: [
      {
        question: "La protection céramique dure-t-elle dans le temps ?",
        answer:
          "Sa tenue dépend du produit adapté au véhicule, de l'usage et de l'entretien. Ces éléments sont précisés lors de l'étude de votre demande.",
      },
    ],
  },
  {
    slug: "protection-ppf",
    cardTitle: "PPF & personnalisation",
    cardTagline: "Protection de carrosserie et personnalisation sur mesure.",
    cardText:
      "Pose d'un film de protection transparent sur les zones sensibles du véhicule afin de limiter les impacts et préserver les surfaces exposées.",
    image: "/custom-sites/spirit-acs/ppf-porsche-911.jpg",
    imageAlt: "Avant de Porsche 911 aux surfaces exposées préservées",
    metaTitle: "Protection PPF à Lagny-sur-Marne | Spirit ACS",
    metaDescription:
      "Pose de film de protection PPF par Spirit ACS à Lagny-sur-Marne : protection transparente des zones sensibles contre les impacts. Demandez un devis.",
    h1: "PPF et personnalisation",
    breadcrumbLabel: "PPF & personnalisation",
    intro: [
      "Le film de protection PPF est un film transparent posé sur les zones sensibles du véhicule pour limiter les impacts et préserver les surfaces exposées. Spirit ACS propose le PPF sur les zones suivantes : phares, montants de portes, vitres, bas de coffre et pare-pierre latéraux.",
      "La personnalisation regroupe la peinture d'étriers, le traitement des passages de roues, la dépose de covering, le destickage et la dépose d'autocollants, ainsi que la céramique jantes 1 an. Les zones et prestations sont définies selon le véhicule et l'usage, après analyse.",
    ],
    benefits: [
      "PPF transparent sur les zones exposées (phares, montants de portes, vitres, bas de coffre, pare-pierre latéraux).",
      "Personnalisation : peinture d'étriers, passages de roues, céramique jantes 1 an.",
      "Retrait maîtrisé : dépose de covering, destickage et dépose d'autocollants.",
    ],
    steps: [
      "Analyse du véhicule et des zones à traiter.",
      "Préparation des surfaces.",
      "Pose du film PPF ou réalisation de la personnalisation.",
      "Contrôle final.",
    ],
    vehicles: ["Véhicules neufs ou récents", "Zones exposées (avant, arêtes, seuils)", "Véhicules soignés"],
    priceKind: "from",
    formules: [
      sf("etriers", "Peinture d'étriers", {
        note: spiritCents(prices, "etriers-sticker") == null ? undefined : `${spiritAmount(prices, "etriers-sticker")} avec sticker/logo.`,
      }),
      sf("ppf", "PPF (phares, montants de portes, vitres, bas de coffre, pare-pierre latéraux)"),
      sf("passages-roues", "Traitement des passages de roues"),
      sf("depose-covering", "Dépose de covering"),
      sf("destickage", "Destickage / dépose d'autocollants"),
      sf("ceramique-jantes", "Céramique jantes 1 an"),
    ],
    priceCaveat:
      spiritCents(prices, "ppf") == null
        ? "Le PPF et la plupart des prestations de personnalisation sont établis sur devis, selon les zones à traiter et l'état du véhicule."
        : "Le tarif des prestations de protection et de personnalisation dépend des zones à traiter et de l'état du véhicule.",
    ctaLabel: "Réserver cette prestation",
    related: ["protection-ceramique", "polissage-automobile", "nettoyage-automobile"],
    faq: [
      {
        question: "Quelles zones peuvent recevoir du PPF chez Spirit ACS ?",
        answer:
          "Spirit ACS pose le PPF sur les phares, les montants de portes, les vitres, le bas de coffre et les pare-pierre latéraux. Le périmètre exact est défini avec vous selon les zones à protéger.",
      },
      {
        question: "Peut-on enlever un covering sans endommager la peinture ?",
        answer:
          `La dépose de covering est réalisée avec méthode pour préserver la peinture d'origine. ${
            spiritCents(prices, "depose-covering") == null
              ? "L'intervention est établie sur devis après analyse de l'état du covering et du support."
              : `L'intervention est proposée ${spiritAt(prices, "depose-covering")}, après vérification de l'état du covering et du support.`
          }`,
      },
      {
        question: "Combien coûte la peinture des étriers ?",
        answer:
          `La peinture d'étriers est proposée ${spiritAt(prices, "etriers")}, ou ${spiritAmount(prices, "etriers-sticker")} avec un sticker/logo.${otherCustom}`,
      },
    ],
  },
  {
    slug: "renovation-phares",
    cardTitle: "Rénovation de phares",
    cardTagline: "Restauration de la clarté des optiques",
    cardText:
      "Rénovation des optiques ternies pour améliorer leur clarté et l'aspect général de l'avant du véhicule.",
    image: "/custom-sites/spirit-acs/renovation-phares-apres.jpg",
    imageAlt: "Optique de phare rénovée et de nouveau claire par Spirit ACS",
    metaTitle: "Rénovation de phares à Lagny-sur-Marne | Spirit ACS",
    metaDescription:
      "Rénovation d'optiques ternies par Spirit ACS à Lagny-sur-Marne : amélioration de la clarté des phares et de l'aspect général de l'avant du véhicule.",
    h1: "Rénovation d'optiques de phares",
    breadcrumbLabel: "Rénovation de phares",
    intro: [
      "Avec le temps, les optiques de phares peuvent se ternir. La rénovation vise à améliorer leur clarté et l'aspect général de l'avant du véhicule.",
      "L'intervention est adaptée à l'état des optiques, évalué au préalable.",
    ],
    benefits: [
      "Optiques plus claires.",
      "Aspect de l'avant du véhicule amélioré.",
      "Intervention adaptée à l'état des phares.",
    ],
    steps: [
      "Évaluation de l'état des optiques.",
      "Préparation des surfaces.",
      "Rénovation des optiques.",
      "Contrôle du rendu.",
    ],
    vehicles: ["Véhicules aux optiques ternies", "Véhicules avant revente", "Véhicules du quotidien"],
    priceKind: "from",
    formules: [sf("renovation-phares", "Rénovation de phares")],
    priceCaveat:
      "Le tarif final dépend de l'état initial des optiques, évalué avant l'intervention.",
    ctaLabel: "Réserver cette prestation",
    related: ["polissage-automobile", "nettoyage-automobile", "protection-ceramique"],
    faq: [
      {
        question: "La rénovation des phares est-elle définitive ?",
        answer:
          "Le résultat dépend de l'état initial des optiques et de leur exposition. Une évaluation préalable permet d'estimer le résultat possible.",
      },
    ],
  },
  {
    slug: "detailing-moto",
    cardTitle: "Moto",
    cardTagline: "Entretien esthétique et personnalisation deux-roues",
    cardText:
      "Prestations esthétiques adaptées aux motos et interventions de personnalisation selon le véhicule et le résultat recherché.",
    image: "/custom-sites/spirit-acs/detailing-moto-kymco.jpg",
    imageAlt: "Scooter trois-roues Kymco entretenu par Spirit ACS",
    metaTitle: "Detailing moto à Lagny-sur-Marne | Spirit ACS",
    metaDescription:
      "Detailing moto par Spirit ACS à Lagny-sur-Marne : prestations esthétiques adaptées aux motos et personnalisation selon le véhicule et le résultat recherché.",
    h1: "Detailing et personnalisation moto",
    breadcrumbLabel: "Detailing moto",
    intro: [
      "Spirit ACS propose des prestations esthétiques adaptées aux motos, du nettoyage soigné aux interventions de personnalisation.",
      "Chaque intervention est définie selon la moto et le résultat recherché, après analyse.",
    ],
    benefits: [
      "Prestations adaptées aux motos.",
      "Personnalisation selon le véhicule.",
      "Soin défini après analyse.",
    ],
    steps: [
      "Observation de la moto et du besoin.",
      "Proposition adaptée.",
      "Réalisation de la prestation.",
      "Contrôle final.",
    ],
    vehicles: ["Motos routières", "Motos soignées ou de collection", "Deux-roues avant revente"],
    priceKind: "from",
    formules: [
      sf("moto-nettoyage", "Nettoyage moto", {
        note: `Options : cire carrosserie (~3 mois) ${spiritAmount(prices, "moto-cire-3-mois")} · cire (~1 an) ${spiritAmount(prices, "moto-cire-1-an")} · rénovation plastique / céramique (~2 ans) ${spiritAmount(prices, "moto-plastique")} · céramique visière casque (~1 an) ${spiritAmount(prices, "moto-visiere")}.`,
      }),
      sf("moto-polissage", "Polissage moto", { note: "Sur devis selon l'état de la carrosserie." }),
      sf("moto-ceramique", "Cire / céramique carrosserie (1 à 5 ans)", { note: "Sur devis selon la protection retenue." }),
      sf("moto-ceramique-plastique", "Céramique plastique"),
      sf("moto-sellerie", "Protection sellerie"),
      sf("moto-ppf", "PPF moto"),
    ],
    priceCaveat:
      "Les prestations moto sont ajustées à la moto et au résultat recherché ; le tarif final est confirmé après analyse.",
    ctaLabel: "Réserver cette prestation",
    related: ["nettoyage-automobile", "polissage-automobile", "protection-ceramique"],
    faq: [
      {
        question: "Proposez-vous de la personnalisation moto ?",
        answer:
          "Oui, des interventions de personnalisation sont possibles selon la moto et le résultat souhaité, définies après analyse.",
      },
    ],
  },
  {
    slug: "nettoyage-textile",
    cardTitle: "Nettoyage textile",
    cardTagline: "Canapés, fauteuils et chaises nettoyés en profondeur.",
    cardText:
      "Nettoyage en profondeur des textiles d'ameublement : canapés, fauteuils, chaises, assises et soin du cuir.",
    image: "/custom-sites/spirit-acs/nettoyage-textile.png",
    imageAlt: "Canapé et textiles d'ameublement nettoyés en profondeur par Spirit ACS",
    metaTitle: "Nettoyage textile à Lagny-sur-Marne | Spirit ACS",
    metaDescription:
      "Nettoyage textile d'ameublement par Spirit ACS à Lagny-sur-Marne : canapés, fauteuils, chaises et soin du cuir. Déplacement offert à moins de 10 km.",
    h1: "Nettoyage textile à Lagny-sur-Marne",
    breadcrumbLabel: "Nettoyage textile",
    intro: [
      "Spirit ACS nettoie en profondeur vos textiles d'ameublement : canapés, fauteuils, chaises et assises. Chaque élément est aspiré puis nettoyé selon sa matière et son état.",
      `La prestation peut être réalisée à domicile : le déplacement est offert à moins de 10 km de Lagny-sur-Marne, puis facturé ${spiritKm(prices)} au-delà.`,
    ],
    benefits: [
      "Textiles assainis et rafraîchis en profondeur.",
      "Canapés, fauteuils, chaises et assises.",
      "Soin et hydratation du cuir en complément si besoin.",
    ],
    steps: [
      "Aspiration et observation des textiles.",
      "Nettoyage en profondeur adapté à la matière.",
      "Traitement des taches lorsque c'est possible.",
      "Séchage et contrôle du rendu.",
    ],
    vehicles: ["Canapés et fauteuils", "Chaises et assises", "Textiles en tissu et cuir"],
    priceKind: "from",
    formules: [
      sf("canape-2", "Canapé 2 places"),
      sf("canape-3", "Canapé 3 places"),
      sf("canape-4", "Canapé 4 places ou canapé d'angle"),
      sf("canape-5", "Canapé 5 places ou canapé d'angle"),
      sf("fauteuil", "Fauteuil"),
      sf("chaise", "Chaise"),
      sf("chaises-5", "À partir de 5 chaises", {
        note: spiritCents(prices, "chaises-5") == null ? undefined : `${spiritAmount(prices, "chaises-5")} par chaise.`,
        priceUnit: "par chaise",
      }),
      sf("cuir", "Nettoyage cuir", { note: `Hydratation du cuir en complément : ${spiritAmount(prices, "textile-hydratation-cuir")}.` }),
    ],
    priceCaveat:
      `Déplacement offert à moins de 10 km de Lagny-sur-Marne, puis ${spiritKm(prices)} au-delà. Le tarif final est confirmé après étude de votre demande.`,
    ctaLabel: "Réserver cette prestation",
    ctaHeading: "Un projet pour votre textile ?",
    ctaText: "Décrivez votre textile et la prestation souhaitée.",
    related: ["nettoyage-automobile", "polissage-automobile", "renovation-phares"],
    faq: [
      {
        question: "Combien coûte un nettoyage de canapé ?",
        answer:
          `Le nettoyage d'un canapé ${sofas}. Un fauteuil est ${spiritAt(prices, "fauteuil")}, une chaise ${spiritAt(prices, "chaise")}, et à partir de 5 chaises le tarif est ${spiritCents(prices, "chaises-5") == null ? "sur devis" : `de ${spiritAmount(prices, "chaises-5")} par chaise`}.`,
      },
      {
        question: "Quels textiles peuvent être nettoyés ?",
        answer:
          "Spirit ACS nettoie les canapés, fauteuils, chaises et assises, en tissu comme en cuir. Le soin est adapté à la matière et à l'état du textile.",
      },
      {
        question: "Spirit ACS se déplace-t-il à domicile pour le nettoyage textile ?",
        answer:
          `Oui. Le déplacement est offert à moins de 10 km de Lagny-sur-Marne, puis facturé ${spiritKm(prices)} au-delà.`,
      },
      {
        question: "Quel est le délai de séchage ?",
        answer:
          "Le délai de séchage dépend de la matière et des conditions. Spirit ACS vous indique le temps à prévoir lors de l'intervention.",
      },
    ],
  },
  ]
}

export const SPIRIT_SERVICES: ServiceContent[] = buildSpiritServices(SPIRIT_DEFAULT_PRICES)

/** Retrouve une prestation par son slug d'URL. */
export function getSpiritService(slug: string, prices?: SitePrices): ServiceContent | undefined {
  return (prices ? buildSpiritServices(prices) : SPIRIT_SERVICES).find((s) => s.slug === slug)
}

/** Slugs de toutes les prestations (pour generateStaticParams / sitemap). */
export function spiritServiceSlugs(): string[] {
  return SPIRIT_SERVICES.map((s) => s.slug)
}
