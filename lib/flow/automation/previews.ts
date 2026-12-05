/**
 * L136 — « Voir le message » : le texte produit par les MÊMES fonctions que
 * l'envoi, avec un prénom d'exemple. Aucun jeton réel : les liens personnels
 * (gestion du rendez-vous, désinscription) sont remplacés par un exemple.
 */
import { humanReservationUrl } from "@/lib/admin/public-link"
import { formatInTenantTimeZone, tenantLocalToInstant } from "@/lib/notifications/schedule"
import { getFlowPack } from "@/lib/flow/pack"
import { followupMessage, weatherMessage } from "./messages"
import { getAutomationPack } from "./pack"
import { addDaysYmd, todayInTz } from "./rules"

const SAMPLE_NAME = "Marc"
const SAMPLE_LINK = "[lien]"
const SAMPLE_UNSUBSCRIBE = "[lien de désinscription]"

export function buildClientPreviews(input: {
  company: { name: string; slug: string; timezone: string }
  serviceName?: string | null
  now?: Date
  /** Rendez-vous d'exemple (défaut : dans deux jours à 10 h). */
  visit?: { date: string; time: string }
}): { weather: string; followup: string } {
  const { company } = input
  const tz = company.timezone
  const visit = input.visit ?? { date: addDaysYmd(todayInTz(input.now ?? new Date(), tz), 2), time: "10:00" }
  const start = tenantLocalToInstant(visit.date, visit.time, tz) ?? new Date()
  // Même mise en forme que l'envoi (send.ts).
  const whenLabel = formatInTenantTimeZone(start, tz, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: tz })
  const bookingUrl = humanReservationUrl(company.slug, process.env.NEXT_PUBLIC_ROOT_DOMAIN)
  return {
    weather: weatherMessage({ name: SAMPLE_NAME, companyName: company.name, kind: "rain", whenLabel, manageUrl: SAMPLE_LINK, bookingUrl }).text,
    followup: followupMessage({
      name: SAMPLE_NAME,
      companyName: company.name,
      serviceName: input.serviceName || getAutomationPack().explain.previewService,
      bookingUrl,
      unsubscribeUrl: SAMPLE_UNSUBSCRIBE,
    }).text,
  }
}

/** SMS reçu par le pro pour le point après prestation. */
export function buildCheckinPreview(): string {
  return getFlowPack().calls.sms.checkin(1, SAMPLE_LINK)
}
