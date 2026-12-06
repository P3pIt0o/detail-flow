/** L106 (repris de GroomFlow L206) — état du bandeau réseau : pur, sans stockage ni appel réseau. */
export type NetworkState = "online" | "offline"

/** La maquette ne prévoit que « Pas de réseau » : le bandeau disparaît dès le retour en ligne. */
export function nextNetworkState(event: "online" | "offline"): NetworkState {
  return event
}
