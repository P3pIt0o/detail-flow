/**
 * ============================================================================
 *  CLEANYZER — CONTENU SEO DU SITE PUBLIC (pages indexables)
 * ============================================================================
 *
 *  Source de vérité ÉDITORIALE des pages publiques de CLEANYZER : métadonnées
 *  de l'accueil, 3 pages de prestations et 1 page « zone d'intervention ».
 *
 *  RÈGLE (cahier §10) : aucun chiffre n'est écrit en dur ici. Les prix, les
 *  règles de déplacement et les horaires sont LUS dans `content.ts` (barème de
 *  Tom) ou dans les prix saisis par le detailer (L184, `prices.ts`) : toutes
 *  les pages, FAQ et données structurées suivent automatiquement.
 *  `buildClzSeo(prix)` construit les textes ; les constantes = barème du code.
 *
 *  Mots-clés visés (recherche locale) : nettoyage voiture à domicile Annecy,
 *  nettoyage intérieur voiture Annecy, lavage voiture à domicile Annecy,
 *  nettoyage canapé Annecy. Une intention = une page (pas de cannibalisation :
 *  l'accueil vise la requête générique, chaque page sa prestation, la page zone
 *  les communes du secteur, sans pages satellites par commune).
 *
 *  Module PUR (aucune dépendance React / serveur) : importable par la route,
 *  le sitemap (via le catalogue public) et les tests.
 * ============================================================================
 */

import { BRAND, TRAVEL, VEHICLES, type Formula } from "./content"
import { amount, at, buildClzContent, cost, plus } from "./prices"
import { priceText, type SitePrices } from "@/lib/custom-sites/prices"

export type ClzFaq = { q: string; a: string }

const HOURS_SENTENCE = `du ${TRAVEL.daysLabel.toLowerCase()}, de ${TRAVEL.hoursLabel}`

/** Zone servie déclarée dans le JSON-LD (cahier §9 : Annecy et alentours). */
export const CLZ_AREA_SERVED = ["Annecy"]

/* -------------------------------------------------------------------------- */
/*  Accueil                                                                    */
/* -------------------------------------------------------------------------- */

// L35 : textes exacts de la fiche (20 km = TRAVEL.includedKmOneWay, 5/5 = BRAND.googleRating).
export const CLZ_HOME_META = {
  title: "Nettoyage auto à domicile à Annecy | Cleanyzer",
  description:
    "Nettoyage intérieur et extérieur de votre voiture à domicile, à Annecy et jusqu'à 20 km. Produits professionnels, noté 5/5 sur Google. Réservez en ligne.",
}

/* -------------------------------------------------------------------------- */
/*  Pages de prestations                                                       */
/* -------------------------------------------------------------------------- */

export type ClzServiceKind = "interieur" | "exterieur" | "textile" | "optiques"

export type ClzServicePage = {
  slug: string
  kind: ClzServiceKind
  /** Libellé court (navigation, fil d'Ariane, cartes, pied de page). */
  label: string
  /** Libellé des liens internes quand le H1 ne suit pas le motif « … à domicile à Annecy ». */
  linkLabel?: string
  metaTitle: string
  metaDescription: string
  eyebrow: string
  h1: string
  intro: string
  /** Réponse directe placée en tête (SEO / moteurs de réponse). */
  answer: ClzFaq
  /** Nom Schema.org du service. */
  serviceName: string
  serviceType: string
  image: string
  imageAlt: string
  faq: ClzFaq[]
  sitemapPriority: number
}

export const CLZ_OPTIQUES_SLUG = "renovation-optiques-phares-annecy"

const numbers = (list: (number | null)[]) => list.filter((p): p is number => p != null)
/** Minimum d'une liste, `null` si tout est sur devis. */
const lowest = (list: number[]) => (list.length ? Math.min(...list) : null)
const highest = (list: number[]) => (list.length ? Math.max(...list) : null)

