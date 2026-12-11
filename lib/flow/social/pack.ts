import { detailingSocialPack } from "@/lib/flow/packs/detailing/social"
import type { FlowSocialPack } from "./pack-types"

export type { FlowSocialPack } from "./pack-types"

/**
 * L127 — pack métier actif (choisi par une constante). À regrouper dans `getFlowPack()`
 * à la fusion avec L125. GroomFlow : importer `lib/flow/packs/toilettage/social`.
 */
const ACTIVE_SOCIAL_PACK: FlowSocialPack = detailingSocialPack

export function getFlowSocialPack(): FlowSocialPack {
  return ACTIVE_SOCIAL_PACK
}
