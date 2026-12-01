/** L143 — Guide du detailer : fonctions pures sur le fichier du pack métier (aucune donnée de tenant). */

export type GuideType = { type: string; outils: string[]; produits: string[]; conseils: string[] }
export type GuideData = { messages_analyses: number; formulation: string; types_de_nettoyage: GuideType[] }
export type GuideTexts = {
  title: string
  intro: string
  searchLabel: string
  searchButton: string
  noResult: string
  soon: string
  back: string
  tools: string
  products: string
  productsNote: string
  tips: string
  pricing: string
  manufacturer: string
  seeGuide: string
}
export type FlowGuide = { data: GuideData; texts: GuideTexts }

const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

export const slugOf = (name: string) => norm(name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

export const findType = (data: GuideData, slug: string) => data.types_de_nettoyage.find((t) => slugOf(t.type) === slug)

export function searchTypes(data: GuideData, q: string): GuideType[] {
  const words = norm(q).split(/\s+/).filter(Boolean)
  return data.types_de_nettoyage.filter((t) => {
    const hay = norm([t.type, ...t.outils, ...t.produits, ...t.conseils].join(" "))
    return words.every((w) => hay.includes(w))
  })
}

/** Conseils tarifaires du fichier (ils parlent de facturer) : jamais de montant ajouté. */
export const pricingTips = (t: GuideType) => t.conseils.filter((c) => /factur/i.test(c))

/** « plus de 12 000 » : arrondi au millier inférieur, lu dans le fichier ; rien sous 1 000. */
export function credibilityLine(n: number): string | null {
  const k = Math.floor(n / 1000) * 1000
  if (!(k >= 1000)) return null
  return `Ce guide s'appuie sur plus de ${String(k).replace(/\B(?=(\d{3})+$)/g, " ")} échanges réels entre detailers professionnels.`
}

/** Thème d'un conseil de « Bonnes pratiques » → type du guide. */
const THEME_TYPE: Record<string, string> = {
  poils: "Poils d'animaux",
  moquettes: "Sièges en tissu et moquettes",
  textiles: "Sièges en tissu et moquettes",
  odeurs: "Odeurs",
  cuir: "Cuir",
  jantes: "Jantes et pneus",
  plastiques: "Plastiques et tableau de bord",
  interieur: "Ordre de travail intérieur",
  polissage: "Polissage",
  ceramique: "Protection et céramique",
  exterieur: "Lavage extérieur",
  materiel: "Matériel de base pour débuter",
}

export function guideSlugForTheme(data: GuideData, theme: string): string | null {
  const name = THEME_TYPE[theme]
  const slug = name ? slugOf(name) : null
  return slug && findType(data, slug) ? slug : null
}
