import type { FlowPack } from "../pack"
import { detailingPack } from "./detailing"

/**
 * L125 — Choix du pack métier de Flow. Un autre produit du même cœur ajoute
 * son pack (`./<métier>/index.ts`) et change UNIQUEMENT cette constante.
 */
export const FLOW_PACK_ID = "detailing" as const

const PACKS: Record<string, FlowPack> = { detailing: detailingPack }

export function getFlowPack(): FlowPack {
  return PACKS[FLOW_PACK_ID]
}
