/** Partenaires affichés sur la page publique /partenaires : ajouter une entrée suffit. */
export type Partner = {
  id: string
  name: string
  logo: string
  logoAlt: string
  text: string
  href: string
  hrefLabel: string
  secondaryHref?: string
  secondaryLabel?: string
}

export const PARTNERS: Partner[] = [
  {
    id: "algopure",
    name: "Algopure",
    logo: "/marketing/partners/algopure-logo.png",
    logoAlt: "Algopure",
    text:
      "Algopure fabrique des produits d'entretien et de cosmétique automobile, à Aussillon (Tarn). Leur Pack Découverte Intérieur réunit le nettoyant multi-surfaces MS-I, le rénovateur plastiques RP-I, des pinceaux de detailing, des microfibres Laser Polish et un parfum d'ambiance.",
    href: "https://algopure.fr/",
    hrefLabel: "Découvrir Algopure",
    secondaryHref: "https://algopure.fr/produits/pack-decouverte-interieur-nettoyage-de-lhabitacle/",
    secondaryLabel: "Le Pack Découverte",
  },
]
