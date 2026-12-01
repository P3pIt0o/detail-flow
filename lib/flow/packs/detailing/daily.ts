import type { DailyFacts, FlowDailyPack } from "../../daily/types"
import type { FlowDebriefPack } from "../../debrief/model"
import conseils from "./conseils-techniques.json"
import questions from "./questions-frequentes.json"
import referentiel from "./referentiel-prestations.json"

/**
 * L129 — Pack « detailing » du point du jour, du débrief et des bonnes pratiques.
 * Vouvoiement, phrases courtes. Chaque texte cite le chiffre qui le justifie ;
 * aucun prix ni montant inventé (seulement les réglages du pro et la médiane
 * anonyme de sa région). Aucune promesse d'une fonction absente.
 */

const s = (n: number, one: string, many: string) => (n > 1 ? many : one)
const near = (city: string | null) => (city ? ` près de ${city}` : " près de chez moi")

/** Questions fréquentes retenues (relues) : situation détectable, réponse sans promesse d'une fonction absente. */
const FAQ: Array<{ rang: number; situation: FlowDailyPack["questions"][number]["situation"]; answer?: string; href?: string }> = [
  {
    rang: 1,
    situation: "week1",
    answer:
      "Les detailers qui démarrent remplissent leur agenda avec : l'entourage et le bouche-à-oreille (avec avis Google), les groupes Facebook de quartier, la fiche Google, puis les pros. Je vous montre les garages autour de vous dans « Cette semaine ».",
  },
  { rang: 7, situation: "starting" },
  { rang: 15, situation: "starting" },
  { rang: 21, situation: "few_done", answer: "Voici l'ordre qui fait gagner du temps, dans « Bonnes pratiques » ; pour l'extérieur : jantes, prélavage, lavage du haut vers le bas, bas de caisse en dernier.", href: "/admin/flow/bonnes-pratiques" },
  {
    rang: 14,
    situation: "visits_no_booking",
    answer: "Je compare chaque jour vos visites, vos clics « Réserver » et vos réservations, et je vous dis quoi vérifier (créneaux, prix, acompte) avec le chiffre qui le montre.",
  },
  {
    rang: 19,
    situation: "debrief_issue",
    answer: "Oui, c'est la pratique : supplément poils, sable ou saleté excessive affiché sur votre page, et photos demandées avant. Vous pouvez l'ajouter dans vos prestations.",
    href: "/admin/prestations",
  },
  {
    rang: 22,
    situation: "longer",
    answer:
      "Repère du métier : 2 h 30 citadine, 3 h berline, 3 h 30 à 4 h SUV. Trois gains : dégrossir sans perfectionner au début, toujours le même ordre, utilitaire aménagé. Ajustez la durée de la prestation si besoin.",
    href: "/admin/prestations",
  },
  { rang: 9, situation: "longer" },
  { rang: 26, situation: "one_service", answer: "Les deux se font ; beaucoup proposent une formule complète qu'ils adaptent, plus des options (shampooing, cuir, poils)." },
  { rang: 29, situation: "winter" },
  { rang: 8, situation: "mobile" },
  { rang: 25, situation: "mobile" },
]

const bank = questions.questions as Array<{ rang: number; question: string; flow_dit: string }>

