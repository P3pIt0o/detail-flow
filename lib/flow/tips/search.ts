/**
 * L155 — Recherche tolérante (pure, neutre) : sans accents ni casse, mots entiers ou
 * débuts de mot, une faute tolérée (distance 1) pour les mots de 5 lettres ou plus.
 * Plusieurs mots : tous requis.
 */
import { normText } from "./model"

const tokens = (s: string) => normText(s).split(/[^a-z0-9]+/).filter(Boolean)

/** Distance d'édition ≤ 1 (insertion, suppression, remplacement, ou lettres échangées). */
function withinOne(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)
  }
  const [long, short] = a.length > b.length ? [a, b] : [b, a]
  return long.slice(i + 1) === short.slice(i)
}

function wordMatches(token: string, w: string): boolean {
  if (token.startsWith(w)) return true
  if (w.length < 5) return false
  return withinOne(token, w) || withinOne(token.slice(0, w.length), w) || withinOne(token.slice(0, w.length + 1), w)
}

export function matchesQuery(text: string, q: string): boolean {
  const words = tokens(q)
  if (words.length === 0) return true
  const hay = tokens(text)
  return words.every((w) => hay.some((t) => wordMatches(t, w)))
}

/** Recherche vide : tout est conservé. */
export function searchItems<T>(items: readonly T[], q: string, textOf: (item: T) => string): T[] {
  return items.filter((it) => matchesQuery(textOf(it), q))
}
