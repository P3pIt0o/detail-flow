/** L137 — « Voir le message » : les VRAIS modèles d'envoi, remplis avec un exemple. Rien n'est envoyé. */
import { reviewRequestEmail, type BookingEmailData } from "@/lib/email/templates"
import { followupMessage, idleMessage, weatherMessage } from "@/lib/flow/automation/messages"
import { buildLibraryCaption } from "@/lib/flow/social/library"
import { getFlowSocialPack } from "@/lib/flow/social/pack"
import { renderOutreach } from "./outreach"
import { getAgentPack } from "./pack"
import { buildPlan, type ActionKind } from "./plan"
import type { AutomationKey } from "./settings"

export type Example = { text: string; html?: string }

export function automationExamples(input: { business: string; city: string | null; serviceName: string }): Record<AutomationKey, Example> {
  const pack = getAgentPack()
  const client = { name: "Camille Martin", companyName: input.business, bookingUrl: "(votre lien de réservation)", unsubscribeUrl: "(lien de désinscription)" }
  const first = pack.angles.find((a) => a.pitch)
  const pitch = first?.pitch ?? ""
  const mail = (followUp: boolean) => {
    const m = pack.outreach({ business: input.business, city: input.city, pitch, followUp })
    return [`Objet : ${m.subject}`, ...m.lines].join("\n")
  }
  // Rendu réel de l'envoi : signature, adresse et lien de désinscription compris.
  const prospectHtml = [1, 2]
    .map((step) => renderOutreach({ business: input.business, address: "(votre adresse)", city: input.city, angle: first?.key ?? "", step }, "#").html)
    .join("<hr>")
  const review = reviewRequestEmail(
    { businessName: input.business, customerName: client.name } as BookingEmailData,
    { reviewUrl: "https://example.com/avis", optOutUrl: "https://example.com/stop" },
  )
  const kinds = new Set<ActionKind>(["prospect", "manual", "followups", "reviews", "instagram"])
  const plan = buildPlan([], { kinds, catalog: [], now: new Date() }, pack)
  return {
    prospecting: { text: `${mail(false)}\n\nRelance 5 jours après :\n${mail(true)}`, html: prospectHtml },
    followups: {
      text: `${followupMessage({ ...client, serviceName: input.serviceName }).text}\n\nClient pas revenu :\n${idleMessage(client).text}`,
    },
    weather: {
      text: weatherMessage({
        ...client,
        kind: "rain",
        whenLabel: "jeudi à 10:00",
        manageUrl: null,
        reschedule: { url: "(lien pour choisir)", slotLabels: ["vendredi à 09:00", "lundi à 14:00"] },
      }).text,
    },
    instagram: {
      text: buildLibraryCaption(getFlowSocialPack().library, { serviceName: input.serviceName, city: input.city, recentCaptions: [] }).caption,
    },
    reviews: { text: `Objet : ${review.subject}`, html: review.html },
    plan: { text: ["Voici mon plan pour cette semaine", `Objectif : ${plan.goal}`, ...plan.actions.map((a) => `- ${a.title}`)].join("\n") },
  }
}
