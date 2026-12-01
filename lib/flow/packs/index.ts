import type { FlowPack } from "../pack"
import type { FlowDailyPack } from "../daily/types"
import type { FlowDebriefPack } from "../debrief/model"
import { detailingPack } from "./detailing"
import { detailingBilans } from "./detailing/bilans"
import detailingGuide from "./detailing/guide.json"
import type { FlowGuide, GuideData } from "../guide"
import { detailingDaily, detailingDebrief, detailingPractices } from "./detailing/daily"

/**
 * L125 — Choix du pack métier de Flow. Un autre produit du même cœur ajoute
 * son pack (`./<métier>/index.ts`) et change UNIQUEMENT cette constante.
 */
export const FLOW_PACK_ID = "detailing" as const

const PACKS: Record<string, FlowPack> = { detailing: detailingPack }

export function getFlowPack(): FlowPack {
  return PACKS[FLOW_PACK_ID]
}

/** L129 — point du jour, débrief et bonnes pratiques du même pack métier. */
const DAILY: Record<string, { daily: FlowDailyPack; debrief: FlowDebriefPack; practices: typeof detailingPractices }> = {
  detailing: { daily: detailingDaily, debrief: detailingDebrief, practices: detailingPractices },
}

export function getFlowDailyPack(): FlowDailyPack {
  return DAILY[FLOW_PACK_ID].daily
}

export function getFlowDebriefPack(): FlowDebriefPack {
  return DAILY[FLOW_PACK_ID].debrief
}

/** L141 — textes des bilans du même pack métier. */
const BILANS: Record<string, typeof detailingBilans> = { detailing: detailingBilans }

export function getFlowBilanPack(): typeof detailingBilans {
  return BILANS[FLOW_PACK_ID]
}

export function getFlowPractices(): typeof detailingPractices {
  return DAILY[FLOW_PACK_ID].practices
}

/** L143 — guide du detailer du même pack métier ; pack sans guide → null (« Le guide arrive bientôt »). */
const GUIDE_TEXTS: FlowGuide["texts"] = {
  title: "Le guide du detailer",
  intro: "Outils, produits cités et conseils du terrain, pour chaque type de nettoyage.",
  searchLabel: "Rechercher un mot (moquette, odeur, jantes)",
  searchButton: "Rechercher",
  noResult: "Aucun résultat pour cette recherche.",
  soon: "Le guide arrive bientôt.",
  back: "Tous les types de nettoyage",
  tools: "Outils",
  products: "Produits cités",
  productsNote: "Plusieurs detailers du terrain les utilisent.",
  tips: "Conseils",
  pricing: "Combien le facturer ?",
  manufacturer: "Dilutions et précautions : suivez toujours l'étiquette du fabricant.",
  seeGuide: "Voir le guide",
}
const GUIDES: Record<string, FlowGuide | null> = { detailing: { data: detailingGuide as GuideData, texts: GUIDE_TEXTS } }

export function getFlowGuide(): FlowGuide | null {
  return GUIDES[FLOW_PACK_ID] ?? null
}