export function buildClzSeo(sitePrices?: SitePrices) {
  const content = buildClzContent(sitePrices)

  /* Prix dérivés du barème (jamais saisis à la main). */
  const int = numbers(content.interieur.flatMap((f) => Object.values(f.prices)))
  const ext = numbers(content.exterieur.flatMap((f) => Object.values(f.prices)))
  const txt = numbers(content.textile.map((t) => t.price))
  const prices = {
    interieurMin: lowest(int),
    interieurMax: highest(int),
    exterieurMin: lowest(ext),
    exterieurMax: highest(ext),
    textileMin: lowest(txt),
  }
  /** Fourchette publiée pour le JSON-LD de l'établissement ; « » si tout est sur devis. */
  const low = lowest([...int, ...ext, ...txt])
  const high = highest([...int, ...ext])
  const priceRange = low == null || high == null ? "" : `${amount(low)} – ${amount(high)}`

  const formula = (formulas: Formula[], key: string): Formula => {
    const f = formulas.find((x) => x.key === key)
    if (!f) throw new Error(`[cleanyzer] formule inconnue : ${key}`)
    return f
  }
  const INT_PREMIUM = formula(content.interieur, "premium")
  const INT_EXC = formula(content.interieur, "excellence")
  const EXT_ECO = formula(content.exterieur, "eco")
  const EXT_EXC = formula(content.exterieur, "excellence")
  const INT_ECO_CITADINE = formula(content.interieur, "eco").prices.citadine
  const option = (key: string) => content.get(`cleanyzer:option-${key}`)
  const canapes = ["canape-2-3", "canape-3-4", "canape-5"].map((key) => content.textile.find((t) => t.key === key)!.priceLabel)
  /** « 50 € (citadine), 60 € (berline) et 75 € (SUV) » */
  const perVehicle = (f: Formula) => {
    const parts = VEHICLES.map((v) => `${f.labels![v.key]} (${v.label.toLowerCase()})`)
    return `${parts.slice(0, -1).join(", ")} et ${parts[parts.length - 1]}`
  }
  const costs = (f: Formula) => (numbers(Object.values(f.prices)).length ? `coûte ${perVehicle(f)}` : "est sur devis")
  const from = (min: number | null) => (min == null ? "Sur devis" : `Dès ${amount(min)}`)
  const km = content.km
  const ZONE_SENTENCE = `${TRAVEL.includedKmOneWay} km à l'aller depuis Choisy, près d'Annecy, sont inclus (soit ${TRAVEL.includedKmRoundTrip} km aller-retour). Au-delà, le déplacement est facturé ${priceText(km)} par kilomètre supplémentaire parcouru.${km.note ? ` ${km.note}` : ""}`
  const ozone = option("ozone")
  const vapeur = option("vapeur")
  const optiques = option("renovation-optiques")

  const servicePages: ClzServicePage[] = [
    {
      slug: "nettoyage-interieur-voiture-annecy",
      kind: "interieur",
      label: "Nettoyage intérieur",
      metaTitle: `Nettoyage intérieur voiture à Annecy, à domicile | ${BRAND.name}`,
      metaDescription: `Nettoyage intérieur de voiture à domicile à Annecy : aspiration, plastiques, vitres, shampoing des sièges et tapis. ${from(prices.interieurMin)}, réservation en ligne 7j/7.`,
      eyebrow: "Nettoyage automobile · intérieur",
      h1: "Nettoyage intérieur de voiture à domicile à Annecy",
      intro: `Aspiration, plastiques, vitres, sièges et tapis : Tom nettoie l'habitacle de votre voiture chez vous, à Annecy et alentours. ${
        prices.interieurMin == null ? "Trois formules, sur devis." : `Trois formules à prix fixe, dès ${amount(prices.interieurMin)}.`
      }`,
      answer: {
        q: "Combien coûte un nettoyage intérieur de voiture à Annecy ?",
        a: `La formule Premium ${costs(INT_PREMIUM)}. L'Excellence, avec shampoing des sièges et des tapis, ${costs(INT_EXC)}. La formule Éco ${INT_ECO_CITADINE == null ? "est sur devis" : `démarre à ${amount(INT_ECO_CITADINE)}`} après une première intervention. Le déplacement est inclus dans un rayon de ${TRAVEL.includedKmOneWay} km.`,
      },
      serviceName: "Nettoyage intérieur de voiture à domicile",
      serviceType: "Nettoyage intérieur automobile",
      image: "/custom-sites/cleanyzer/interieur-audi.webp",
      imageAlt: "Habitacle d'Audi nettoyé : volant, tableau de bord et sièges en cuir",
      faq: [
        {
          q: "Que comprend le nettoyage intérieur Premium ?",
          a: `${INT_PREMIUM.content} Il ${costs(INT_PREMIUM)}.`,
        },
        {
          q: "Quelle différence entre Premium et Excellence ?",
          a: `L'Excellence reprend tout le Premium et ajoute le shampoing et le traitement des sièges et des tapis, la désinfection complète, le traitement anti-UV des plastiques et des odeurs tenaces.`,
        },
        {
          q: "Peut-on traiter les mauvaises odeurs ?",
          a: `Oui. L'Excellence traite les odeurs tenaces. En option, le traitement à l'ozone ${cost(ozone)} et le nettoyage vapeur de l'habitacle ${ozone.priceCents != null && vapeur.priceCents != null ? priceText(vapeur) : cost(vapeur)}.`,
        },
        {
          q: "Comment réserver un nettoyage intérieur ?",
          a: `En ligne, en quelques étapes : type de véhicule, formule, options, adresse, puis date et créneau, ${HOURS_SENTENCE}. Le total, déplacement compris, s'affiche avant validation.`,
        },
      ],
      sitemapPriority: 0.9,
    },
    {
      slug: "lavage-exterieur-voiture-annecy",
      kind: "exterieur",
      label: "Lavage extérieur",
      metaTitle: `Lavage extérieur voiture à domicile à Annecy | ${BRAND.name}`,
      metaDescription: `Lavage de voiture à domicile à Annecy : carrosserie, jantes, séchage à la main, brillant pneus. ${from(prices.exterieurMin)}. Options céramique et rénovation des phares.`,
      eyebrow: "Nettoyage automobile · extérieur",
      h1: "Lavage extérieur de voiture à domicile à Annecy",
      intro: `Carrosserie, roues, jantes et finitions au pinceau, séchées à la main : votre voiture est lavée chez vous, à Annecy et alentours. ${from(prices.exterieurMin)}.`,
      answer: {
        q: "Combien coûte un lavage de voiture à domicile à Annecy ?",
        a: `Le lavage Éco ${costs(EXT_ECO)}. L'Excellence, avec jantes approfondies, détails au pinceau et double séchage, ${costs(EXT_EXC)}. Le déplacement est inclus dans un rayon de ${TRAVEL.includedKmOneWay} km.`,
      },
      serviceName: "Lavage extérieur de voiture à domicile",
      serviceType: "Lavage automobile",
      image: "/custom-sites/cleanyzer/porsche-lavage.webp",
      imageAlt: "Porsche rouge recouverte de mousse pendant le lavage extérieur",
      faq: [
        {
          q: "Que comprend le lavage extérieur Éco ?",
          a: `${EXT_ECO.content} Il ${costs(EXT_ECO)}.`,
        },
        {
          q: "Que comprend le lavage extérieur Excellence ?",
          a: `${EXT_EXC.content.replace(/^Éco \+ /, "Tout le lavage Éco, plus ")} Il ${costs(EXT_EXC)}.`,
        },
        {
          q: "Rénovez-vous les phares jaunis ?",
          a: `Oui, la rénovation des optiques de phares est une option ${at(optiques)}. Une protection céramique hybride est aussi proposée ${at(option("ceramique"))}.`,
        },
        {
          q: "Et si la voiture est très sale ?",
          a: `Un supplément s'applique selon l'état : ${plus(option("sale"))} pour un véhicule sale, ${plus(option("tres-sale"))} pour un véhicule très sale (poils, sable, terre).`,
        },
      ],
      sitemapPriority: 0.9,
    },
    {
      slug: "nettoyage-canape-textile-annecy",
      kind: "textile",
      label: "Canapé & textile",
      metaTitle: `Nettoyage canapé et textile à domicile à Annecy | ${BRAND.name}`,
      metaDescription: `Nettoyage de canapé, matelas, tapis et moquette à domicile à Annecy : aspiration, shampoing, désinfection, traitement des odeurs. Canapé ${from(prices.textileMin).toLowerCase()}.`,
      eyebrow: "Textile & mobilier",
      h1: "Nettoyage de canapé et de textile à domicile à Annecy",
      intro: `Canapé, matelas, tapis ou moquette : aspiration complète, shampoing, désinfection et traitement des odeurs, chez vous. Canapé ${from(prices.textileMin).toLowerCase()}.`,
      answer: {
        q: "Combien coûte le nettoyage d'un canapé à Annecy ?",
        a: canapes.includes("Sur devis")
          ? `Canapé 2/3 places : ${canapes[0]}. Canapé 3/4 places : ${canapes[1]}. Canapé 5 places et plus : ${canapes[2]}. Matelas, tapis et moquette sont chiffrés sur devis.`
          : `Un canapé 2/3 places coûte ${canapes[0]}, un canapé 3/4 places (avec ou sans méridienne) ${canapes[1]}, et un canapé 5 places et plus ${canapes[2]}. Matelas, tapis et moquette sont chiffrés sur devis.`,
      },
      serviceName: "Nettoyage de canapé et de textile à domicile",
      serviceType: "Nettoyage de canapé et de textile d'ameublement",
      image: "/custom-sites/cleanyzer/textile-canape.webp",
      imageAlt: "Canapé en tissu gris clair après nettoyage textile",
      faq: [
        {
          q: "Que comprend le nettoyage d'un canapé ?",
          a: "Aspiration complète, shampoing, désinfection et traitement des odeurs, à votre domicile.",
        },
        {
          q: "Nettoyez-vous les canapés en cuir ?",
          a: `Oui. ${content.supplements.map((x) => `${x.label} : ${x.priceLabel.replace(/^\+/, "+ ")}`).join(" ; ")}.`,
        },
        {
          q: "Comment demander le nettoyage d'un canapé, d'un matelas ou d'un tapis ?",
          a: "Le textile passe par une demande personnalisée : décrivez l'article (type, dimensions, matière, taches). Les prix des canapés sont indiqués ci-dessus ; matelas, tapis et moquette sont établis sur devis.",
        },
      ],
      sitemapPriority: 0.8,
    },
    {
      slug: CLZ_OPTIQUES_SLUG,
      kind: "optiques",
      label: "Rénovation des phares",
      linkLabel: "Rénovation des optiques de phares",
      metaTitle: `Rénovation de phares à domicile à Annecy | ${BRAND.name}`,
      metaDescription:
        "Phares jaunis ou opaques ? Rénovation des optiques à domicile à Annecy et alentours. Photos avant/après et tarif en ligne.",
      eyebrow: "Nettoyage automobile · optiques",
      h1: "Rénovation des optiques de phares à domicile, à Annecy et alentours",
      intro: `Vos phares sont jaunis, ternis ou devenus opaques ? Tom, de ${BRAND.name}, intervient à votre domicile à Annecy et alentours pour rénover vos optiques et leur redonner de la transparence, selon leur état.`,
      answer: {
        q: "Quel est le prix de la rénovation des optiques ?",
        a: `La rénovation des optiques de phares ${cost(optiques)}. C'est une option qui s'ajoute à une formule de lavage extérieur, réservable en ligne. Le déplacement est inclus dans un rayon de ${TRAVEL.includedKmOneWay} km.`,
      },
      serviceName: "Rénovation des optiques de phares à domicile",
      serviceType: "Rénovation d'optiques de phares",
      image: "/custom-sites/cleanyzer/realisations/phare-apres-1.webp",
      imageAlt: "Phare avant redevenu transparent après rénovation par CLEANYZER",
      faq: [
        {
          q: "Pourquoi les phares deviennent-ils jaunes ou opaques ?",
          a: "Avec le temps, la surface extérieure des optiques vieillit : exposition au soleil, intempéries, projections de la route et lavages répétés l'altèrent peu à peu. Elle peut alors jaunir, se ternir ou devenir opaque. L'état réel de chaque phare est apprécié sur place.",
        },
        {
          q: "La rénovation des phares peut-elle aider avant le contrôle technique ?",
          a: "Elle peut contribuer à améliorer la transparence des optiques lorsque l'opacité vient de leur surface extérieure. Elle ne garantit ni la conformité de l'éclairage ni la réussite du contrôle technique : réglage, défauts électriques, fissures ou dommages internes relèvent d'un diagnostic adapté.",
        },
        {
          q: "Intervenez-vous à domicile à Annecy et alentours ?",
          a: `Oui, l'intervention a lieu à votre domicile, ${HOURS_SENTENCE}. ${ZONE_SENTENCE}`,
        },
      ],
      sitemapPriority: 0.8,
    },
  ]

  /* Page « zone d'intervention » (une seule page, pas de pages par commune). */
  const zonePage = {
    slug: "zone-intervention-annecy",
    label: "Zone d'intervention",
    metaTitle: `Zone d'intervention autour d'Annecy | ${BRAND.name}`,
    metaDescription: `${BRAND.name} se déplace à domicile à Annecy, Seynod, Cran-Gevrier, Annecy-le-Vieux, Épagny Metz-Tessy, Rumilly, Sévrier et alentours. ${TRAVEL.includedKmOneWay} km inclus.`,
    eyebrow: "Zone d'intervention",
    h1: "Nettoyage de voiture et de canapé à domicile autour d'Annecy",
    intro: `${BRAND.name} se déplace chez vous à Annecy et dans les communes alentour, ${HOURS_SENTENCE}, pour le nettoyage de votre voiture ou de votre canapé.`,
    answer: {
      q: "Dans quelles communes intervenez-vous ?",
      a: `À Annecy et alentours. ${ZONE_SENTENCE} Pour un nettoyage auto, le montant exact du déplacement s'affiche lors de la réservation, à partir de votre adresse.`,
    },
    faq: [
      {
        q: "Comment sont calculés les frais de déplacement ?",
        a: `${ZONE_SENTENCE} Par exemple, 5 km de plus à l'aller représentent ${amount((km.priceCents! * 10) / 100)} aller-retour.`,
      },
      {
        q: "Quels sont vos horaires ?",
        a: `${BRAND.name} intervient ${HOURS_SENTENCE}, directement à votre domicile.`,
      },
      {
        q: "Mon adresse est hors de la zone, pouvez-vous venir ?",
        a: "Oui, au-delà de la zone incluse le déplacement est simplement facturé au kilomètre. Pour un nettoyage auto, saisissez votre adresse lors de la réservation pour voir le montant ; pour le textile, il est précisé en réponse à votre demande.",
      },
    ] as ClzFaq[],
    sitemapPriority: 0.7,
  }

  return { content, prices, priceRange, optiques, servicePages, zonePage }
}

export type ClzSeo = ReturnType<typeof buildClzSeo>

const DEFAULTS = buildClzSeo()

export const CLZ_PRICES = DEFAULTS.prices
export const CLZ_PRICE_RANGE = DEFAULTS.priceRange
/** Prix de l'option « renovation-optiques » (barème `content.ts`). */
export const CLZ_OPTIQUES_PRICE = DEFAULTS.optiques.priceCents! / 100
export const CLZ_SERVICE_PAGES = DEFAULTS.servicePages
export const CLZ_ZONE_PAGE = DEFAULTS.zonePage

export function getClzServicePage(slug: string | null | undefined, sitePrices?: SitePrices): ClzServicePage | null {
  const pages = sitePrices ? buildClzSeo(sitePrices).servicePages : CLZ_SERVICE_PAGES
  return pages.find((p) => p.slug === slug) ?? null
}

export function clzServiceSlugs(): string[] {
  return CLZ_SERVICE_PAGES.map((p) => p.slug)
}

export function isClzZoneSlug(slug: string | null | undefined): boolean {
  return slug === CLZ_ZONE_PAGE.slug
}
