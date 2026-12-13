/**
 * L121 — étapes du suivi des prospects pros (fichier PUR, importable partout).
 * Textes d'écran : « prospects », « étapes », « suivi » (jamais lead, pipeline, CRM).
 */

export const PROSPECT_STAGES = ["to_contact", "contacted", "interested", "quote_sent", "client"] as const
export type ProspectStage = (typeof PROSPECT_STAGES)[number]

export const STAGE_LABELS: Record<ProspectStage, string> = {
  to_contact: "À contacter",
  contacted: "Contacté",
  interested: "Intéressé",
  quote_sent: "Devis envoyé",
  client: "Client",
}

export function isProspectStage(v: unknown): v is ProspectStage {
  return typeof v === "string" && (PROSPECT_STAGES as readonly string[]).includes(v)
}

/** Relance e-mail après devis : délai en jours (décision : 7 par défaut, de 2 à 30). */
export const FOLLOWUP_DEFAULT_DAYS = 7
export const FOLLOWUP_MIN_DAYS = 2
export const FOLLOWUP_MAX_DAYS = 30
/** Jamais plus d'une relance e-mail au même prospect sur cette durée. */
export const FOLLOWUP_MIN_DAYS_BETWEEN = 30

export function isFollowupDelay(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= FOLLOWUP_MIN_DAYS && v <= FOLLOWUP_MAX_DAYS
}

/** Texte prérempli de la relance (modifiable par le detailer avant d'activer). */
export function defaultFollowupMessage(companyName: string): string {
  const signature = companyName.trim() || "L'équipe"
  return [
    "Bonjour,",
    "",
    "Je reviens vers vous au sujet du devis que je vous ai envoyé. Avez-vous pu le consulter ?",
    "Je reste disponible pour en parler ou l'adapter à vos besoins.",
    "",
    "Bien cordialement,",
    signature,
  ].join("\n")
}

export type FollowupView = { label: string; tone: "muted" | "info" | "ok" | "warn" }

/** Libellé de l'état de la relance pour la fiche prospect. */
export function followupStatusLabel(status: string | null, dueAt: Date | null, reason: string | null): FollowupView | null {
  if (status === "pending" && dueAt) {
    return { label: `Relance prévue le ${dueAt.toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" })}`, tone: "info" }
  }
  if (status === "sending") return { label: "Relance en cours d'envoi", tone: "info" }
  if (status === "sent") return { label: "Relance envoyée", tone: "ok" }
  if (status === "failed") return { label: "La relance n'a pas pu partir. Elle ne sera pas renvoyée.", tone: "warn" }
  if (status === "cancelled") {
    if (reason === "opted_out") return { label: "Ce contact ne souhaite plus recevoir d'e-mails : aucune relance.", tone: "warn" }
    if (reason === "recent_followup") return { label: "Une relance a déjà été envoyée il y a moins de 30 jours.", tone: "muted" }
    return { label: "Relance annulée", tone: "muted" }
  }
  return null
}
