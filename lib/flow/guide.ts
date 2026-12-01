/** L143 — Guide du pack métier : fonctions pures sur le fichier du pack métier (aucune donnée de tenant). */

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
  /** Modèle avec {n} (millier inférieur). */
  credibility: string
}
/** `data` null = pack sans guide (« bientôt »). `themeTypes` : thème de Bonnes pratiques → nom du type. */
export type FlowGuide = { data: GuideData | null; texts: GuideTexts; themeTypes: Record<string, string> }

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
export function credibilityLine(n: number, template: string): string | null {
  const k = Math.floor(n / 1000) * 1000
  if (!(k >= 1000)) return null
  return template.replace("{n}", String(k).replace(/\B(?=(\d{3})+$)/g, " "))
}

/** Thème d'un conseil de « Bonnes pratiques » → slug du type du guide (null si aucun). */
export function guideSlugForTheme(guide: FlowGuide, theme: string): string | null {
  const name = guide.themeTypes[theme]
  const slug = name ? slugOf(name) : null
  return guide.data && slug && findType(guide.data, slug) ? slug : null
}
