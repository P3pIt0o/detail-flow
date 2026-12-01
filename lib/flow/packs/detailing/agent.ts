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
      pitch: "préparer vos véhicules avant vente ou restitution, intérieur et extérieur",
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
      pitch: "remettre en état vos véhicules entre deux locations",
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
      pitch: "préparer vos véhicules avant leur livraison au client",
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
      pitch: "entretenir vos véhicules de service sur place",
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
      pitch: "préparer vos voitures avant la vente, intérieur et extérieur",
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
  rows: {
    prospecting: {
      label: "Prospection par e-mail",
      sentence: "Des entreprises près de chez vous reçoivent un e-mail à votre nom, puis une relance 5 jours après. Leurs réponses arrivent dans votre boîte.",
      knobLabel: "E-mails par jour",
      knobOption: (v) => String(v),
    },
    followups: {
      label: "Relances clients",
      sentence: "Vos clients reçoivent un rappel d'entretien, ou des nouvelles après une longue absence, par SMS ou e-mail.",
      knobLabel: "Client absent depuis",
      knobOption: (v) => `${v} mois`,
    },
    weather: {
      label: "Météo et décalage",
      sentence: "La veille d'une pluie forte ou d'un gel, votre client reçoit des créneaux libres à choisir, par SMS ou e-mail.",
      knobLabel: "Créneaux proposés",
      knobOption: (v) => String(v),
    },
    instagram: {
      label: "Publications Instagram",
      sentence: "Une photo « après » d'une de vos prestations est publiée sur votre compte Instagram, une fois par semaine au plus.",
      knobLabel: "Jour de publication",
      knobOption: (v) => ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"][v - 1],
    },
    reviews: {
      label: "Demandes d'avis",
      sentence: "Après chaque prestation terminée, votre client reçoit une demande d'avis par e-mail.",
      knobLabel: "Envoi après la prestation",
      knobOption: (v) => `${v} h`,
    },
    plan: {
      label: "Plan de la semaine",
      sentence: "Chaque lundi, vous recevez ici le plan de prospection de la semaine.",
      knobLabel: "Heure du lundi",
      knobOption: (v) => `${v} h`,
    },
  },
  examples: {
    reviews: "Après sa prestation, votre client reçoit votre demande d'avis avec le lien vers votre fiche et un lien pour ne plus en recevoir.",
    instagram: "La légende est écrite à partir de la prestation publiée. Vous la retrouvez dans le suivi Instagram avant sa mise en ligne.",
    plan: "Voici mon plan pour cette semaine, avec un objectif, les actions et une nouvelle idée.",
  },
  goals: { business: "2 nouveaux clients pros", bookings: "2 rendez-vous de plus" },
  digest: ({ contacted, followups, posts, replies, next }) => {
    const items: Array<{ text: string; href: string }> = []
    if (contacted > 0) items.push({ text: `contacté ${plural(contacted, "prospect", "prospects")}`, href: "/admin/flow/reglages#envois" })
    if (followups > 0) items.push({ text: `relancé ${plural(followups, "client", "clients")}`, href: "/admin/clients" })
    if (posts > 0) items.push({ text: `programmé ${plural(posts, "publication", "publications")}`, href: "/admin/flow/instagram" })
    const texts = items.map((i) => i.text)
    const list = texts.length > 1 ? `${texts.slice(0, -1).join(", ")} et ${texts[texts.length - 1]}` : texts[0]
    const answered = replies.map((name) => ({ text: `${name} vous a répondu`, href: "/admin/flow/reglages#envois" }))
    if (!list && answered.length === 0) {
      return { sentence: null, items: next ? [{ text: `Prochaine action de votre plan : ${next}`, href: "/admin/flow#plan" }] : [] }
    }
    const sentence = [list ? `Depuis hier, j'ai ${list}.` : null, ...answered.map((a) => `${a.text}.`)].filter(Boolean).join(" ")
    return { sentence, items: [...items, ...answered] }
  },
  outreach: ({ business, city, pitch, followUp }) => {
    const at = city ? ` à ${city}` : ""
    return followUp
      ? {
          subject: `Re : vos véhicules — ${business}`,
          lines: [
            "Bonjour,",
            `Je me permets de revenir vers vous : je peux ${pitch}.`,
            "Si le sujet vous intéresse, répondez simplement à cet e-mail. Sinon, je ne vous relancerai plus.",
            `Bien cordialement, ${business}`,
          ],
        }
      : {
          subject: `Vos véhicules : une proposition de ${business}`,
          lines: [
            "Bonjour,",
            `Je suis ${business}${at}. Je peux ${pitch}.`,
            "Seriez-vous disponible pour en parler ? Répondez simplement à cet e-mail.",
            `Bien cordialement, ${business}`,
          ],
        }
  },
  priceLine: (service, price, from) => `Chez vous, « ${service} » : ${from ? "à partir de " : ""}${price}.`,
  review: ({ sent, target, replies, meetings, clients, next }) => {
    const done = sent > 1 ? `${sent} ${target ?? "contacts"} contactés` : sent === 1 ? "1 prospect contacté" : "aucun e-mail de prospection envoyé"
    const parts = [done, plural(replies, "réponse", "réponses"), `${meetings} rendez-vous`]
    if (clients > 0) parts.push(plural(clients, "client gagné", "clients gagnés"))
    const after = next ? ` La semaine prochaine j'essaie ${next}.` : " La semaine prochaine, je reprends ce qui a marché."
    return `Cette semaine : ${parts.join(", ")}.${after}`
  },
}
