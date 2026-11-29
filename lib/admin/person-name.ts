/**
 * L117 — « Prénom Nom ». Le nom est un seul champ : seul un mot entièrement en
 * majuscules (2 lettres ou plus) est reconnu comme nom de famille.
 * shortcut: « Coatanea Yann » sans majuscules reste tel quel ; il faudrait un champ « Prénom » en base.
 */
const isSurname = (word: string) => /\p{L}.*\p{L}/u.test(word) && word === word.toLocaleUpperCase("fr-FR")

/** Raison sociale : jamais réordonnée. shortcut: les autres sigles (« BMW Toulouse ») le sont encore. */
const LEGAL_FORMS = new Set(["SARL", "SAS", "SASU", "EURL", "SCI", "SNC", "EI"])

export function displayPersonName(raw: string): string {
  const words = raw.trim().split(/\s+/)
  if (words.some((w) => LEGAL_FORMS.has(w))) return words.join(" ")
  const surname = words.filter(isSurname)
  const rest = words.filter((w) => !isSurname(w))
  // Une initiale seule (« J DUPONT ») ne dit rien de l'ordre : on garde la saisie.
  const reorder = surname.length > 0 && rest.some((w) => /\p{L}{2}/u.test(w))
  return (reorder ? [...rest, ...surname] : words).join(" ")
}

/** Prénom pour « Bonjour … » ; null si vide ou e-mail (jamais de prénom inventé). */
export function firstNameOf(raw: string | null | undefined): string | null {
  const name = (raw ?? "").trim()
  return name && !name.includes("@") ? displayPersonName(name).split(" ")[0] : null
}
