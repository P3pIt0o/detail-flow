import { formatDuration } from "@/lib/format"
import type { BilanKey, Encouragement, PriceFinding, SimpleFinding } from "../../bilans/model"

/**
 * L141 — Textes des bilans, pack « detailing ». Vouvoiement ; chaque phrase cite
 * le chiffre du pro qui la justifie, arrondi à l'euro ; aucun montant inventé.
 */

const euroFormat = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 })
const euros = (cents: number) => euroFormat.format(Math.round(cents / 100))
const s = (n: number, one: string, many: string) => (n > 1 ? many : one)
const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"]

export const detailingBilans = {
  euros,
  titles: {
    prices: "Mes prix",
    booking_page: "Ma page de réservation",
    reviews: "Mes avis",
    agenda: "Mon agenda",
    followups: "Mes clients à relancer",
  } satisfies Record<BilanKey, string>,
  pricesIntro: "Flow peut vérifier vos prix et vos durées.",
  pricesButton: "Vérifier mes prix",
  proposed: (title: string) => `Flow vous propose aussi un bilan : ${title.toLowerCase()}.`,
  open: "Voir le bilan",
  nothing: "Rien à changer d'après vos chiffres pour le moment.",
  notEnough:
    "Je n'ai pas encore assez de prestations mesurées pour juger vos durées et vos taux horaires (il en faut 3 par prestation). Notez le temps réellement passé après chaque visite.",
  price(f: PriceFinding): string {
    switch (f.kind) {
      case "duration":
        return `${f.serviceName} : durée prévue ${formatDuration(f.planned)}, vous y passez ${formatDuration(f.real)} en moyenne sur ${f.count} visites mesurées.`
      case "rate":
        return `${f.serviceName} vous rapporte ${euros(f.rateCents)} de l'heure, vos autres prestations ${euros(f.otherRateCents)}.`
      case "demand":
        return `${f.serviceName} : chacun de vos jours ouverts a été réservé et cette prestation est revenue chacune des ${f.weeks} dernières semaines. Une hausse prudente est possible.`
      case "region":
        return `${f.serviceName} : votre prix de départ est de ${euros(f.mineCents)}, la médiane de votre région est d'environ ${euros(f.medianCents)} (écart d'environ ${euros(Math.abs(f.medianCents - f.mineCents))}).`
      case "option":
        return `${f.count} visites avec poils ou sable sans option facturée sur les 6 derniers mois. Proposer une option ?`
    }
  },
  priceCta: { region: "Voir mes prestations", option: "Ouvrir les options" },
  simple(f: SimpleFinding): { text: string; cta: string } {
    const n = f.count
    switch (f.key) {
      case "photos":
        return { text: `${n} ${s(n, "prestation sans photo", "prestations sans photo")}.`, cta: "Corriger" }
      case "description":
        return { text: `${n} ${s(n, "prestation sans description", "prestations sans description")}.`, cta: "Corriger" }
      case "price":
        return { text: `${n} ${s(n, "prestation sans prix « dès »", "prestations sans prix « dès »")}.`, cta: "Corriger" }
      case "deposit":
        return { text: "Aucun acompte n'est demandé à la réservation.", cta: "Corriger" }
      case "reviews":
        return { text: `${n} ${s(n, "visite terminée", "visites terminées")} depuis 30 jours sans demande d'avis.`, cta: "Préparer les demandes" }
      case "agenda":
        return { text: `Aucune réservation le ${DAYS[f.weekday ?? 0]} sur les ${n} dernières semaines.`, cta: "Créer une offre jours calmes" }
      case "followups":
        return { text: `${n} ${s(n, "client sans visite", "clients sans visite")} depuis plus de 3 mois, sans rendez-vous prévu.`, cta: "Préparer les relances" }
    }
  },
  encouragement(e: Encouragement): string | null {
    if (!e) return null
    return e.kind === "returning"
      ? `Votre taux de retour : ${e.returning} ${s(e.returning, "client", "clients")} sur ${e.clients} ${s(e.returning, "revient", "reviennent")}.`
      : `${e.completed} ${s(e.completed, "prestation terminée", "prestations terminées")} à ce jour.`
  },
}
