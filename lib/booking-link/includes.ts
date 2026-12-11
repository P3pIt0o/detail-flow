/**
 * L157 — Fonctions PURES d'affichage de la page du lien : éléments « inclus »
 * tirés de la description d'une prestation, et numéro de téléphone lisible.
 * Aucun accès base, aucun calcul de prix.
 */

/** Nombre d'éléments inclus visibles avant « + N autres inclus ». */
export const VISIBLE_INCLUDES = 3

/**
 * Découpe une description en éléments : sur « ✓ » / « ✔ », sur un « + » en début
 * de ligne et sur les retours à la ligne. Espaces multiples réduits, vides ignorés.
 * Sans séparateur : un seul élément (la description entière).
 */
export function splitIncludes(description: string | null | undefined): string[] {
  return splitDescription(description).includes
}

const CHECK = /[✓✔✅]️?/
const CROSS = /[❌✗✘✕✖]/
// Début de ligne saisi par le detailer : coche, puce ou « + » suivi d'un espace.
const LIST_LINE = /^(?:[✓✔✅]|[•*·▪‣◦]|[-–—](?!\d)|\+(?=\s|$))/
const LEADING_BULLET = /^(?:[•*·▪‣◦]+|[-–—](?!\d)|\+(?=\s|$))\s*/

/**
 * Affiche la description telle que le detailer l'a saisie. Aucune interprétation des mots
 * (« option », « supplément », « exclu »…). Elle n'est découpée en liste (coches) que si
 * CHAQUE ligne commence par une coche ou une puce saisie par le detailer, sans croix.
 * Sinon : un seul élément de texte simple, sans coche. `exclusions` reste vide.
 */
export function splitDescription(description: string | null | undefined): { includes: string[]; exclusions: string[] } {
  const raw = description ?? ""
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (!lines.length) return { includes: [], exclusions: [] }
  const isList = !CROSS.test(raw) && lines.every((l) => LIST_LINE.test(l))
  if (!isList) return { includes: [lines.map((l) => l.replace(/\s+/g, " ")).join("\n")], exclusions: [] }
  const includes = lines
    .flatMap((l) => l.split(new RegExp(CHECK.source, "gu")))
    .map((s) => s.replace(/\s+/g, " ").trim().replace(LEADING_BULLET, "").trim())
    .filter(Boolean)
  return { includes, exclusions: [] }
}

/** Sépare les éléments visibles de ceux repliés dans « + N autres inclus ». */
export function summarizeIncludes(items: string[], max = VISIBLE_INCLUDES): { visible: string[]; hidden: string[] } {
  return { visible: items.slice(0, max), hidden: items.slice(max) }
}

/**
 * Numéro lisible (ex. +32 492 10 68 26). Seuls les indicatifs +32 (BE) et +33 (FR)
 * sont regroupés ; tout autre numéro garde son affichage d'origine. Le lien `tel:`
 * utilise toujours le numéro brut, jamais cette mise en forme.
 */
export function formatPhoneDisplay(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback
  const compact = raw.replace(/[\s.\-()]/g, "").replace(/^00/, "+")
  const pairs = (digits: string) => digits.match(/\d{2}/g)?.join(" ") ?? ""
  const be = /^\+32(\d{8,9})$/.exec(compact)
  if (be) {
    const n = be[1]
    return n.length === 9 ? `+32 ${n.slice(0, 3)} ${pairs(n.slice(3))}` : `+32 ${n.slice(0, 2)} ${pairs(n.slice(2))}`
  }
  const fr = /^\+33(\d{9})$/.exec(compact)
  if (fr) return `+33 ${fr[1][0]} ${pairs(fr[1].slice(1))}`
  return fallback
}
