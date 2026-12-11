/** L127 — interface du pack métier lue par la logique de publication (aucun texte métier ici). */
export type FlowSocialPack = {
  intro: { title: string; text: string }
  /** Sous-titre de l'entrée « Flow » du menu. */
  menuHint: string
  visitCard: { title: string }
  caption: {
    /** Gabarits : {service}, {city}. */
    withService: string
    withoutService: string
    city: string
    callToAction: string
  }
  baseHashtags: string[]
  /** Mot trouvé dans le nom de la prestation → mots-clés ajoutés. */
  keywordHashtags: Array<{ words: string[]; tags: string[] }>
  /** L134 — bibliothèque de modèles (style par défaut). */
  library: SocialLibrary
  /** L134 — textes des images et de l'assistant. */
  visuals: SocialVisuals
}

/**
 * L134 — bibliothèque de publications d'un pack : catégories, titres, légendes à trous,
 * mots-clés. Les noms des variables des modèles sont propres au pack (`variables`).
 */
export type SocialLibrary = {
  variables: { title: string; subject: string; city: string; duration: string; service: string }
  /** Ordre de recherche des catégories (la plus précise d'abord). */
  categoryOrder: string[]
  defaultCategory: string
  /** Catégorie → mots cherchés dans le nom de la prestation. */
  categoryWords: Record<string, string[]>
  /** Catégorie → titres (rotation). */
  titles: Record<string, string[]>
  /** Catégorie → légende à trous (paragraphes séparés par une ligne vide). */
  captions: Record<string, string>
  hashtags: {
    base: string[]
    byCategory: Record<string, string[]>
    /** Gabarit du mot-clé de la ville (avec la variable `city`). */
    city: string
    max: number
  }
  /** Catégories dont le format par défaut est « côte à côte » (les autres : « glisser »). */
  sideBySideCategories: string[]
}

export type SocialVisuals = {
  before: string
  after: string
  swipeHint: string
  reminder: string
  layouts: { sideBySide: string; swipe: string }
}
