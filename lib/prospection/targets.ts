/**
 * L121 — types de pros recherchés et codes d'activité (NAF, nomenclature
 * actuelle, à vérifier par Clément). Fichier PUR.
 *
 * Vitrage : aucun code dédié, on filtre les garages sur le nom (résultat
 * approximatif, annoncé à l'écran). VTC et taxis : souvent des entrepreneurs
 * individuels, dont les fiches non diffusibles sont écartées.
 */

export const PROSPECT_TARGETS = ["garages", "dealers", "rentals", "inspection", "glass", "fleets", "taxis"] as const
export type ProspectTarget = (typeof PROSPECT_TARGETS)[number]

export type TargetDefinition = {
  key: ProspectTarget
  label: string
  naf: readonly string[]
  /** Filtre sur le nom (vitrage) ; absent = aucun filtre. */
  nameFilter?: RegExp
  /** Avertissement affiché sous les résultats. */
  note?: string
}

export const TARGETS: Record<ProspectTarget, TargetDefinition> = {
  garages: { key: "garages", label: "Garages", naf: ["45.20A", "45.20B"] },
  dealers: { key: "dealers", label: "Revendeurs", naf: ["45.11Z"] },
  rentals: { key: "rentals", label: "Loueurs", naf: ["77.11A", "77.11B"] },
  inspection: { key: "inspection", label: "Contrôle technique", naf: ["71.20A"] },
  glass: {
    key: "glass",
    label: "Vitrage",
    naf: ["45.20A"],
    nameFilter: /vitr|glass|pare[\s-]?brise|carglass|mondial pare/i,
    note: "Aucun code d'activité dédié au vitrage : résultats repérés d'après le nom, liste approximative.",
  },
  fleets: { key: "fleets", label: "Flottes", naf: ["43.21A", "43.22A", "78.20Z", "66.22Z", "68.31Z", "86.21Z"] },
  taxis: {
    key: "taxis",
    label: "VTC et taxis",
    naf: ["49.32Z"],
    note: "Beaucoup de chauffeurs sont des entrepreneurs individuels non visibles dans l'annuaire public.",
  },
}

export function isProspectTarget(v: unknown): v is ProspectTarget {
  return typeof v === "string" && (PROSPECT_TARGETS as readonly string[]).includes(v)
}

/** Rayons proposés (km). 50 = maximum de l'API Recherche d'entreprises. */
export const SEARCH_RADII = [5, 10, 25, 50] as const
export type SearchRadius = (typeof SEARCH_RADII)[number]

export function isSearchRadius(v: unknown): v is SearchRadius {
  return typeof v === "number" && (SEARCH_RADII as readonly number[]).includes(v)
}

/** Limite technique de recherches (valeur à confirmer par Clément). */
export const SEARCHES_PER_HOUR = 30
/** Durée de conservation des résultats (cache). */
export const SEARCH_CACHE_HOURS = 24
