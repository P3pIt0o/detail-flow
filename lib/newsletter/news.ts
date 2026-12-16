/**
 * L109 — Liste versionnée des nouveautés DetailFlow (page /nouveautes + e-mail).
 *
 * Le serveur ne lit ni Git ni `docs/` : cette liste est la source. Une nouveauté
 * n'est ajoutée ici que dans la branche de son lot ; elle n'est donc en ligne
 * qu'une fois le lot fusionné sur main. Textes repris de la section
 * « ## Pour les clients » de la fiche du lot (2 lignes, sans jargon, aucune
 * mention d'outil interne). Les identifiants déjà envoyés sont mémorisés en base.
 */

import advicePack from "./packs/conseils-semaine.json"

export type NewsItem = {
  /** Identifiant stable = numéro du lot (ex. « L97 »). Ne jamais le réutiliser. */
  id: string
  /** Date de mise en ligne (AAAA-MM-JJ). */
  date: string
  title: string
  body: string
  /** Chemin d'une capture sous /public (facultatif, aucune au départ). */
  image?: string
  /** Ticket e-mail (facultatif ; repli : titre + page /nouveautes). Chemin « Où » vérifié dans le code de main. */
  section?: string
  kind?: "new" | "improved"
  where?: string
  /** Chemin interne du lien d'action et son libellé (ex. « /admin/factures », « Voir mes factures »). */
  href?: string
  cta?: string
  /** L168 : jamais citée dans une relance (l'annonce de la relance elle-même, ou réservée aux sites sur mesure, exclus). */
  skipRelance?: boolean
}

