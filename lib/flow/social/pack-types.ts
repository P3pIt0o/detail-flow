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
}
