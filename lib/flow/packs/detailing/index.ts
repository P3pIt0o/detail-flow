import { summarizeNames } from "../../client-names"
import type { FlowPack } from "../../pack"

/**
 * L125 — Pack métier « detailing » de Flow : TOUS les textes propres au métier
 * (questions, angles de prospection, messages, aides par écran). Vouvoiement,
 * phrases courtes. Les messages sont envoyés À LA MAIN par le pro (rien
 * d'automatique) et ne contiennent aucune donnée sensible.
 */

const near = (city: string | null) => (city ? ` près de ${city}` : " près de chez moi")

/** « Julie, Paul et 1 autre » ; aucun nom lisible : « vos 3 derniers clients ». */
const names = (list: string[]) => {
  const { shown, others, total } = summarizeNames(list)
  if (shown.length === 0) return total > 1 ? `vos ${total} derniers clients` : "votre dernier client"
  if (others > 0) return `${shown.join(", ")} et ${others} autre${others > 1 ? "s" : ""}`
  return shown.join(" et ")
}

export const detailingPack: FlowPack = {
  id: "detailing",
  intro: "Je prépare votre semaine et vos prochaines actions pour trouver des clients.",

  stages: {
    starting: "Je démarre (moins de 6 mois)",
    regular: "J'ai déjà des clients réguliers",
    growing: "Je veux grossir (équipe, 2e véhicule)",
  },

  blockers: {
    find_clients: "Trouver des clients",
    pricing: "Fixer mes prix",
    no_shows: "Les clients qui ne viennent pas",
    phone_time: "Le temps passé au téléphone et en messages",
    reviews: "Les avis Google",
    admin: "L'administratif (factures, relances)",
  },

  channels: {
    partners: "Garages, loueurs et concessions autour de moi",
    companies: "Entreprises avec des véhicules de service",
    google: "Ma fiche Google et les avis",
    instagram: "Instagram local",
    linkedin: "LinkedIn",
    word_of_mouth: "Bouche-à-oreille et recommandations",
  },

  permissions: {
    suggestions: { label: "Propositions", does: "Je vous suggère des actions. Je ne fais rien sans vous." },
    followups: { label: "Relances et rappels clients", does: "Je prépare les messages. C'est vous qui les envoyez." },
    prospecting: { label: "Prospection", does: "Je prépare les cibles et les messages. Je n'envoie rien." },
    reviews: { label: "Avis Google", does: "Je prépare la demande d'avis. Je ne publie et ne réponds rien." },
    prospect_emails: {
      label: "E-mails de prospection",
      does: "Flow ne lira qu'une adresse ou un dossier réservé à la prospection, jamais le reste de votre boîte.",
    },
    social: { label: "Réseaux sociaux", does: "Je préparerai vos publications. Rien n'est publié sans vous." },
  },

  firstService: { name: "Lavage intérieur et extérieur", durationMin: 120 },

  home: {
    hello: (firstName) => (firstName ? `Bonjour ${firstName}` : "Bonjour"),
    sayActions: "Voici ce que je vous propose aujourd'hui.",
    sayNothing: "Tout est à jour. Je vous préviens dès qu'il y a quelque chose.",
    whyNew: "Nouveau aujourd'hui",
    nothingNew: "Rien de nouveau aujourd'hui",
    modeLabel: { auto: "Automatique", ask: "Me demande avant", off: "Arrêté" },
    badge: { auto: "Automatique", ask: "Me demande", off: "Arrêté", soon: "Bientôt" },
    page: {
      thisWeek: "Cette semaine",
      todo: "À faire maintenant",
      planTitle: (done, total) => `Objectif de la semaine · ${done} sur ${total}`,
      missions: "Clients pros",
      ideas: "Idées de Flow",
      settings: "Réglages",
    },
    weekDone: {
      title: "Cette semaine, Flow a travaillé pour vous",
      line: {
        reviews: (n) => (n > 1 ? `${n} demandes d'avis envoyées` : "1 demande d'avis envoyée"),
        followups: (n) => (n > 1 ? `${n} clients relancés` : "1 client relancé"),
        emails: (n) => (n > 1 ? `${n} e-mails de prospection envoyés` : "1 e-mail de prospection envoyé"),
        rain: (n) => (n > 1 ? `${n} rendez-vous décalés à cause de la pluie` : "1 rendez-vous décalé à cause de la pluie"),
        posts: (n) => (n > 1 ? `${n} publications Instagram` : "1 publication Instagram"),
      },
      tile: { reviews: "Avis demandés", followups: "Clients relancés", emails: "E-mails envoyés", rain: "Rendez-vous décalés", posts: "Publications" },
    },
    sayReadOnly: "Mes propositions sont réservées au responsable de l'entreprise.",
    tagline: "Flow travaille pour vous : clients pros, relances, Instagram.",
    later: "Pas maintenant",
    send: "Envoyer",
    see: "Voir",
    publish: "Préparer",
    authorize: "Autoriser",
    gains: {
      followup: "Un client relancé revient plus souvent.",
      weather: "Vous évitez un rendez-vous gâché par la météo.",
      checkin: "Vos clients contents laissent un avis et reprennent rendez-vous.",
      instagram: "Une photo avant / après donne envie de réserver.",
    },
    instagramExplain:
      "Les personnes qui vous suivent sur Instagram voient vos photos, publiées sur votre compte seulement quand vous le décidez.",
    sent: "Message envoyé",
    gone: "Ce message n'est plus disponible.",
    checkin: (count) => ({
      title: count > 1 ? `Faire le point sur ${count} prestations` : "Faire le point sur 1 prestation",
      detail: "Quelques questions rapides, une réponse suffit.",
    }),
    instagram: { title: "Publier votre dernier avant/après", detail: "Rien de publié sur Instagram depuis 7 jours." },
    journalTitle: "Ce que j'ai fait pour vous",
    yesterday: "hier",
    someone: "un client",
    journal: {
      review: (name) => `Demande d'avis envoyée à ${name}`,
      weather: (name) => `Autre créneau proposé à ${name} (météo)`,
      followup: (name) => `Relance envoyée à ${name}`,
      season: (name) => `Offre de saison envoyée à ${name}`,
    },
    settingsTitle: "Réglages de Flow",
    automationLink: "Météo et relances",
  },

  presentation: {
    slides: [
      {
        title: "Je trouve des clients professionnels autour de vous.",
        text: "Garages, concessions, loueurs : je vous dis qui contacter et je prépare le message.",
      },
      {
        title: "Je relance vos clients au bon moment.",
        text: "Quand l'entretien approche ou que la météo menace un rendez-vous, je prépare le message : votre client le reçoit de votre part.",
      },
      {
        title: "Je prépare vos publications Instagram.",
        text: "Vos photos de prestations deviennent des publications prêtes à partir.",
      },
    ],
    next: "Suivant",
    start: "Essayer Flow",
    skip: "Passer",
    plans: "Voir les formules",
  },

  actions: {
    setup_hours: {
      title: () => "Indiquez vos horaires",
      why: () => "Sans horaires, personne ne peut réserver.",
      gain: "Vos clients peuvent réserver sans vous appeler.",
      cta: "Préparer",
    },
    setup_service: {
      title: () => "Ajoutez votre première prestation",
      why: () => "Vos clients choisissent une prestation pour réserver.",
      gain: "Vos clients voient ce que vous proposez et réservent.",
      cta: "Préparer",
    },
    partners_outreach: {
      title: () => "Contactez 5 garages autour de vous",
      why: () => "Un garage peut vous confier des voitures tous les mois.",
      gain: "Un garage peut vous confier des voitures tous les mois.",
      cta: "Chercher",
      mapsQuery: (c) => `garage${near(c.city)}`,
      message: (c) =>
        `Bonjour, je suis ${c.businessName}, spécialiste du nettoyage et de la remise en état de véhicules${c.city ? ` à ${c.city}` : ""}. ` +
        "Je peux préparer les véhicules de vos clients avant livraison ou après réparation. " +
        "Puis-je passer vous présenter mes tarifs pros ?",
    },
    companies_outreach: {
      title: () => "Proposez vos services à 3 entreprises",
      why: () => "Artisans, agences, sociétés de livraison : leurs véhicules doivent rester propres.",
      gain: "Une entreprise peut vous confier plusieurs véhicules d'un coup.",
      cta: "Chercher",
      mapsQuery: (c) => `entreprise flotte véhicules${near(c.city)}`,
      message: (c) =>
        `Bonjour, je suis ${c.businessName}. J'entretiens les véhicules de service sur place, sans immobiliser votre activité. ` +
        "Je peux vous faire une offre pour votre flotte. Qui puis-je contacter ?",
    },
    review_requests: {
      title: () => "Demandez un avis à vos 3 derniers clients",
      why: (c) => (c.recentClients.length ? names(c.recentClients) : "Les avis rassurent les nouveaux clients."),
      gain: "Plus d'avis, c'est plus de clients qui vous choisissent.",
      cta: "Préparer",
      message: (c) =>
        `Bonjour, merci encore pour votre confiance ! Si vous êtes satisfait du résultat, un avis Google m'aiderait beaucoup. ${c.businessName}`,
    },
    empty_day: {
      title: (c) => `${c.emptyDayLabel ?? "Un jour"} est vide`,
      why: () => "Proposez un créneau à vos anciens clients.",
      gain: "Un créneau rempli, c'est une journée payée.",
      cta: "Préparer",
      message: (c) =>
        `Bonjour, il me reste un créneau ${c.emptyDayLabel ? c.emptyDayLabel.toLowerCase() : "cette semaine"}. ` +
        `Votre véhicule a-t-il besoin d'un petit coup de neuf ? ${c.businessName}`,
    },
    share_work: {
      title: () => "Publiez votre dernier avant/après",
      why: () => "Une photo avant/après attire plus qu'une longue description.",
      gain: "Une photo avant / après donne envie de réserver.",
      cta: "Voir",
      message: (c) => `Avant / après du jour ✨ Réservez votre créneau${c.city ? ` à ${c.city}` : ""} avec ${c.businessName}.`,
    },
    word_of_mouth: {
      title: () => "Créez une offre pour vos clients",
      why: () => "Un client content qui revient en parle autour de lui.",
      gain: "Vos clients reviennent et vous recommandent.",
      cta: "Préparer",
    },
    linkedin_post: {
      title: () => "Présentez votre offre pro sur LinkedIn",
      why: () => "Les entreprises de votre secteur y cherchent des prestataires.",
      gain: "Des entreprises découvrent que vous existez.",
      cta: "Préparer",
      message: (c) =>
        `${c.businessName} entretient les véhicules de votre entreprise sur place${c.city ? `, à ${c.city} et autour` : ""}. ` +
        "Devis rapide en message privé.",
    },
    pricing_check: {
      title: () => "Vérifiez vos prix",
      why: () => "Un prix clair par prestation évite les longues discussions.",
      gain: "Moins de questions, des réservations plus rapides.",
      cta: "Voir",
    },
    no_show_deposit: {
      title: () => "Demandez un acompte à la réservation",
      why: () => "Un acompte engage le client à venir.",
      gain: "Moins de rendez-vous oubliés.",
      cta: "Voir",
    },
    invoices_followup: {
      title: () => "Relancez vos factures non payées",
      why: () => "Deux minutes suffisent.",
      gain: "Vous récupérez l'argent qui vous est dû.",
      cta: "Voir",
    },
    prospect_followup: {
      title: (c) => {
        const n = c.prospectFollowups ?? 0
        return n > 1 ? `Relancez ${n} prospects` : "Relancez 1 prospect"
      },
      // Décision du 30/11 : « Vous les avez contactés il y a N jours. », N réel (jours entiers depuis « Contacté »).
      // Dates différentes : « il y a N à M jours » ; date inconnue : phrase vraie sans chiffre précis.
      why: (c) => {
        const many = (c.prospectFollowups ?? 0) > 1
        const head = many ? "Vous les avez contactés" : "Vous l'avez contacté"
        const d = c.prospectDays
        if (!d) return `${head} il y a 3 jours ou plus.`
        const days = (n: number) => `${n} jour${n > 1 ? "s" : ""}`
        return d.min === d.max ? `${head} il y a ${days(d.min)}.` : `${head} il y a ${d.min} à ${days(d.max)}.`
      },
      gain: "Un prospect relancé répond plus souvent.",
      cta: "Voir les prospects",
      shortCta: "Voir",
    },
  },

  help: {
    today: {
      title: "Aujourd'hui",
      intro: "Votre journée en un coup d'œil : prochain rendez-vous, choses à traiter et chiffres.",
      faq: [
        { q: "Comment ajouter un rendez-vous ?", a: "Touchez le bouton « + » en bas de l'écran." },
        { q: "Comment partager mon lien de réservation ?", a: "Utilisez « Copier mon lien » ou envoyez-le depuis « Plus »." },
        { q: "Pourquoi un client est proposé à la relance ?", a: "Il n'est pas revenu depuis plus de 60 jours." },
      ],
    },
    agenda: {
      title: "Agenda",
      intro: "Tous vos rendez-vous par jour ou par semaine.",
      faq: [
        { q: "Comment ajouter un rendez-vous ?", a: "Touchez le bouton « + » en bas de l'écran." },
        { q: "Comment déplacer un rendez-vous ?", a: "Ouvrez le rendez-vous pour changer sa date ou son heure." },
        { q: "Comment ne plus recevoir de réservation un jour ?", a: "Ajoutez un congé dans « Mes disponibilités »." },
      ],
    },
    clients: {
      title: "Clients",
      intro: "Tous vos clients, leurs véhicules et leurs visites.",
      faq: [
        { q: "Comment retrouver un client ?", a: "Tapez son nom, son téléphone ou son e-mail dans la recherche." },
        { q: "Où voir les visites d'un client ?", a: "Touchez son nom : sa fiche liste ses rendez-vous." },
        { q: "Comment relancer un ancien client ?", a: "Ouvrez sa fiche et touchez « Relancer le client »." },
      ],
    },
    plus: {
      title: "Plus",
      intro: "Tous les écrans et réglages. Utilisez la recherche pour aller plus vite.",
      faq: [
        { q: "Où sont mes horaires ?", a: "Tapez « horaires » dans la recherche." },
        { q: "Où modifier mes prix ?", a: "Dans « Mes prestations »." },
        { q: "Comment exporter mes données ?", a: "« Export de vos données » dans « Mon activité »." },
      ],
    },
    settings: {
      title: "Réglages",
      intro: "Votre entreprise, vos disponibilités, vos paiements et vos messages aux clients.",
      faq: [
        { q: "Comment changer mes horaires ?", a: "« Mes disponibilités » puis « Horaires »." },
        { q: "Comment demander un acompte ?", a: "« Paiements et factures » puis « Acompte »." },
        { q: "Comment activer les rappels SMS ?", a: "« Messages aux clients » puis « Rappels SMS »." },
      ],
    },
    hours: {
      title: "Horaires",
      intro: "Indiquez quand vous travaillez. Seuls ces créneaux sont proposés à la réservation.",
      faq: [
        { q: "Comment fermer un jour ?", a: "Marquez le jour comme fermé : il n'est plus réservable." },
        { q: "Comment bloquer des congés ?", a: "Onglet « Congés », choisissez les dates." },
        { q: "Puis-je fixer les heures de début ?", a: "Oui, vous pouvez indiquer des heures de départ fixes pour chaque jour." },
      ],
    },
    services: {
      title: "Prestations",
      intro: "Ce que vous proposez, avec un prix et une durée. Vos clients choisissent ici.",
      faq: [
        { q: "Comment changer un prix ?", a: "Touchez la prestation, modifiez le prix, enregistrez." },
        { q: "Puis-je ajouter une photo ?", a: "Oui : ajoutez vos avant/après dans l'onglet « Galerie » de votre page de réservation." },
        { q: "Comment masquer une prestation ?", a: "Rendez-la invisible : elle n'est plus proposée." },
      ],
    },
    invoices: {
      title: "Devis et factures",
      intro: "Créez, envoyez et suivez vos devis et factures.",
      faq: [
        { q: "Comment faire une facture ?", a: "Depuis un rendez-vous terminé, ou depuis cet écran." },
        { q: "Comment corriger une facture émise ?", a: "Faites un avoir, puis une nouvelle facture." },
        { q: "Où voir les factures à encaisser ?", a: "Sur « Aujourd'hui », dans « À traiter »." },
      ],
    },
    leads: {
      title: "Prospects",
      intro: "Les personnes intéressées qui n'ont pas encore réservé.",
      faq: [
        { q: "Comment ajouter un prospect ?", a: "Touchez « Nouveau prospect »." },
        { q: "Que veut dire « À relancer » ?", a: "La date de relance que vous avez choisie est arrivée." },
        { q: "Comment indiquer qu'un prospect est devenu client ?", a: "Ouvrez sa fiche et touchez « Marquer comme client »." },
      ],
    },
    flow: {
      title: "Flow",
      intro: "Vos propositions de la semaine. Chaque action se fait en un ou deux gestes.",
      faq: [
        { q: "Flow envoie-t-il des messages à ma place ?", a: "Seulement pour les fonctions réglées sur « Tout seul ». Sur « Me demande », il les prépare et c'est vous qui les envoyez." },
        { q: "Comment changer mes réponses ?", a: "Dans « Réglages », puis « Autres réglages », « Mes réponses au questionnaire »." },
        { q: "Pourquoi une action a disparu ?", a: "Vous l'avez faite ou mise de côté : elle reviendra plus tard." },
      ],
    },
    bookings: {
      title: "Rendez-vous",
      intro: "La liste de tous vos rendez-vous, passés et à venir.",
      faq: [
        { q: "Comment annuler un rendez-vous ?", a: "Ouvrez le rendez-vous pour changer son état." },
        { q: "Comment retrouver un ancien rendez-vous ?", a: "Ils sont tous listés ici, du plus récent au plus ancien." },
        { q: "Où voir les acomptes en attente ?", a: "Sur « Aujourd'hui », dans « À traiter »." },
      ],
    },
    offers: {
      title: "Offres et réductions",
      intro: "Vos réductions, codes promo et offres pour faire revenir vos clients.",
      faq: [
        { q: "Comment créer un code promo ?", a: "Réglages, « Paiements et factures » puis « Codes promo »." },
        { q: "Comment changer une offre ?", a: "Touchez l'offre pour la modifier." },
        { q: "Où mes clients voient-ils l'offre ?", a: "Au moment de réserver." },
      ],
    },
    site: {
      title: "Ma page",
      intro: "Ce que vos clients voient avant de réserver : textes, photos, avis.",
      faq: [
        { q: "Comment ajouter des photos ?", a: "Onglet « Galerie », ajoutez vos avant/après." },
        { q: "Comment changer le texte d'accueil ?", a: "Onglet « Contenu du site »." },
        { q: "Ma page est-elle en ligne ?", a: "Oui dès qu'elle est publiée." },
      ],
    },
    other: {
      title: "Cet écran",
      intro: "Besoin d'un coup de main ? Voici les questions les plus fréquentes.",
      faq: [
        { q: "Où trouver un réglage ?", a: "Dans « Plus », tapez un mot dans la recherche." },
        { q: "Mes changements sont-ils enregistrés ?", a: "Oui, dès que vous touchez « Enregistrer »." },
        { q: "Comment joindre l'équipe ?", a: "Touchez « Ça ne m'aide pas » ci-dessous." },
      ],
    },
  },
}