/** Ordre : la plus récente en premier ; à date égale, l'ordre de la liste fait foi. */
export const NEWS: readonly NewsItem[] = [
  {
    id: "L168",
    date: "2026-12-14",
    title: "Un coup de main pour démarrer",
    body: "Si votre compte n'est pas encore prêt, DetailFlow vous écrit pour vous aider, et peut remplir vos prestations à votre place.",
    kind: "new",
    skipRelance: true,
  },
  {
    id: "L172",
    date: "2026-12-14",
    title: "Un espace pour les marques partenaires",
    body: "Les marques partenaires de la boutique ont maintenant leur propre espace pour suivre leurs articles.",
    kind: "new",
  },
  {
    id: "L179",
    date: "2026-12-13",
    title: "Formation : votre premier client",
    body: "Formation DetailFlow : une étape « premier client » qui suit votre façon de démarcher, et une formation plus agréable à suivre.",
    kind: "improved",
  },
  {
    id: "L184",
    date: "2026-12-13",
    title: "Les prix de votre site sur mesure, à votre main",
    body: "Si vous avez un site sur mesure, vous pouvez désormais modifier vous-même ses prix, depuis Plus › Mon site › Prix de mon site.",
    kind: "new",
    skipRelance: true,
  },
  {
    id: "L171",
    date: "2026-12-13",
    title: "Des photos dans la boutique",
    body: "Les articles des marques partenaires de la boutique ont maintenant leur photo.",
    kind: "improved",
  },
  {
    id: "L178",
    date: "2026-12-13",
    title: "Vos documents de formation, à votre nom",
    body: "Formation DetailFlow : des documents prêts à servir (état des lieux, conditions de vente, contrat pro, facture, checklists), à votre nom.",
    kind: "new",
  },
  {
    id: "L175",
    date: "2026-12-12",
    title: "Formation DetailFlow",
    body: "Un centre de formation gratuit avec un parcours de 90 jours, des calculateurs et des checklists, dans Plus › Formation.",
    kind: "new",
  },
  {
    id: "L170",
    date: "2026-12-12",
    title: "Une page Partenaires",
    body: "Découvrez les marques de produits que DetailFlow recommande, à commencer par Algopure.",
    kind: "new",
    href: "/partenaires",
  },
  {
    id: "L169",
    date: "2026-12-11",
    title: "Un conseil de terrain chaque semaine",
    body: "Chaque mardi, un conseil de terrain dans votre ticket, et ce que Flow fait à votre place quand il le peut.",
    kind: "new",
  },
  {
    id: "L160",
    date: "2026-12-11",
    title: "Les photos de vos véhicules, gardées et partagées",
    body: "Les photos de chaque véhicule restent dans la fiche du client. Envoyez-lui l'avant/après en un toucher.",
    kind: "new",
  },
  {
    id: "L74",
    date: "2026-12-10",
    title: "Vendez des cartes cadeaux",
    body: "Vos clients offrent une prestation ou un montant à Noël. Le montant est déduit tout seul au rendez-vous.",
    section: "Cartes cadeaux",
    kind: "new",
    where: "Plus › Cartes cadeaux",
    href: "/admin/cartes-cadeaux",
    cta: "Activer mes cartes cadeaux",
  },
  {
    id: "L100",
    date: "2026-12-10",
    title: "Votre pub locale, guidée",
    body: "Préparez une publicité pour votre ville en quelques étapes, et voyez combien de réservations elle vous rapporte.",
    section: "Campagnes pub",
    kind: "new",
    where: "Plus › Campagnes pub",
    href: "/admin/campagnes",
    cta: "Préparer une campagne",
  },
  {
    id: "L157",
    date: "2026-12-10",
    title: "Le résumé de vos avis",
    body: "Votre page de réservation affiche en deux lignes ce que vos clients disent de vous. Rassurant avant de réserver.",
    section: "Vos avis",
    kind: "improved",
    where: "votre page de réservation",
    href: "/admin/login",
    cta: "Ouvrir mon espace",
  },
  {
    id: "L107",
    date: "2026-12-09",
    title: "Des factures conformes",
    body: "Forme juridique, numérotation qui se suit et journal des paiements : tout est ajouté automatiquement.",
    section: "Factures",
    kind: "improved",
    where: "Plus › Devis & factures",
    href: "/admin/factures",
    cta: "Voir mes factures",
  },
  {
    id: "L156",
    date: "2026-12-08",
    title: "Flow plus simple",
    body: "Trois onglets, une mise en route en trois questions, un seul réglage par ligne.",
    kind: "new",
  },
  {
    id: "L152",
    date: "2026-12-07",
    title: "Flow remplit vos jours creux",
    body: "Un jour vide ? Flow propose à vos habitués leur prestation habituelle à prix réduit. Par défaut, vous validez.",
    kind: "new",
  },
  {
    id: "L151",
    date: "2026-12-06",
    title: "Flow vous dit ce qu'il a fait",
    body: "Il ne répète plus la même proposition, et ses réglages se lisent d'un coup d'œil.",
    kind: "new",
  },
  {
    id: "L155",
    date: "2026-12-06",
    title: "Une astuce de terrain chaque semaine",
    body: "Dans Flow, une astuce par semaine et le bon conseil au bon moment après une visite.",
    kind: "new",
  },
  {
    id: "L115",
    date: "2026-11-28",
    title: "Remboursez depuis votre espace",
    body: "Remboursez vous-même, en totalité ou en partie, le paiement en ligne d'une réservation. Les frais Stripe ne sont pas rendus.",
    section: "Paiements",
    kind: "new",
    where: "Plus › Tous les rendez-vous",
    href: "/admin/reservations",
    cta: "Voir mes rendez-vous",
  },
  {
    id: "L118",
    date: "2026-11-28",
    title: "Votre carte de visite digitale",
    body: "Une carte à votre nom, avec un QR code à montrer à vos clients.",
    section: "Carte de visite",
    kind: "new",
  },
  {
    id: "L122",
    date: "2026-11-28",
    title: "Vos prestations dans l'ordre voulu",
    body: "Montez ou descendez vos prestations : votre page de réservation suit le même ordre.",
    section: "Mes prestations",
    kind: "improved",
    where: "Plus › Mes prestations",
    href: "/admin/prestations",
    cta: "Ordonner mes prestations",
  },
  {
    id: "L123",
    date: "2026-11-28",
    title: "DetailFlow sur l'écran d'accueil de votre téléphone",
    body: "Ajoutez-le en quelques gestes : il s'ouvre en plein écran, comme une application.",
    section: "Application",
    kind: "new",
  },
  {
    id: "L97",
    date: "2026-11-27",
    title: "Des réglages enfin faciles à trouver",
    body: "Vos paramètres sont regroupés par sujet : entreprise, disponibilités, page de réservation, paiements, messages.",
    section: "Réglages",
    kind: "improved",
    where: "Plus › Tous les réglages",
    href: "/admin/parametres",
    cta: "Ouvrir mes réglages",
  },
  {
    id: "L96",
    date: "2026-11-27",
    title: "Un écran « Aujourd'hui » plus clair",
    body: "Votre prochain rendez-vous apparaît en premier, avec ce qu'il reste à traiter.",
    section: "Aujourd'hui",
    kind: "improved",
  },
  {
    id: "L82",
    date: "2026-11-27",
    title: "Votre agenda iPhone ou Google relié",
    body: "Vos rendez-vous s'affichent sur votre téléphone, et vos moments occupés bloquent les créneaux.",
    section: "Agenda",
    kind: "new",
    where: "Plus › Mon agenda",
    href: "/admin/mon-agenda",
    cta: "Relier mon agenda",
  },
  {
    id: "L77",
    date: "2026-11-27",
    title: "Tout retrouver plus vite",
    body: "Une navigation réorganisée et une recherche qui ouvre directement le bon réglage.",
    section: "Navigation",
    kind: "improved",
  },
  {
    id: "L75",
    date: "2026-11-24",
    title: "Des heures de début fixes",
    body: "Choisissez par exemple 8 h et 13 h le samedi : seuls ces départs sont proposés.",
    section: "Réservation",
    kind: "new",
  },
  {
    id: "L73",
    date: "2026-11-24",
    title: "La première date libre, tout de suite",
    body: "Quand votre planning est plein, vos clients voient directement le premier jour disponible.",
    section: "Réservation",
    kind: "improved",
  },
]