export const detailingDaily: FlowDailyPack = {
  assistantName: "Flow",
  productName: "DetailFlow",

  topics: {
    abandoned_payments: {
      label: "Paiements en ligne abandonnés",
      texts: (f: DailyFacts) => ({
        title: `${f.abandonedPayments30} paiements en ligne abandonnés ce mois-ci.`,
        detail:
          f.depositPercent != null && f.regionDepositMedian != null && f.depositPercent > f.regionDepositMedian
            ? `Votre acompte de ${f.depositPercent} % est au-dessus de la médiane de votre région (environ ${f.regionDepositMedian} %). Le revoir ?`
            : f.depositPercent != null
              ? `Votre acompte est de ${f.depositPercent} %. Le revoir ?`
              : "Vérifier votre acompte et vos prix ?",
        cta: "Voir mon acompte",
      }),
    },
    low_conversion: {
      label: "Visites sans réservation",
      texts: (f) => ({
        title: `${f.visits7} visites cette semaine, ${f.bookings7} ${s(f.bookings7, "réservation", "réservations")}.`,
        detail:
          f.bookingClicks7 != null && f.bookingClicks7 > f.bookings7
            ? `${f.bookingClicks7} clics sur « Réserver » : vérifier vos créneaux ?`
            : "Vérifier vos prestations (photos, descriptions, prix) ?",
        cta: "Voir",
      }),
    },
    empty_day: {
      label: "Jour vide",
      texts: (f) => ({
        title: `${f.emptyDay?.label ?? "Un jour"} est vide.`,
        detail: `0 rendez-vous. Je prépare un message pour vos ${f.formerClients} ${s(f.formerClients, "ancien client", "anciens clients")} ?`,
        cta: "Préparer le message",
        message:
          `Bonjour, il me reste un créneau ${f.emptyDay ? f.emptyDay.label.toLowerCase() : "cette semaine"}. ` +
          `Votre véhicule a-t-il besoin d'un petit coup de neuf ? ${f.businessName}`,
      }),
    },
    review_requests: {
      label: "Demandes d'avis",
      texts: (f) => ({
        title: `${f.reviewCandidates} ${s(f.reviewCandidates, "client servi", "clients servis")} sans demande d'avis.`,
        detail: "Je leur envoie la demande d'avis par e-mail ?",
        cta: "Envoyer",
      }),
    },
    followups: {
      label: "Relances d'anciens clients",
      texts: (f) => ({
        title: `${f.pendingFollowups} ${s(f.pendingFollowups, "relance prête", "relances prêtes")}.`,
        detail: "Les voir sur Aujourd'hui ?",
        cta: "Voir",
      }),
    },
    duration: {
      label: "Durée des prestations",
      texts: (f) => ({
        title: `${f.longerService?.name ?? "Une prestation"} : ${f.longerService?.count ?? 0} fois plus longue que prévu ce mois-ci.`,
        detail: "Ajuster sa durée ?",
        cta: "Voir mes prestations",
      }),
    },
    surcharge: {
      label: "Supplément poils ou sable",
      texts: (f) => ({
        title: `Poils ou sable signalés ${f.surchargeIssues} fois ce mois-ci.`,
        detail: "Ajouter un supplément à vos prestations ?",
        cta: "Voir mes prestations",
      }),
    },
    price_check: {
      label: "Prix comparés à la région",
      texts: (f) => ({
        title: `${f.servicePrice?.name ?? "Une prestation"} : ${f.servicePrice?.priceEuros ?? 0} €.`,
        detail: `La médiane de votre région est d'environ ${f.servicePrice?.medianEuros ?? 0} €. Revoir ce prix ?`,
        cta: "Voir mes prestations",
      }),
    },
    ads: {
      label: "Publicité payante",
      texts: (f) => ({
        title: `${f.emptyDays7} jours vides sur les 7 prochains.`,
        detail: "Une campagne de publicité locale ? Je vous guide pas à pas, vous choisissez le budget.",
        cta: "Voir le guide",
      }),
    },
    prospects: {
      label: "Prospection",
      texts: (f) => ({
        title: `${f.bookings7} ${s(f.bookings7, "réservation", "réservations")} cette semaine.`,
        detail: `Je vous montre les garages${near(f.city)} et je prépare le message ?`,
        cta: "Voir la carte",
        mapsQuery: `garage${near(f.city)}`,
        message:
          `Bonjour, je suis ${f.businessName}, spécialiste du nettoyage et de la remise en état de véhicules${f.city ? ` à ${f.city}` : ""}. ` +
          "Je peux préparer les véhicules de vos clients avant livraison ou après réparation. Puis-je passer vous présenter mes tarifs pros ?",
      }),
    },
    week_plan: {
      label: "Plan de la semaine",
      texts: (f) => {
        const todo = f.planTodo ?? []
        return {
          title: `Votre plan : ${todo.length} ${s(todo.length, "action vous attend", "actions vous attendent")}.`,
          detail: `${todo.join(". ")}.`,
          cta: "Voir mon plan",
        }
      },
    },
    share_work: {
      label: "Publications",
      texts: (f) => ({
        title: `${f.completed7} prestations terminées cette semaine.`,
        detail: "Je prépare une publication avant/après ?",
        cta: "Préparer",
      }),
    },
  },

  done: {
    review_requests: (n) => `Demande d'avis envoyée à ${n} ${s(n, "client", "clients")} (vous l'avez autorisé).`,
    followups: (n) => `${n} ${s(n, "relance envoyée", "relances envoyées")} automatiquement à d'anciens clients ces dernières 24 h (envoi automatique activé).`,
  },

  calibrationIntro:
    "Cette première semaine, j'apprends comment vous travaillez, ce que vous voulez et ce que vous ne voulez pas ; ensuite je serai réglé sur vous.",
  calibration: [
    "Quels jours ne voulez-vous jamais être dérangé ?",
    "Quelle prestation voulez-vous vendre davantage ?",
    "Préférez-vous les particuliers ou les pros ?",
    "Jusqu'où acceptez-vous de vous déplacer ?",
    "Combien de véhicules par jour au maximum ?",
    "Qu'est-ce qui vous fait perdre le plus de temps ?",
    "Qu'est-ce que vous ne voulez pas que je vous propose ?",
  ],
  openQuestion: "Qu'est-ce que vous voulez mettre en place cette semaine ?",

  questions: FAQ.flatMap((x) => {
    const q = bank.find((b) => b.rang === x.rang)
    return q ? [{ id: `faq-${x.rang}`, situation: x.situation, question: q.question, answer: x.answer ?? q.flow_dit, href: x.href ?? null }] : []
  }),

  topicWords: {
    ads: ["pub", "publicité", "publicite", "campagne"],
    review_requests: ["avis"],
    followups: ["relance", "relancer"],
    prospects: ["prospection", "prospecter", "garage"],
    share_work: ["publication", "instagram", "réseaux", "reseaux"],
    price_check: ["prix", "tarif"],
  },

  sms: (headline, url) => `Flow : ${headline}${url ? ` Votre point du jour : ${url}` : ""}`.slice(0, 300),
  quietLine: "Rien à signaler aujourd'hui.",

  answers: {
    isAi: "Oui, je suis Flow, un assistant automatique de DetailFlow. Je vous propose des actions ; vous gardez toujours la main.",
    secret: "Je suis Flow, l'assistant de DetailFlow. Revenons à votre activité : qu'est-ce que vous voulez mettre en place cette semaine ?",
    noted: "C'est noté. Je m'en servirai pour mes prochaines propositions.",
    ruleSaved: (text) => `C'est noté : ${text.replace(/[.!]+$/, "").toLowerCase()}.`,
    limit: "Je reprends demain : vous avez atteint le nombre d'échanges du jour.",
    tooShort: "Écrivez-moi une phrase, par exemple : pas de SMS le dimanche.",
  },

  serviceTypes: [
    { key: "interior", words: ["intérieur", "interieur"] },
    { key: "exterior", words: ["extérieur", "exterieur"] },
    { key: "full", words: ["complet", "complète", "complete", "intégral", "integral"] },
    { key: "polish", words: ["polissage", "lustrage"] },
    { key: "ceramic", words: ["céramique", "ceramique"] },
  ],

  brainLabels: { profile: "Profil", rules: "Règles", never: "Refusé « Jamais »", worked: "Ce qui a marché", notes: "Notes" },
}

