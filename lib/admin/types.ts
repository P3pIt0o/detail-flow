/** Réservation résumée telle qu'affichée dans le calendrier admin. */
export type CalendarBooking = {
  id: number
  reference: string
  customerName: string
  date: string
  startTime: string
  endTime: string
  status: string
  totalCents: number
  totalDurationMin: number
  vehicles: number
}

/** L103 — créneaux libres d'un jour de l'agenda (calculés côté serveur) et raison s'il n'y en a aucun. */
export type AgendaDay = { slots: string[]; reason?: "closed" | "time_off" | "full" | "past" | "no_duration" }

/** L103 — données de l'agenda du pro, absentes des captures marketing. */
export type AgendaData = {
  /** Aujourd'hui dans le fuseau de l'entreprise. */
  today: string
  /** Fenêtre chargée (RDV et créneaux) : la navigation s'y arrête. */
  from: string
  to: string
  days: Record<string, AgendaDay>
  /** Texte « Mes disponibilités » ; null = aucune disponibilité. */
  myAvailability: string | null
}
