import type { FlowCallsTexts } from "../../pack"

/** Textes du point après prestation (L128), pack métier « detailing ». Vouvoiement. */
export const detailingCalls: FlowCallsTexts = {
  invite: {
    title: "Voulez-vous que Flow vous appelle après vos prestations pour faire le point ?",
    body: (time) =>
      `Une minute, en fin de journée à ${time.replace(":", " h ")}. Sans service d'appel actif, vous recevez un SMS.`,
    titleSms: "Voulez-vous que Flow vous envoie un SMS après vos prestations pour faire le point ?",
    bodySms: (time) => `En fin de journée à ${time.replace(":", " h ")}, avec un lien pour répondre en quelques touches.`,
    yes: "Oui, activer",
    no: "Non merci",
    settingsLink: "Réglages Flow",
  },
  questions: {
    feeling: "Comment ça s'est passé ?",
    review: "J'envoie la demande d'avis Google au client ?",
    next_booking: "Je lui propose déjà son prochain rendez-vous ?",
  },
  shortLabels: {
    feeling: "Comment ça s'est passé",
    review: "Demande d'avis Google",
    next_booking: "Proposition du prochain rendez-vous",
  },
  voiceIntro: (service, client) => `Bonjour, c'est Flow. Vous avez fini ${service} chez ${client} : comment ça s'est passé ?`,
  buttons: {
    yes: "Oui",
    no: "Non",
    retire: "Ne plus me demander",
    save: "Enregistrer",
    skip: "Passer",
    allYes: "Oui à tout (avis + prochain rendez-vous)",
    notePlaceholder: "Votre note (facultatif)…",
    photos: "Ajouter des photos",
    followUp: "Me rappeler de relancer ce client",
  },
  results: {
    feeling: { noted: "Note ajoutée à la réservation", none: "Passé" },
    review: {
      sent: "Demande d'avis envoyée",
      already: "Demande d'avis déjà envoyée",
      opted_out: "Demande d'avis non envoyée : le client s'est désinscrit",
      not_allowed: "Demande d'avis non incluse dans votre offre",
      unavailable: "Demande d'avis impossible pour le moment (lien d'avis ou envoi d'e-mails non configuré)",
      no_email: "Demande d'avis non envoyée : aucune adresse e-mail valide",
      failed: "Demande d'avis non envoyée, réessayez plus tard",
      none: "Pas de demande d'avis",
    },
    next_booking: {
      sent: "Proposition de rendez-vous envoyée",
      already: "Proposition de rendez-vous déjà envoyée",
      opted_out: "Proposition non envoyée : le client s'est désinscrit",
      not_allowed: "Proposition de rendez-vous non incluse dans votre offre",
      unavailable: "Proposition impossible pour le moment (envoi d'e-mails non configuré)",
      no_email: "Proposition non envoyée : aucune adresse e-mail valide",
      failed: "Proposition non envoyée, réessayez plus tard",
      none: "Pas de proposition de rendez-vous",
    },
  },
  announce: {
    yes: (label) => `Vous avez répondu oui 3 fois de suite : désormais Flow s'en charge sans vous le demander (${label}).`,
    no: (label) => `Vous avez répondu non 3 fois de suite : Flow ne vous le demandera plus (${label}).`,
  },
  checkin: {
    title: "Le point avec Flow",
    empty: "Aucune prestation à passer en revue pour l'instant.",
    done: "C'est noté",
    already: "Déjà répondu",
    notFound: "Prestation introuvable.",
    invalid: "Réponse non reconnue.",
    error: "Impossible d'enregistrer pour le moment. Réessayez dans un instant.",
    noPhone: "Votre numéro de mobile est absent ou invalide (Paramètres) : Flow ne peut ni appeler ni envoyer de SMS.",
    smsOnly: "Aucun service d'appel n'est branché : Flow vous envoie un SMS avec un lien vers cet écran (1 crédit SMS par envoi).",
    noSms:
      "Flow ne peut pas vous envoyer de SMS (option SMS non incluse ou solde à 0) : ouvrez cet écran pour faire le point.",
    followUpNotNeeded: "Ce client a déjà un rendez-vous à venir.",
    followUpSaved: (days) => `C'est noté : Flow vous enverra un SMS dans ${days} jours pour relancer ce client.`,
    followUpAlready: "Rappel déjà programmé.",
  },
  settings: {
    title: "Réglages Flow",
    enabled: "Flow fait le point avec moi",
    daily: "Une fois en fin de journée, à",
    each: "Après chaque prestation",
    phoneNote: "Numéro utilisé : celui de votre entreprise (Paramètres).",
    save: "Enregistrer",
    saved: "Réglages enregistrés",
    retiredTitle: "Questions que Flow ne pose plus",
    restore: "Reposer cette question",
    autoYes: "Fait sans demander",
    autoNo: "Plus demandé",
    invalidTime: "Heure invalide (format HH:MM).",
    migrationPending: "Flow n'est pas encore disponible sur votre espace.",
    eachUnavailable: "Le point après chaque prestation n'est pas encore disponible sur votre espace : choisissez la fin de journée.",
  },
  sms: {
    checkin: (count, url) =>
      `Flow : ${count > 1 ? `${count} prestations terminées` : "1 prestation terminée"}. Faites le point en 3 touches : ${url ?? "ouvrez Flow dans votre espace"}`,
    summary: (lines) => `Flow, c'est noté : ${lines.join(" · ")}`.slice(0, 300),
    followUp: (client, url) => `Flow : pensez à relancer ${client}.${url ? ` ${url}` : ""}`,
  },
  email: {
    subject: (business) => `${business} : votre prochain rendez-vous`,
    heading: "Merci pour votre confiance !",
    body: (client) =>
      `Bonjour ${client}, merci encore. Vous pouvez réserver votre prochain rendez-vous quand vous le souhaitez, en quelques clics.`,
    button: "Réserver mon prochain rendez-vous",
  },
  explain: ({ mode, smsOnly }) =>
    `${mode === "each" ? "Après chaque prestation" : "En fin de journée"}, vous (pas vos clients) recevez ${
      smsOnly ? "un SMS" : "un appel ou un SMS"
    } sur le numéro de votre entreprise pour faire le point sur vos prestations. Selon vos réponses, votre client peut ensuite recevoir une demande d'avis ou une proposition de rendez-vous.`,
  seeMessage: "Voir le message",
}
