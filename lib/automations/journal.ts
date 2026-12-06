/** L91 — Phrases du journal par client (fichier PUR). */
import type { AutomationType } from "./rules"

const WHAT: Record<AutomationType, string> = {
  maintenance: "Rappel d'entretien",
  quote: "Relance de devis",
  inactive: "Relance de client inactif",
  thanks: "Remerciement",
}

/** Ex. « Rappel d'entretien envoyé le 12 mars par SMS ». */
export function journalLine(entry: { type: AutomationType; status: string; channel: string | null; at: Date }, timeZone: string): string {
  const what = WHAT[entry.type]
  const feminine = entry.type === "maintenance" ? false : entry.type === "thanks" ? false : true
  const day = entry.at.toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone })
  const by = entry.channel === "sms" ? " par SMS" : entry.channel === "email" ? " par e-mail" : ""
  if (entry.status === "sent") return `${what} ${feminine ? "envoyée" : "envoyé"} le ${day}${by}`
  if (entry.status === "failed") return `${what} : l'envoi a échoué le ${day}`
  return `${what} prévu${feminine ? "e" : ""}`
}
