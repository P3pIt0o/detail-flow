/**
 * L121 — kit de démarchage (contenu, fichier PUR). Textes à copier par le
 * detailer, signés de SON entreprise. Aucun prix ni montant inventé : les prix
 * viennent de son catalogue, majoration, préavis et fréquence restent à remplir.
 */

export type KitText = { key: string; title: string; text: string }

function sign(companyName: string): string {
  return companyName.trim() || "[Votre entreprise]"
}

export function visitScript(companyName: string): KitText {
  const name = sign(companyName)
  return {
    key: "visit",
    title: "Script de visite et d'appel",
    text: [
      `Bonjour, je suis [votre prénom], de ${name}. Je m'occupe du nettoyage et de la préparation de véhicules, ici dans le secteur.`,
      "Est-ce que je pourrais parler à la personne qui s'occupe de la préparation des voitures avant livraison ?",
      "",
      "Questions à poser :",
      "- Combien de véhicules préparez-vous par semaine ou par mois ?",
      "- Qui s'en occupe aujourd'hui, et qu'est-ce qui vous manque (temps, rendu, délais) ?",
      "- Vous arrive-t-il d'avoir une voiture à rendre en urgence ?",
      "",
      "Ce que je propose :",
      "- Une préparation complète : nettoyage, contrôle des niveaux et de la pression des pneus.",
      "- Je peux venir sur place ou récupérer les véhicules, selon vos besoins.",
      "- Un forfait mensuel selon le nombre de véhicules, avec un accord écrit simple.",
      "",
      "Pour finir : « Je vous laisse ma carte. Je peux vous faire un essai sur un véhicule pour que vous voyiez le résultat. Quand est-ce que je peux repasser ? »",
    ].join("\n"),
  }
}

export function afterVisitMessage(companyName: string): KitText {
  const name = sign(companyName)
  return {
    key: "after_visit",
    title: "Message de suivi après la visite",
    text: [
      "Bonjour [prénom],",
      "",
      `Merci pour votre accueil [aujourd'hui / ce matin]. Comme convenu, je vous écris pour rappeler mon passage : je suis ${name}, je prépare et nettoie les véhicules des professionnels du secteur.`,
      "Je peux vous proposer un essai sur un véhicule, puis un forfait mensuel adapté à votre volume.",
      "Quand seriez-vous disponible pour en parler quelques minutes ?",
      "",
      "Bonne journée,",
      `[votre prénom] — ${name}`,
      "[votre téléphone]",
    ].join("\n"),
  }
}

export const LEGAL_NOTICE = "Modèle à adapter, ne remplace pas un conseil juridique."

/** Couleur de marque utilisable dans un style (hexadécimal strict), sinon couleur neutre. */
export function safeBrandColor(v: string | null | undefined): string {
  return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim() : "#1e3a8a"
}
