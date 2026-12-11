/**
 * L131 — pack métier « detailing » : produits proposés à la saisie guidée.
 * Valeurs INDICATIVES, toutes modifiables par le professionnel.
 */

export type SuggestedProduct = {
  name: string
  containerMl: number
  isConcentrate: boolean
  dilutionParts: number | null
  /** ml de produit dilué (ou prêt à l'emploi) par prestation. */
  usagePerJobMl: number
}

export const SUGGESTED_PRODUCTS: SuggestedProduct[] = [
  { name: "Shampooing", containerMl: 5000, isConcentrate: true, dilutionParts: 100, usagePerJobMl: 1000 },
  { name: "Prélavage (snow foam)", containerMl: 5000, isConcentrate: true, dilutionParts: 10, usagePerJobMl: 1000 },
  { name: "Nettoyant jantes", containerMl: 5000, isConcentrate: true, dilutionParts: 5, usagePerJobMl: 500 },
  { name: "Nettoyant multi-usage (APC)", containerMl: 5000, isConcentrate: true, dilutionParts: 10, usagePerJobMl: 500 },
  { name: "Nettoyant vitres", containerMl: 5000, isConcentrate: false, dilutionParts: null, usagePerJobMl: 50 },
]

/** Textes de la saisie guidée propres au métier. */
export const PACK_TEXTS = {
  invite:
    "Dites-moi vos 5 produits principaux et comment vous les diluez : je suivrai votre consommation et je vous préviendrai avant d'en manquer.",
  jobWord: "prestation",
  jobsWord: "prestations",
}
