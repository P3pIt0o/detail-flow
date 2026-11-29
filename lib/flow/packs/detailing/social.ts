import type { FlowSocialPack } from "@/lib/flow/social/pack-types"

/**
 * L127 — pack métier « detailing » de la publication sur les réseaux.
 * TOUS les textes propres au métier sont ici (légendes, mots-clés) : la logique
 * de `lib/flow/social/` n'en contient aucun. GroomFlow ajoutera son propre pack.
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
}