/** L169 : la nouveauté « conseil de la semaine » n'est annoncée qu'avec au moins un conseil validé. */
function publishedNews(): readonly NewsItem[] {
  return advicePack.some((a) => a.valide) ? NEWS : NEWS.filter((n) => n.id !== "L169")
}

/** Nouveautés triées, la plus récente d'abord (tri stable). */
export function listNews(items: readonly NewsItem[] = publishedNews()): NewsItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => (a.item.date === b.item.date ? a.index - b.index : a.item.date < b.item.date ? 1 : -1))
    .map(({ item }) => item)
}

/** Premier envoi : toutes les nouveautés fusionnées depuis cette date (fiche L109, décision du 10/12). */
export const FIRST_EMAIL_FROM = "2026-11-15"
/** Au-delà de ce nombre de lignes : plusieurs tickets (1/2, 2/2), par paquets de 8. */
export const MAX_ROWS_PER_TICKET = 8

/**
 * Nouveautés jamais envoyées (`all`) et celles reprises dans l'e-mail (`shown`).
 * `all` commence toujours par `shown`, dans le même ordre (voir `newsIdsInEmail`).
 * Premier envoi : tout ce qui date du 15/11/2026 ou après (les plus anciennes sont marquées envoyées, sans e-mail).
 * Envois suivants : tout ce qui n'a pas encore été envoyé.
 */
export function pickFreshNews(
  sentIds: Iterable<string>,
  items: readonly NewsItem[] = publishedNews(),
): { all: NewsItem[]; shown: NewsItem[] } {
  const sent = new Set(sentIds)
  const fresh = listNews(items).filter((item) => !sent.has(item.id))
  const shown = sent.size === 0 ? fresh.filter((item) => item.date >= FIRST_EMAIL_FROM) : fresh
  return { all: [...shown, ...fresh.filter((item) => !shown.includes(item))], shown }
}

/**
 * Identifiants des nouveautés réellement présentes dans l'e-mail d'une campagne.
 * `newsIds` est enregistré dans le même ordre que l'e-mail (les `shownCount` premières y figurent) ;
 * les suivantes sont seulement marquées envoyées et restent sur la page.
 */
export function newsIdsInEmail(newsIds: readonly string[], shownCount: number): string[] {
  return shownCount > 0 ? newsIds.slice(0, shownCount) : [...newsIds]
}

/** Date lisible en français (ex. « 27 novembre 2026 »). */
export function formatNewsDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number)
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  )
}
