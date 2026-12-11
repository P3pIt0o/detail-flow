/**
 * L136 — Liste de clients abrégée. Fichier PUR : au plus 2 prénoms lisibles et le
 * nombre des autres ; la phrase affichée vient du pack.
 */
import { displayPersonName } from "@/lib/admin/person-name"

const SHOWN_MAX = 2
const CIVILITIES = /^(m|mr|mme|mlle)\.?$/i

/** Prénom lisible (2 lettres au moins, ni chiffre ni e-mail), sinon null. */
function readableFirstName(raw: string): string | null {
  const name = raw.trim()
  if (!name || name.includes("@")) return null
  const first = displayPersonName(name)
    .split(" ")
    .find((w) => !CIVILITIES.test(w))
  return first && /\p{L}{2}/u.test(first) && !/\d/.test(first) ? first : null
}

export function summarizeNames(names: string[]): { shown: string[]; others: number; total: number } {
  const shown = names
    .map(readableFirstName)
    .filter((n): n is string => n !== null)
    .slice(0, SHOWN_MAX)
  return { shown, others: names.length - shown.length, total: names.length }
}
