/**
 * L137 — Pack « detailing » du plan de la semaine : banque d'idées de prospection
 * et textes. Vouvoiement, phrases courtes, aucun montant (les prix viennent du
 * catalogue du pro).
 */
import type { AgentPack } from "@/lib/flow/agent/pack"

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

export const detailingAgentPack: AgentPack = {
  angles: [
    // Actions de fond (jamais présentées comme une nouvelle idée).
    {
      key: "followups",
      kind: "followups",
      idea: false,
      title: "Relancer les clients à revoir (entretien, ou pas revenus depuis plusieurs mois)",
      gain: "Peut remplir vos créneaux libres.",
    },
    {
      key: "reviews",
      kind: "reviews",
      idea: false,
      title: "Demander un avis après chaque prestation terminée",
      gain: "Peut rassurer vos prochains clients.",
    },
    {
      key: "instagram",
      kind: "instagram",
      idea: false,
      title: "Publier une de vos plus belles réalisations sur Instagram",
      gain: "Peut vous faire connaître près de chez vous.",
    },
    // Banque d'idées de prospection, dans l'ordre de proposition.
    {
      key: "repair_shops",
      kind: "prospect",
      idea: true,
      category: "repair_shops",
      title: "Contacter des garages par e-mail",
      gain: "Peut vous apporter des préparations régulières avant restitution.",
      services: ["preparation", "complet", "integral"],
      noun: "garages",
      tryLabel: "les garages",
    },
    {
      key: "rentals",
      kind: "prospect",
      idea: true,
      category: "rentals",
      title: "Contacter des loueurs de véhicules par e-mail",
      gain: "Peut vous apporter des remises en état entre deux locations.",
      services: ["remise en etat", "preparation", "complet"],
      noun: "loueurs",
      tryLabel: "les loueurs",
    },
    {
      key: "dealerships",
      kind: "prospect",
      idea: true,
      category: "dealerships",
      title: "Contacter des concessions par e-mail",
      gain: "Peut vous apporter des préparations avant livraison.",
      services: ["livraison", "preparation", "complet"],
      noun: "concessions",
      tryLabel: "les concessions",
    },
    {
      key: "fleets",
      kind: "prospect",
      idea: true,
      category: "fleets",
      title: "Contacter des entreprises avec des véhicules de service",
      gain: "Peut vous apporter un entretien régulier sur place.",
      services: ["entretien", "lavage", "complet"],
      noun: "entreprises",
      tryLabel: "les flottes d'entreprise",
    },
    {
      key: "used_dealers",
      kind: "prospect",
      idea: true,
      category: "used_dealers",
      title: "Proposer la préparation avant vente aux revendeurs d'occasion",
      gain: "Peut vous apporter des préparations avant mise en vente.",
      services: ["preparation", "complet"],
      noun: "revendeurs",
      tryLabel: "les revendeurs d'occasion",
    },
    {
      key: "vtc",
      kind: "manual",
      idea: true,
      title: "Aller à la rencontre de chauffeurs VTC",
      gain: "Peut vous apporter des clients qui reviennent souvent.",
      services: ["interieur", "entretien"],
      tryLabel: "les chauffeurs VTC",
    },
    {
      key: "corporate_gifts",
      kind: "manual",
      idea: true,
      title: "Proposer des cartes cadeaux d'entreprise",
      gain: "Peut vous apporter des commandes groupées.",
      tryLabel: "les cartes cadeaux d'entreprise",
    },
    {
      key: "neighbour_shops",
      kind: "manual",
      idea: true,
      title: "Proposer un partenariat à des commerces voisins",
      gain: "Peut vous apporter des clients recommandés.",
      tryLabel: "les partenariats avec des commerces voisins",
    },
    {
      key: "season_offer",
      kind: "manual",
      idea: true,
      title: "Préparer une offre de saison pour vos anciens clients",
      gain: "Peut faire revenir des clients au bon moment.",
      tryLabel: "une offre de saison",
    },
  ],
  goals: { business: "2 nouveaux clients pros", bookings: "2 rendez-vous de plus" },
  priceLine: (service, price, from) => `Chez vous, « ${service} » : ${from ? "à partir de " : ""}${price}.`,
  review: ({ sent, target, replies, meetings, clients, next }) => {
    const done = sent > 0 ? `${sent} ${target ?? "contacts"} contactés` : "aucun e-mail de prospection envoyé"
    const parts = [done, plural(replies, "réponse", "réponses"), `${meetings} rendez-vous`]
    if (clients > 0) parts.push(plural(clients, "client gagné", "clients gagnés"))
    const after = next ? ` La semaine prochaine j'essaie ${next}.` : " La semaine prochaine, je reprends ce qui a marché."
    return `Cette semaine : ${parts.join(", ")}.${after}`
  },
}
