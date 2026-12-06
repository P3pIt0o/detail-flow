/** L137 — découpe la phrase du résumé autour de ses éléments cliquables (fichier PUR). */
export function linkSentence(sentence: string, items: Array<{ text: string; href: string }>): Array<{ text: string; href: string | null }> {
  const parts: Array<{ text: string; href: string | null }> = []
  let rest = sentence
  for (const item of items) {
    const at = rest.indexOf(item.text)
    if (at < 0) continue
    if (at > 0) parts.push({ text: rest.slice(0, at), href: null })
    parts.push({ text: item.text, href: item.href })
    rest = rest.slice(at + item.text.length)
  }
  if (rest) parts.push({ text: rest, href: null })
  return parts
}
