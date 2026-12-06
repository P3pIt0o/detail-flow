import type { FlowTipsPack } from "../../tips/model"
import conseils from "./conseils-techniques.json"
import { detailingDebrief } from "./daily"

/**
 * L155 — Astuces du terrain du pack « detailing ». Les astuces sont celles de la banque
 * existante (aucune nouvelle donnée) ; vouvoiement, aucun montant, aucun nom de membre.
 */
export const detailingTips: FlowTipsPack = {
  tips: conseils.conseils,
  triggers: detailingDebrief.triggers,
  beginnerTips: ["L'ordre qui fait gagner du temps"],
  seasonThemes: {
    1: ["textiles", "odeurs", "moquettes"],
    2: ["textiles", "odeurs", "moquettes"],
    3: ["exterieur", "jantes", "phares"],
    4: ["exterieur", "jantes", "phares"],
    5: ["exterieur", "sechage", "microfibres"],
    6: ["exterieur", "sechage", "microfibres"],
    7: ["exterieur", "sechage", "microfibres"],
    8: ["exterieur", "sechage", "microfibres"],
    9: ["interieur", "plastiques", "poils"],
    10: ["interieur", "plastiques", "poils"],
    11: ["textiles", "odeurs", "moquettes"],
    12: ["textiles", "odeurs", "moquettes"],
  },
  serviceThemes: [
    { words: ["intérieur", "interieur"], themes: ["interieur", "plastiques", "moquettes", "poils"] },
    { words: ["shampooing", "textile", "siège", "siege"], themes: ["textiles", "moquettes"] },
    { words: ["cuir"], themes: ["cuir"] },
    { words: ["polissage", "lustrage"], themes: ["polissage"] },
    { words: ["céramique", "ceramique"], themes: ["ceramique"] },
    { words: ["extérieur", "exterieur", "lavage", "jante"], themes: ["exterieur", "jantes", "sechage"] },
  ],
  surchargeNameWords: {
    hair: ["poil"],
    sand: ["sable"],
  },
  texts: {
    cardTitle: "Astuce de la semaine",
    prefix: "Ce que font beaucoup de detailers : ",
    useful: "Utile",
    notForMe: "Pas pour moi",
    close: "Fermer",
    later: "Plus tard",
    usefulDone: "C'est gardé dans « Mes astuces gardées ».",
    notForMeDone: "Compris, je ne vous proposerai plus ce thème.",
    manufacturer: "Dilutions et précautions : toujours l'étiquette du fabricant.",
    seeAll: "Voir les bonnes pratiques",
    settingLabel: "Astuces du terrain",
    settingSentence: "Une astuce par semaine sur Aujourd'hui, et une ligne après un débrief quand elle correspond à votre souci. Rien n'est envoyé.",
    keptTitle: "Mes astuces gardées",
    keptEmpty: "Appuyez sur « Utile » sous une astuce pour la retrouver ici.",
    keptCount: "{n} gardées",
    keptCountOne: "{n} gardée",
    searchLabel: "Rechercher (moquette, odeur, jantes)",
    searchButton: "Rechercher",
    noResult: "Aucun résultat pour cette recherche.",
    byType: "Par type de nettoyage",
    unavailable: "Bientôt disponible.",
  },
}