export const detailingDebrief: FlowDebriefPack = {
  title: "Débrief en 20 secondes",
  durationLabel: "Durée",
  issueLabel: "Souci",
  durations: { as_planned: "Comme prévu", longer: "Plus long", shorter: "Plus court" },
  noIssue: "Aucun",
  issues: [
    { key: "hair", label: "Poils" },
    { key: "sand", label: "Sable" },
    { key: "stains", label: "Taches" },
    { key: "odors", label: "Odeurs" },
    { key: "other", label: "Autre" },
  ],
  notePlaceholder: "Note (facultatif, dictez au clavier)",
  save: "Enregistrer",
  saved: "C'est noté.",
  triggers: {
    hair: ["souci poils signalé au débrief"],
    sand: ["temps perdu à cause de poils ou de sable"],
    stains: ["souci taches signalé au débrief"],
    odors: ["souci odeur signalé au débrief"],
    longer: ["prestation intérieur plus longue que prévu", "temps perdu au débrief"],
  },
  surchargeIssues: ["hair", "sand"],
  surchargeCta: "Ajouter un supplément",
  durationCta: "Ajuster la durée",
  noThanks: "Non merci",
  manufacturer: "Toujours vérifier l'étiquette du fabricant.",
  tips: conseils.conseils,
  missingTitle: "Débrief des visites",
}

