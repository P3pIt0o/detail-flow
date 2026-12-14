/**
 * L179 — Étape « premier client » (fichier PUR). Les textes vivent dans `content/formation/premier-client.json`.
 * Rien n'est envoyé par DetailFlow : le detailer contacte depuis sa messagerie et saisit les réponses reçues.
 */
import content from "@/content/formation/premier-client.json"

export const FIRST_CLIENT = content
export const MAX_COMPANIES = 20
export const MAX_COMPANY_NAME = 80

/** Une entreprise par ligne ; lignes vides ignorées. */
export function companyLines(text: string): string[] {
  return text.split("\n").map((l) => l.trim()).filter(Boolean)
}

/** Répartition par tiers : l'entreprise n° i reçoit l'objet i modulo 3. */
export function companiesOfSubject(companies: readonly string[], subject: number): string[] {
  return companies.filter((_, i) => i % 3 === subject)
}

/** Un objet n'a pas plus de réponses que d'entreprises dans son tiers. */
export function capReplies(companies: number, replies: readonly number[]): number[] {
  return replies.map((n, i) => Math.min(n, Math.floor((companies - i + 2) / 3)))
}

/** Objet qui a le plus de réponses saisies ; zéro ou égalité : aucun. */
export function bestSubject(replies: readonly number[]): number | null {
  const max = Math.max(...replies)
  const first = replies.indexOf(max)
  return max > 0 && replies.lastIndexOf(max) === first ? first : null
}
