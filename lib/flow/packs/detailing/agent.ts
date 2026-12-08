/**
 * L137 — Pack « detailing » du plan de la semaine : banque d'idées de prospection
 * et textes. Vouvoiement, phrases courtes, aucun montant (les prix viennent du
 * catalogue du pro).
 */
import type { AgentPack } from "@/lib/flow/agent/pack"
import { formatEuros } from "@/lib/flow/automation/rules"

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
      sentence: "Les entreprises trouvées avec « Chercher autour de moi » reçoivent un e-mail à votre nom, puis une relance 5 jours après. Leurs réponses arrivent dans votre boîte, que Flow ne lit pas : appuyez sur « Il m'a répondu » pour annuler la relance.",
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
      label: "Pluie et gel",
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
      label: "Après une prestation",
      sentence: "Après chaque prestation terminée, votre client reçoit une demande d'avis par e-mail.",
      knobLabel: "Envoi après la prestation",
      knobOption: (v) => `${v} h`,
    },
    plan: {
      label: "Objectif de la semaine",
      sentence: "Chaque lundi, Flow propose un objectif pour trouver des clients pros, dans « Clients pros ».",
      knobLabel: "Heure du lundi",
      knobOption: (v) => `${v} h`,
    },
  },
  goals: { business: "2 nouveaux clients pros", bookings: "2 rendez-vous de plus" },
  mission: {
    steps: (noun) => ({
      find: { title: `Trouver les ${noun} autour de vous`, next: `Lancez une recherche : je trouve les ${noun} autour de vous.` },
      contact: { title: "Les contacter par e-mail", next: "Validez l'envoi : les e-mails partent en semaine, de 9 h à 18 h." },
      relaunch: { title: "Relancer une seule fois, après 5 jours", next: "Je relance une seule fois, 5 jours après le premier e-mail, sauf si vous signalez une réponse." },
      answers: { title: "Suivre les réponses", next: "Notez chaque réponse en une touche : intéressé, pas intéressé ou à rappeler." },
      proposal: { title: "Faire votre proposition aux intéressés", next: "Copiez la proposition ci-dessous, puis fixez un rendez-vous depuis la fiche du prospect." },
      partner: { title: "Gagner un partenaire", next: "Passez le prospect en « Client » dans sa fiche : il rejoint vos clients pros." },
    }),
    noEmail: (n, noun) => `${plural(n, "prospect n'a", "prospects n'ont")} pas d'adresse e-mail publique (${noun} concernés) : appelez-les ou passez votre chemin.`,
    waitingApproval: (n) => `${plural(n, "e-mail attend", "e-mails attendent")} votre accord : rien ne part tant que vous n'avez pas appuyé sur « Envoyer ces e-mails ».`,
    prospectingOff: "La prospection est désactivée : rien ne part. Vous pouvez la réactiver dans vos réglages.",
    treated: (noun, nextCircle) =>
      nextCircle
        ? `Tous les ${noun} sont traités. Je vous propose maintenant de passer à ${nextCircle}.`
        : `Tous les ${noun} sont traités, et je n'ai pas d'autre cercle à vous proposer pour l'instant.`,
    proposal: ({ pitch, priceLine }) =>
      ["Bonjour,", `Merci pour votre réponse. Je peux ${pitch}.`, priceLine, "Quand seriez-vous disponible pour un premier rendez-vous ?"].filter(Boolean).join("\n"),
    answerLabels: { interested: "Intéressé", not_interested: "Pas intéressé", call_back: "À rappeler" },
  },
  results: {
    title: "Ce que Flow vous a rapporté ces 30 derniers jours",
    lines: (c) => {
      const out: string[] = []
      if (c.followupBookings > 0) {
        const amount = c.followupCents != null ? ` (${(c.followupCents / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} € de prestations)` : ""
        out.push(`${plural(c.followupBookings, "rendez-vous pris", "rendez-vous pris")} par des clients relancés${amount}`)
      }
      const euros = (cents: number) => `${(cents / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} €`
      if (c.gapBookings) out.push(`${plural(c.gapBookings, "rendez-vous pris", "rendez-vous pris")} après une offre de jour creux (${euros(c.gapCents ?? 0)} de prestations)`)
      if (c.productSavingCents) out.push(`${formatEuros(c.productSavingCents)} de produit économisés`)
      if (c.savedFromRain > 0) out.push(`${plural(c.savedFromRain, "rendez-vous sauvé", "rendez-vous sauvés")} de la pluie, décalés au lieu d'être annulés`)
      if (c.partners > 0) out.push(plural(c.partners, "partenaire pro gagné", "partenaires pros gagnés"))
      if (c.partnerMeetings > 0) out.push(plural(c.partnerMeetings, "rendez-vous avec un prospect pro", "rendez-vous avec des prospects pros"))
      if (c.priceChanges > 0) out.push(plural(c.priceChanges, "changement de prix accepté", "changements de prix acceptés"))
      return out
    },
    none: "Pas encore de résultat ce mois-ci.",
    suggest: (mission) => (mission ? `Le plus utile maintenant : ${mission}` : null),
  },
  digest: ({ contacted, contactedNoun, followups, posts, replies, next }) => {
    const items: Array<{ text: string; href: string }> = []
    const who = contacted > 1 ? `${contacted} ${contactedNoun ?? "prospects"}` : "1 prospect"
    if (contacted > 0) items.push({ text: `contacté ${who}`, href: "/admin/flow/reglages#envois" })
    if (followups > 0) items.push({ text: `relancé ${plural(followups, "client", "clients")}`, href: "/admin/flow/reglages#relances" })
    if (posts > 0) items.push({ text: `programmé ${plural(posts, "publication", "publications")}`, href: "/admin/flow/instagram" })
    const texts = items.map((i) => i.text)
    const list = texts.length > 1 ? `${texts.slice(0, -1).join(", ")} et ${texts[texts.length - 1]}` : texts[0]
    const answered = replies.map((name) => ({ text: `${name} vous a répondu`, href: "/admin/flow/reglages#envois" }))
    if (!list && answered.length === 0) {
      return { sentence: null, items: next ? [{ text: `Prochaine action de la semaine : ${next}`, href: "/admin/flow/clients-pros#plan" }] : [] }
    }
    const sentence = [list ? `Cette nuit, j'ai ${list}.` : null, ...answered.map((a) => `${a.text}.`)].filter(Boolean).join(" ")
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
  review: ({ sent, relaunched = 0, target, replies, meetings, clients, next }) => {
    const none = relaunched > 0 ? plural(relaunched, "relance de prospection envoyée", "relances de prospection envoyées") : "aucun e-mail de prospection envoyé"
    const done = sent > 1 ? `${sent} ${target ?? "contacts"} contactés` : sent === 1 ? "1 prospect contacté" : none
    const parts = [done, plural(replies, "réponse", "réponses"), `${meetings} rendez-vous`]
    if (clients > 0) parts.push(plural(clients, "client gagné", "clients gagnés"))
    const after = next ? ` La semaine prochaine j'essaie ${next}.` : " La semaine prochaine, je reprends ce qui a marché."
    return `Cette semaine : ${parts.join(", ")}.${after}`
  },
}