export type PracticeSheet = (typeof referentiel.prestations)[number]

/** Page « Bonnes pratiques » : référentiel, conseils du terrain, guide publicité (budget choisi par le pro). */
export const detailingPractices = {
  title: "Bonnes pratiques",
  intro: "Ce que font beaucoup de detailers. Dilutions et précautions : toujours l'étiquette du fabricant.",
  tipPrefix: "Ce que font beaucoup de detailers : ",
  manufacturer: "Dilutions et précautions : toujours l'étiquette du fabricant.",
  sheets: referentiel.prestations as PracticeSheet[],
  tips: conseils.conseils,
  sheetLabels: {
    outils: "Outils",
    produits: "Produits",
    etapes: "Étapes",
    temps_reperes: "Repères de temps",
    gains_de_temps: "Gagner du temps",
    erreurs: "Erreurs à éviter",
    supplements: "Suppléments",
    conseils: "Conseils",
    conseil_prix: "Pour fixer le prix",
    dire_au_client: "À dire au client",
    formation: "Formation",
    reglementation: "Réglementation",
  } as Record<string, string>,
  themes: [
    { key: "interieur", label: "Intérieur", tips: ["interieur", "poils", "moquettes", "plastiques", "odeurs", "organisation"] },
    { key: "exterieur", label: "Extérieur", tips: ["exterieur", "jantes", "sechage", "microfibres", "phares", "dilution"] },
    { key: "textiles", label: "Textiles", tips: ["textiles", "cuir"] },
    { key: "finition", label: "Polissage et céramique", tips: ["polissage", "ceramique"] },
    { key: "metier", label: "Matériel et métier", tips: ["materiel", "tarif", "assurance", "panier"] },
    { key: "pub", label: "Publicité", tips: [] as string[] },
  ],
  ads: {
    title: "Une campagne de publicité locale, pas à pas",
    steps: [
      "Choisissez UNE offre d'appel de votre catalogue, avec son vrai prix.",
      "Visez votre zone d'intervention (quelques kilomètres autour de vous).",
      "Utilisez vos meilleures photos avant/après.",
      "Envoyez vers votre page de réservation, pas vers un message privé.",
      "Fixez vous-même le budget et la durée, puis regardez chaque semaine combien de réservations elle vous apporte.",
      "Si rien ne vient après une semaine : changez la photo ou l'offre avant d'augmenter le budget.",
    ],
    note: "Flow ne lance aucune campagne et ne dépense rien à votre place.",
  },
}
