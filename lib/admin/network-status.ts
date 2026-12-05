/** L106 (repris de GroomFlow L206) — état du bandeau réseau : pur, sans stockage ni appel réseau. */
export type NetworkState = "online" | "offline" | "back"

/** Durée d'affichage de « De retour en ligne » avant disparition. */
export const BACK_ONLINE_MS = 3000

export function nextNetworkState(state: NetworkState, event: "online" | "offline" | "timeout"): NetworkState {
  if (event === "offline") return "offline"
  if (event === "online") return state === "offline" ? "back" : state
  return state === "back" ? "online" : state
}
