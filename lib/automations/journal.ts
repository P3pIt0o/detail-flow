/** L91 — Phrases du journal par client (fichier PUR). */
import type { AutomationType } from "./rules"

const WHAT: Record<AutomationType, string> = {
  maintenance: "Rappel d'entretien",
  quote: "Relance de devis",
  inactive: "Relance de client inactif",
  thanks: "Remerciement",
}

const REASONS: Record<string, string> = {
  opted_out: "client désinscrit",
  no_longer_relevant: "plus d'actualité",
  recent_message: "un message automatique a déjà été envoyé il y a moins de 30 jours",
  no_contact: "aucun contact utilisable",
}

/** Ex. « Rappel d'entretien envoyé le 12 mars par SMS ». */
export function journalLine(
  entry: { type: AutomationType; status: string; channel: string | null; reason?: string | null; at: Date },
  timeZone: string,
): string {
  const what = WHAT[entry.type]
  const feminine = entry.type === "quote" || entry.type === "inactive"
  const day = entry.at.toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone })
  const by = entry.channel === "sms" ? " par SMS" : entry.channel === "email" ? " par e-mail" : ""
  if (entry.status === "sent") return `${what} ${feminine ? "envoyée" : "envoyé"} le ${day}${by}`
  if (entry.status === "failed") return `${what} : l'envoi a échoué le ${day}`
  if (entry.status === "dismissed") return `${what} ${feminine ? "non envoyée" : "non envoyé"} : ${REASONS[entry.reason ?? ""] ?? "plus d'actualité"}`
  if (entry.status === "proposed") return `${what} : en attente de votre accord`
  return `${what} ${feminine ? "prévue" : "prévu"}`
}
