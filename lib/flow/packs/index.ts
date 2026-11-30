import type { FlowPack } from "../pack"
import type { FlowDailyPack } from "../daily/types"
import type { FlowDebriefPack } from "../debrief/model"
import { detailingPack } from "./detailing"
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

export function getFlowPractices(): typeof detailingPractices {
  return DAILY[FLOW_PACK_ID].practices
}
