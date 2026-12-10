import type { FlowSocialPack } from "@/lib/flow/social/pack-types"
import bibliotheque from "./bibliotheque-publications.json"

/**
 * L127 — pack métier « detailing » de la publication sur les réseaux.
 * TOUS les textes propres au métier sont ici (légendes, mots-clés) : la logique
 * de `lib/flow/social/` n'en contient aucun. GroomFlow ajoutera son propre pack.
 * L134 — bibliothèque de publications (`bibliotheque-publications.json`, copie de la fiche).
 */
export const detailingSocialPack: FlowSocialPack = {
  intro: {
    title: "Montrez votre travail",
    text: "Vos avant/après publiés sur Instagram en 3 gestes.",
  },
  menuHint: "Publiez vos avant/après sur Instagram",
  visitCard: { title: "Montrez le résultat" },
  caption: {
    withService: "Avant / après : {service}{city}.",
    withoutService: "Avant / après{city}.",
    city: " à {city}",
    callToAction: "Réservation en ligne, lien dans la bio.",
  },
  baseHashtags: ["detailing", "lavageauto"],
  keywordHashtags: [
    { words: ["ceramique", "céramique"], tags: ["ceramique"] },
    { words: ["polissage", "lustrage"], tags: ["polissage"] },
    { words: ["interieur", "intérieur", "habitacle"], tags: ["nettoyageinterieur"] },
    { words: ["jante", "jantes"], tags: ["jantes"] },
  ],
  library: {
    variables: { title: "titre", subject: "vehicule", city: "ville", duration: "duree", service: "prestation" },
    categoryOrder: ["ceramique", "polissage", "cuir", "odeurs-poils", "jantes", "interieur", "entretien", "pro", "exterieur"],
    defaultCategory: "exterieur",
    categoryWords: bibliotheque.correspondance_prestations,
    titles: bibliotheque.titres,
    captions: bibliotheque.legendes_atelier_premium,
    hashtags: {
      base: bibliotheque.hashtags.base,
      byCategory: bibliotheque.hashtags.par_prestation,
      city: bibliotheque.hashtags.ville,
      max: bibliotheque.hashtags.maximum,
    },
    sideBySideCategories: ["jantes", "cuir", "polissage", "odeurs-poils"],
  },
  visuals: {
    before: "AVANT",
    after: "APRÈS",
    swipeHint: "Glisse pour voir l'après",
    reminder: "Vérifiez que la plaque et les visages ne sont pas visibles, et que votre client est d'accord.",
    layouts: { sideBySide: "Côte à côte", swipe: "Glisser" },
  },
}
